import { helpButton } from './plan-ui.ts';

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

const BOX_W = 184;
const BOX_H = 60;
const COL_W = 224;
const GAP_Y = 18;
const PAD_X = 12;
const PAD_TOP = 62;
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
export const GRAPH_TIPS = [
  '由左到右讀批次，同一批可並行。畫面較窄時，只橫捲圖表，不縮小字體。',
  '箭頭從提供交付物的任務指向等待的任務。實線等完整交付、點線等部分交付、虛線是串接時才需要。',
  '把滑鼠移到工作，或用 Tab 聚焦，可看相關箭頭；完整依賴另有明細。點方塊開工作卡。',
];
export function renderGraphSvg(nodes: GraphNode[], variant: 'overview' | 'development' = 'overview'): string {
  const stages = computeStages(nodes), finishes = computeFinishStages(nodes);
  const columns = orderColumns(nodes, stages);
  const byId = new Map(nodes.map(n => [n.id,n]));
  const pos = new Map<string,{x:number;y:number;c:number}>();
  const columnsX = columns.map((col,c)=>{
    const x=PAD_X+c*COL_W;
    col.forEach((id,r)=>pos.set(id,{x,y:PAD_TOP+r*(BOX_H+GAP_Y),c}));
    return x;
  });
  const width = Math.max(275,(columnsX.at(-1) ?? PAD_X) + BOX_W + 27);
  const height = PAD_TOP + Math.max(1,...columns.map(c=>c.length))*(BOX_H+GAP_Y);
  const headers = columnsX.map((x,c)=>`<text class="stage ${stageClass(c+1)}" x="${x}" y="24">${esc(stageLabel(c+1))}</text>`).join('');
  const drawn = new Set(drawnHardEdges(nodes).map(e=>e.from+'>'+e.to));
  const edges: string[] = [];
  const notes = new Map(nodes.map(n=>[n.id,[] as string[]]));
  for(const node of nodes) for(const d of node.dependsOn){
    const a=pos.get(d.id), b=pos.get(node.id);
    if(!a||!b) continue;
    const type = d.later ? '串接時才要' : d.part ? '等部分交付' : '等完整交付';
    const note = `${d.id} → ${node.id} · ${type}${d.note?'：'+d.note:''}`;
    notes.get(d.id)!.push(note);
    if(d.id!==node.id) notes.get(node.id)!.push(note);
    if(isHard(d)&&!drawn.has(d.id+'>'+node.id)) continue;
    const y1=a.y+BOX_H/2, y2=b.y+BOX_H/2;
    const forward=a.c<b.c;
    const near=Math.abs(a.c-b.c)===1;
    // Start at the visible border; orient the last segment toward the destination border.
    const x1=forward||a.c===b.c?a.x+BOX_W:a.x;
    const x2=forward?b.x-3:b.x+BOX_W+3;
    const approach=forward?-1:1;
    const side = 16 + (edges.length % 4)*3;
    const tail = x2 + approach*12;
    const headBase = x2 + approach*8;
    let path: string;
    if(near){
      const span=Math.abs(tail-x1)/2;
      path=`M${x1},${y1} C${x1-approach*span},${y1} ${tail+approach*span},${y2} ${tail},${y2}`;
    }else if(a.c===b.c){
      const rail=x1+side;
      path=`M${x1},${y1} H${rail} V${y2} H${tail}`;
    }else{
      // A non-adjacent edge stays outside all card columns, in the strip beneath the headings.
      const departure=x1-approach*side, arrival=x2+approach*side;
      const lane=35+(edges.length%5)*4;
      path=`M${x1},${y1} H${departure} V${lane} H${arrival} V${y2} H${tail}`;
    }
    const kind=d.later?' later':d.part?' part':'';
    const cls=`from-${d.id} to-${node.id} k-${d.id}-${node.id}${kind}`;
    const title=`${node.name} 要等 ${byId.get(d.id)?.name??d.id}：${d.note}${d.later?'（串接時才要）':d.part?'（只等這部分，之後可同時做）':''}${d.basis?'\n依據：'+d.basis:''}`;
    edges.push(`<g class="eg ${cls}" data-from="${esc(d.id)}" data-to="${esc(node.id)}"${near?' data-adjacent':''}><path class="e" d="${path}"/><path class="arrow-stem" d="M${tail},${y2} H${headBase-approach}"/><polygon class="arrow-head" points="${headBase},${y2-4} ${x2},${y2} ${headBase},${y2+4}"/><path class="hit" d="${path} H${x2}"><title>${esc(title)}</title></path></g>`);
  }
  const boxes=nodes.map(n=>{
    const p=pos.get(n.id)!;
    const full=nameLines(n.name);
    const lines=[full[0],...full.slice(1).map(s=>Array.from(s).length>NAME_CHARS?Array.from(s).slice(0,NAME_CHARS-1).join('')+'…':s)];
    const y=lines.length===1?26:20;
    const tspans=lines.map((l,i)=>`<tspan x="${p.x+12}" y="${p.y+y+i*16}">${esc(l)}</tspan>`).join('');
    const hard=n.dependsOn.filter(d=>isHard(d)&&byId.has(d.id)).map(d=>d.id);
    const waits=hard.length>=COLLECTOR_MIN?` · 要等 ${compressCodes(hard).join('、')}`:'';
    const finish=finishes.get(n.id)??1;
    const done=finish>(stages.get(n.id)??1)?` · 完成${circled(finish)}`:'';
    const meta=n.id+' · '+'★'.repeat(n.stars)+waits+done;
    const chars=Array.from(meta), show=chars.length>25?chars.slice(0,24).join('')+'…':meta;
    const detail=[n.id+' '+n.name, ...notes.get(n.id)!].join('\n');
    return `<a href="#${esc(n.id)}" class="n n-${esc(n.id)} ${stageClass(stages.get(n.id)??1)}" aria-label="${esc(n.id+' '+n.name)}" aria-description="${esc(notes.get(n.id)!.join("；") || "沒有跨工作相依")}"><title>${esc(detail)}</title><rect x="${p.x}" y="${p.y}" width="${BOX_W}" height="${BOX_H}" rx="8"/><rect class="bar" x="${p.x}" y="${p.y+8}" width="4" height="${BOX_H-16}" rx="2"/><text class="name">${tspans}</text><text class="meta" x="${p.x+12}" y="${p.y+BOX_H-10}">${esc(show)}</text></a>`;
  }).join('');
  const id='plan-graph-dependencies-'+variant;
  const dependencyList='<ul>'+nodes.filter(n=>n.dependsOn.some(d=>byId.has(d.id))).map(n=>'<li><a href="#'+esc(n.id)+'">'+esc(n.id+' '+n.name)+'</a><ul>'+notes.get(n.id)!.filter(note=>note.split(' · ',1)[0].endsWith(' → '+n.id)).map(note=>'<li>'+esc(note)+'</li>').join('')+'</ul></li>').join('')+'</ul>';
  const detail=notes.size&&[...notes.values()].some(rows=>rows.length)
    ? '<div class="dag-dependencies">工作相依明細 '+helpButton(id,'工作相依明細',dependencyList,false)+'</div>' : '';
  return `<div class="plan-batch-graph" data-batch-graph${edges.length>24?' data-dense':''}><div class="dag-wrap" tabindex="0" role="region" aria-label="工作分批流程圖，可橫向捲動"><svg class="dag" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="group" aria-label="工作分批流程圖">
${headers}<g class="edges">${edges.join('')}</g><g class="nodes">${boxes}</g></svg></div>${detail}</div>`;
}

/** The two placements share the SVG, positioning and interactions. No browser-side relayout. */
export function bindBatchGraphs(): void {
  for(const root of document.querySelectorAll<HTMLElement>('[data-batch-graph]')){
    const svg=root.querySelector('svg')!;
    const edges=[...svg.querySelectorAll<SVGGElement>('.eg')];
    let hovered:Element|null=null, focused:Element|null=null;
    function paint(){
      const id=(hovered??focused)?.getAttribute('href')?.slice(1);
      root.classList.toggle('has-active',Boolean(id));
      for(const e of edges)e.classList.toggle('is-related',Boolean(id&&(id===e.dataset.from||id===e.dataset.to)));
    }
    svg.addEventListener('pointerover',e=>{hovered=(e.target as Element).closest('a.n');paint()});
    svg.addEventListener('pointerout',e=>{hovered=(e.relatedTarget as Element|null)?.closest?.('a.n')??null;paint()});
    svg.addEventListener('focusin',e=>{focused=(e.target as Element).closest('a.n');paint()});
    svg.addEventListener('focusout',()=>{focused=null;paint()});
  }
}
