/**
 * 工作之間的依賴：算批次、找循環、排版成分批流程圖（SVG）。
 * 撰寫者只填「要等哪些工作」；批次、位置、線條都由這裡決定，同一份輸入永遠畫出同一張圖。
 */

export interface Dependency {
  /** 要等的工作代號 */
  id: string;
  /** 等的是什麼（例如「導覽資料」） */
  note: string;
  /** true：開工不用等，串接或驗收時才需要 */
  later?: boolean;
  /** true：只等對方先交付一部分（note 寫是哪一部分），之後可以和對方同時做。不能和 later 同時用 */
  part?: boolean;
  /** 依據：要含「原文」引文，腳本會到原始資料核對 */
  basis?: string;
}

export interface GraphNode {
  id: string;
  name: string;
  stars: number;
  dependsOn: Dependency[];
}

/** 找出依賴裡的循環；回傳每個循環經過的代號。 */
export function findCycles(nodes: GraphNode[]): string[][] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const state = new Map<string, 'visiting' | 'done'>();
  const cycles: string[][] = [];
  const stack: string[] = [];
  const visit = (id: string) => {
    state.set(id, 'visiting');
    stack.push(id);
    for (const dep of byId.get(id)?.dependsOn ?? []) {
      if (!byId.has(dep.id)) continue;
      const s = state.get(dep.id);
      if (s === 'visiting') cycles.push([...stack.slice(stack.indexOf(dep.id)), dep.id]);
      else if (!s) visit(dep.id);
    }
    stack.pop();
    state.set(id, 'done');
  };
  for (const n of nodes) if (!state.has(n.id)) visit(n.id);
  return cycles;
}

/** 開工前要等整項的依賴（不含串接時才要、只等一部分的）。 */
export const isHard = (d: Dependency) => !d.later && !d.part;

/**
 * 批次：不用等任何工作的是第 1 批；其餘是「開工前要等的工作」最晚那批再加 1。
 * 只等一部分的也一樣排在對方的下一批：對方交出那部分之前沒辦法開工。之後兩項可以同時做，由完成批次與「可同時做」表達。
 * 串接時才要的依賴不影響批次。
 */
export function computeStages(nodes: GraphNode[]): Map<string, number> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const stage = new Map<string, number>();
  const resolve = (id: string, seen: Set<string>): number => {
    const cached = stage.get(id);
    if (cached) return cached;
    if (seen.has(id)) return 1;
    seen.add(id);
    const deps = (byId.get(id)?.dependsOn ?? []).filter((d) => !d.later && byId.has(d.id));
    const value = Math.max(1, ...deps.map((d) => resolve(d.id, seen) + 1));
    stage.set(id, value);
    return value;
  };
  for (const n of nodes) resolve(n.id, new Set());
  return stage;
}

/**
 * 最早可完成的批次：所有依賴（含串接時才要的）都完成後才算完成。
 * 每項工作假設在一批內做完，所以要等的工作在第 n 批完成，這項最早第 n+1 批完成；且不早於開工批次。
 * 只等一部分的依賴，對方交出那部分就夠，不影響完成批次。
 */
export function computeFinishStages(nodes: GraphNode[]): Map<string, number> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const start = computeStages(nodes);
  const finish = new Map<string, number>();
  const resolve = (id: string, seen: Set<string>): number => {
    const cached = finish.get(id);
    if (cached) return cached;
    if (seen.has(id)) return start.get(id) ?? 1;
    seen.add(id);
    const deps = (byId.get(id)?.dependsOn ?? []).filter((d) => !d.part && byId.has(d.id));
    const value = Math.max(start.get(id) ?? 1, ...deps.map((d) => resolve(d.id, seen) + 1));
    finish.set(id, value);
    return value;
  };
  for (const n of nodes) resolve(n.id, new Set());
  return finish;
}

const BOX_W = 196;
const BOX_H = 60;
const COL_W = 300;
const GAP_Y = 14;
const PAD_X = 12;
const PAD_TOP = 40;
const NAME_CHARS = 13;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 同一批裡的順序：依前一批父節點的平均位置排，減少線條交叉；平手時照原本順序。 */
function orderColumns(nodes: GraphNode[], stages: Map<string, number>): string[][] {
  const columns: string[][] = [];
  for (const n of nodes) {
    const s = stages.get(n.id) ?? 1;
    (columns[s - 1] ??= []).push(n.id);
  }
  const position = new Map<string, number>();
  columns.forEach((col, c) => {
    if (c > 0) {
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const weight = (id: string) => {
        const parents = (byId.get(id)?.dependsOn ?? []).filter((d) => isHard(d) && position.has(d.id));
        return parents.length ? parents.reduce((sum, d) => sum + (position.get(d.id) ?? 0), 0) / parents.length : Number.MAX_SAFE_INTEGER;
      };
      const original = new Map(col.map((id, i) => [id, i]));
      col.sort((a, b) => weight(a) - weight(b) || (original.get(a) ?? 0) - (original.get(b) ?? 0));
    }
    col.forEach((id, i) => position.set(id, i));
  });
  return columns;
}

function nameLines(name: string): string[] {
  const chars = [...name];
  if (chars.length <= NAME_CHARS) return [name];
  // 優先在括號前斷行，避免第二行只剩一個括號
  const paren = chars.indexOf('（');
  const cut = paren > 0 && paren <= NAME_CHARS ? paren : NAME_CHARS;
  return [chars.slice(0, cut).join(''), chars.slice(cut).join('')];
}

/** 批次用圈號：①②③…（最多 ⑳）。 */
export const circled = (n: number) => (n >= 1 && n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : String(n));

/** 要等這麼多項工作的節點不拉線，改在方塊上寫代號區間（例如整合驗收）。 */
export const COLLECTOR_MIN = 5;

/** 連續代號壓成區間：T2、T3、T4、T5 → T2–T5。 */
export function compressCodes(ids: string[]): string[] {
  const num = (id: string) => Number(id.replace(/\D/g, ''));
  const prefix = (id: string) => id.replace(/\d+$/, '');
  const sorted = [...ids].sort((a, b) => prefix(a).localeCompare(prefix(b)) || num(a) - num(b));
  const out: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && prefix(sorted[j + 1]) === prefix(sorted[i]) && num(sorted[j + 1]) === num(sorted[j]) + 1) j += 1;
    out.push(j - i >= 2 ? `${sorted[i]}–${sorted[j]}` : sorted.slice(i, j + 1).join('、'));
    i = j + 1;
  }
  return out;
}

/**
 * 要畫的實線：開工前要等的依賴，去掉能由其他線推得的（A 等 B、B 等 C，就不再畫 A 等 C），
 * 也不畫要等很多項的節點。資料不變，只影響圖。
 */
export function drawnHardEdges(nodes: GraphNode[]): { from: string; to: string }[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const hard = (id: string) => (byId.get(id)?.dependsOn ?? []).filter((d) => isHard(d) && byId.has(d.id)).map((d) => d.id);
  const ancestors = new Map<string, Set<string>>();
  const collect = (id: string, seen = new Set<string>()): Set<string> => {
    const cached = ancestors.get(id);
    if (cached) return cached;
    const result = new Set<string>();
    if (seen.has(id)) return result;
    seen.add(id);
    for (const parent of hard(id)) {
      result.add(parent);
      for (const a of collect(parent, seen)) result.add(a);
    }
    ancestors.set(id, result);
    return result;
  };
  const edges: { from: string; to: string }[] = [];
  for (const n of nodes) {
    const parents = hard(n.id);
    if (parents.length >= COLLECTOR_MIN) continue;
    for (const p of parents) {
      const implied = parents.some((other) => other !== p && collect(other).has(p));
      if (!implied) edges.push({ from: p, to: n.id });
    }
  }
  return edges;
}

/** 批次顏色（莫蘭迪色系：霧藍、灰綠、豆沙、灰紫、奶茶）：第 1–5 批各一色，第 6 批以後用一般文字顏色。表格圈號、流程圖標題與色條共用。 */
export const STAGE_COLORS = ['#6f87a0', '#7f9a83', '#b08a7e', '#9488a8', '#b39f7a'] as const;

/** 批次的 CSS class；超過已定義的顏色就不加，沿用一般文字顏色。 */
export const stageClass = (stage: number) => (stage >= 1 && stage <= STAGE_COLORS.length ? `s${stage}` : '');

export function stageLabel(stage: number): string {
  return stage === 1 ? '第 1 批：不用等其他工作' : `第 ${stage} 批`;
}

/**
 * 分批流程圖。由左到右是批次；預設畫開工前要等的實線（省略推得出的線）與只等一部分的點線。
 * 滑過一項工作：只亮出它的線，並顯示它串接時才要的虛線。點節點開卡片。
 */
export function renderGraphSvg(nodes: GraphNode[], brief?: { summaries: ReadonlyMap<string,string> }): string {
  const marker = brief ? 'brief-flow-arrow' : 'arrow';
  const stages = computeStages(nodes);
  const finishes = computeFinishStages(nodes);
  const columns = orderColumns(nodes, stages);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const pos = new Map<string, { x: number; y: number }>();
  // Include the side rails and label extents, even when all work shares one stage.
  const columnsX: number[] = [];
  const labelText = (d: Dependency) => d.note + (d.later ? '（串接）' : d.part ? '（部分）' : '');
  const gaps = columns.map(() => 0);
  const lanes = new Map<Dependency, number>();
  const rails = columns.map(() => 0);
  for (const node of nodes) for (const d of node.dependsOn) {
    if (!byId.has(d.id)) continue;
    const a = stages.get(d.id)! - 1, b = stages.get(node.id)! - 1;
    const size = Array.from(labelText(d)).length * 14 + 24;
    if (a === b) {
      const bend = 36 + rails[a]++ * 12;
      lanes.set(d,bend);
      gaps[a] = Math.max(gaps[a],bend + PAD_X,size);
    } else {
      for (const side of [Math.min(a,b),Math.max(a,b)-1])
        gaps[side] = Math.max(gaps[side],size);
    }
  }
  let width = PAD_X;
  columns.forEach((col,c) => {
    columnsX.push(width);
    col.forEach((id,r) => pos.set(id,{x:width,y:PAD_TOP + r * (BOX_H + GAP_Y)}));
    width += BOX_W + Math.max(gaps[c],c === columns.length - 1 ? PAD_X : COL_W-BOX_W);
  });
  const rows = Math.max(0,...columns.map((c) => c.length));
  const height = PAD_TOP + rows * (BOX_H + GAP_Y);

  const headers = columns
    .map((_, c) => `<text class="stage ${stageClass(c + 1)}" x="${columnsX[c]}" y="20"${brief ? ` data-stage="${c+1}"` : ''}>${esc(stageLabel(c + 1))}</text>`)
    .join('');

  const drawn = new Set(drawnHardEdges(nodes).map((e) => `${e.from}>${e.to}`));
  const edges: string[] = [];
  const labels: string[] = [];
  const keys: string[] = [];
  for (const n of nodes) {
    for (const d of n.dependsOn) {
      const from = pos.get(d.id);
      const to = pos.get(n.id);
      if (!from || !to) continue;
      if (isHard(d) && !drawn.has(`${d.id}>${n.id}`)) continue;
      const y1 = from.y + BOX_H / 2;
      const y2 = to.y + BOX_H / 2;
      let path: string;
      // 說明的兩個位置：靠終點（滑過起點方塊或這條線時顯示）、靠起點（滑過終點方塊時顯示），各自跟著方塊分散
      let nearTarget: { x: number; y: number; anchor: 'start' | 'end' };
      let nearSource: { x: number; y: number; anchor: 'start' | 'end' };
      if (from.x < to.x) {
        const x1 = from.x + BOX_W;
        const x2 = to.x;
        const dx = (x2 - x1) / 2;
        path = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2 - 6},${y2}`;
        nearTarget = { x: x2 - 10, y: y2 - 7, anchor: 'end' };
        nearSource = { x: x1 + 8, y: y1 - 7, anchor: 'start' };
      } else if (from.x > to.x) {
        const right = to.x + BOX_W, mid = (from.x + right) / 2;
        path = `M${from.x},${y1} C${mid},${y1} ${mid},${y2} ${right+6},${y2}`;
        nearTarget = {x:right+10,y:y2-7,anchor:'start'};
        nearSource = {x:from.x-8,y:y1-7,anchor:'end'};
      } else {
        // 同一批的依賴（串接時才要、只等一部分）：從右側繞出去再接回
        const x = Math.max(from.x, to.x) + BOX_W;
        path = `M${from.x + BOX_W},${y1} C${x + lanes.get(d)!},${y1} ${x + lanes.get(d)!},${y2} ${to.x + BOX_W + 6},${y2}`;
        nearTarget = { x: to.x + BOX_W + 12, y: y2 - 7, anchor: 'start' };
        nearSource = { x: from.x + BOX_W + 12, y: y1 - 7, anchor: 'start' };
      }
      const key = `k-${d.id}-${n.id}`;
      const kind = d.later ? ' later' : d.part ? ' part' : '';
      const cls = `from-${d.id} to-${n.id} ${key}${kind}`;
      const suffix = d.later ? '（串接時才要）' : d.part ? '（只等這部分，之後可同時做）' : '';
      const title = `${byId.get(n.id)?.name ?? n.id} 要等 ${byId.get(d.id)?.name ?? d.id}：${d.note}${suffix}${d.basis ? `\n依據：${d.basis}` : ''}`;
      // 看得見的線 + 加粗的透明感應區（滑過線也能亮起）；說明文字另外放最上層，滑過方塊或線時顯示
      edges.push(`<g class="eg ${cls}"><path class="e" d="${path}"/><path class="hit" d="${path}"><title>${esc(title)}</title></path></g>`);
      const text = esc(labelText(d));
      for (const [side, at] of [['lt', nearTarget], ['ls', nearSource]] as const) {
        labels.push(`<text class="lbl ${side} ${cls}" x="${Math.round(at.x)}" y="${Math.round(at.y)}" text-anchor="${at.anchor}">${text}</text>`);
      }
      keys.push(key);
    }
  }

  const boxes = nodes
    .map((n) => {
      const p = pos.get(n.id)!;
      const lines = nameLines(n.name);
      const nameY = lines.length === 1 ? 26 : 20;
      const text = lines.map((l, i) => `<tspan x="${p.x + 12}" y="${p.y + nameY + i * 16}">${esc(l)}</tspan>`).join('');
      const hardIds = n.dependsOn.filter((d) => isHard(d) && byId.has(d.id)).map((d) => d.id);
      const waits = hardIds.length >= COLLECTOR_MIN ? ` · 要等 ${compressCodes(hardIds).join('、')}` : '';
      const finish = finishes.get(n.id) ?? 1;
      const done = finish > (stages.get(n.id) ?? 1) ? ` · 完成${circled(finish)}` : '';
      const meta = brief ? esc(n.id + waits + done) : `${n.id} · ${'★'.repeat(n.stars)}${esc(waits)}${esc(done)}`;
      const summary = brief?.summaries.get(n.id) ?? '';
      const extra = brief ? ` tabindex="0" data-id="${esc(n.id)}" data-stage="${stages.get(n.id)}" data-row="${p.y}" data-name="${esc(n.name)}" data-summary="${esc(summary)}" data-handoff="${esc((waits+done).trim())}" aria-label="${esc(n.id+' '+n.name)}"` : '';
      return `<a href="#${n.id}" class="n n-${n.id} ${stageClass(stages.get(n.id) ?? 1)}"${extra}><rect x="${p.x}" y="${p.y}" width="${BOX_W}" height="${BOX_H}" rx="8"/><rect class="bar" x="${p.x}" y="${p.y + 8}" width="4" height="${BOX_H - 16}" rx="2"/><text class="name">${text}</text>${brief ? '<text class="brief-desc"></text>' : ''}<text class="meta" x="${p.x + 12}" y="${p.y + BOX_H - 10}">${meta}</text>${brief ? `<title>${esc(summary)}</title>` : ''}</a>`;
    })
    .join('');

  const nodeHover = nodes
    .map((n) => {
      const on = `.dag:has(.n-${n.id}:hover)`;
      return (
        `${on} .eg:not(.later):not(.from-${n.id}):not(.to-${n.id}) .e{opacity:.08}` +
        `${on} .eg.from-${n.id} .e,${on} .eg.to-${n.id} .e{opacity:1;stroke:var(--accent);stroke-width:2}` +
        `${on} .lbl.lt.from-${n.id},${on} .lbl.ls.to-${n.id}{opacity:1}`
      );
    })
    .join('');
  const edgeHover = keys.map((k) => `.dag:has(.eg.${k}:hover) .lbl.lt.${k}{opacity:1}`).join('');
  const hover = brief ? (nodeHover + edgeHover).replaceAll('.dag:has','#brief-task-flow .dag:has').replace(/(\.n-[\w-]+):hover/g,'$1:is(:hover,:focus-visible)') : nodeHover + nodeHover.replaceAll(':hover',':focus-visible') + edgeHover;

  return `<div class="dag-wrap${brief?' brief-flow':''}"${brief?' id="brief-task-flow"':''}><style>${hover}</style><svg class="dag" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="${brief?'group':'img'}" aria-label="工作分批流程圖">
<defs><marker id="${marker}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#8c959f"/></marker></defs>
${headers}<g class="edges">${edges.join('')}</g><g class="nodes">${boxes}</g><g class="labels">${labels.join('')}</g></svg></div>`;
}

/** Stack stage columns when the overview is narrower than the unscaled diagram. */
export function bindOverviewGraph(): void {
  const svg = document.querySelector<SVGSVGElement>('#overview svg.dag');
  if (!svg || !('ResizeObserver' in window)) return;
  const normalWidth = svg.viewBox.baseVal.width;
  const original = svg.cloneNode(true) as SVGSVGElement;
  const frame = svg.parentElement!;
  let previous = normalWidth;
  new ResizeObserver(entries => {
    const width = Math.min(normalWidth, Math.floor(entries[0].contentRect.width));
    if (!width || width === previous) return;
    previous = width;
    const focused = svg.contains(document.activeElement) ? document.activeElement?.getAttribute('href') : null;
    const graph = original.cloneNode(true) as SVGSVGElement;
    if (width < normalWidth) {
      const nodes = Array.from(graph.querySelectorAll<SVGAElement>('a.n'));
      const right = (nodes[0]?.querySelector('rect')?.width.baseVal.value ?? 196) + 8;
      const gutter = Math.max(60, width - right);
      const chars = Math.max(3, Math.floor((gutter - 12) / 14));
      const edges = Array.from(graph.querySelectorAll<SVGGElement>('.eg'));
      const labels = Array.from(graph.querySelectorAll<SVGTextElement>('.lbl'));
      const rows = Math.max(1,...labels.map(e=>Math.ceil(Array.from(e.textContent ?? '').length / chars)));
      const gap = Math.max(14,rows*16-50);
      const positions = new Map<string,number>();
      let top = 0;
      for (const heading of graph.querySelectorAll<SVGTextElement>('.stage')) {
        const x = Number(heading.getAttribute('x'));
        const column = nodes.filter(n=>Number(n.querySelector('rect')?.getAttribute('x')) === x);
        column.sort((a,b)=>Number(a.querySelector('rect')!.getAttribute('y'))-Number(b.querySelector('rect')!.getAttribute('y')));
        heading.setAttribute('x','8');
        heading.setAttribute('y',String(top+20));
        top+=40;
        for (const node of column) {
          const rect=node.querySelector('rect')!;
          node.setAttribute('transform','translate('+(8-x)+' '+(top-Number(rect.getAttribute('y')))+')');
          positions.set(node.getAttribute('href')!.slice(1),top+30);
          top+=60+gap;
        }
      }
      const y = (el:SVGElement,key:string) => positions.get([...el.classList].find(v=>v.startsWith(key))!.slice(key.length))!;
      edges.forEach((edge,i)=>{
        const a=y(edge,'from-'),b=y(edge,'to-');
        const rail=right+22+i*(gutter-28)/Math.max(1,edges.length-1);
        const path='M'+right+','+a+' C'+rail+','+a+' '+rail+','+b+' '+(right+6)+','+b;
        for (const line of edge.querySelectorAll('path')) line.setAttribute('d',path);
      });
      for (const label of labels) {
        const content=Array.from(label.textContent ?? '');
        label.setAttribute('text-anchor','start');
        label.setAttribute('x',String(right+6));
        label.setAttribute('y',String(y(label,label.classList.contains('lt')?'to-':'from-')-6));
        label.replaceChildren();
        for(let i=0;i<content.length;i+=chars){
          const part=document.createElementNS('http://www.w3.org/2000/svg','tspan');
          part.setAttribute('x',String(right+6));
          part.setAttribute('dy',i?'16':'0');
          part.textContent=content.slice(i,i+chars).join('');
          label.append(part);
        }
      }
      graph.setAttribute('width',String(right+gutter));
      graph.setAttribute('height',String(top+24));
      graph.setAttribute('viewBox','0 0 '+(right+gutter)+' '+(top+24));
    }
    for (const key of ['viewBox','width','height']) svg.setAttribute(key,graph.getAttribute(key)!);
    svg.replaceChildren(...graph.childNodes);
    if(focused)Array.from(svg.querySelectorAll<SVGAElement>('a.n')).find(a=>a.getAttribute('href')===focused)?.focus({preventScroll:true});
  }).observe(frame);
}
