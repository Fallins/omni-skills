/**
 * 分批流程圖：一批一橫列，卡片在列內依寬度換行；預設不畫線，依賴寫在卡片標籤上。
 * 滑過或聚焦一張卡，它要等的卡與等它的卡亮起，說明欄依批次列出兩邊；點一下固定，可只顯示相關的卡。
 * 開發計畫與工作總覽共用同一套版面，只差卡片是否顯示星級。版面用 CSS grid，不靠腳本量寬度重排。
 */
import { circled, compareIds, computeFinishStages, computeStages, orderColumns, STAGE_COLORS, type GraphNode } from './plan-graph.ts';
import { escapeUi as esc, filterButton } from './plan-ui.ts';

export type FlowWork = GraphNode & { summary?: string };
/** 可切換的檢視：一個里程碑或一場 Demo 涵蓋的工作卡。 */
export type FlowGroup = { id: string; kind: 'milestone' | 'demo'; short: string; label: string; works: string[]; note?: string };

/** 圖的讀法：兩處說明入口共用。 */
export const FLOW_TIPS = [
  '由上往下分批，同一批的工作可以同時開工；每批標題寫它要等前面哪些工作交付。',
  '卡片上的標籤是它要等的工作：實線框「等 卡號」開工前要等對方完成；虛線框「等 卡號 部分」只等對方先交出一部分，之後可以同時做；點線框「串接 卡號」可以先開工，接上真實資料或元件時才需要對方完成。',
  '「完成③」：要等的工作（包括串接時才要的）都完成後，這項最早在第 3 批完成。',
  '滑過或用鍵盤聚焦一張卡：它要等的卡亮藍色，等它的卡亮紅褐色，其他卡變淡；說明欄依批次列出兩邊，點清單會捲到那張卡。',
  '點一下卡片固定說明，可勾「只顯示相關的卡」把整條依賴收成一屏；再點一次或按 Esc 放開。要直接開工作卡，用說明欄的連結。',
];

type Kind = 'hard' | 'part' | 'later';
const KIND: Record<Kind, string> = { hard: '開工前要等完成', part: '只等一部分', later: '串接時才要' };
const kindOf = (d: { later?: boolean; part?: boolean }): Kind => (d.later ? 'later' : d.part ? 'part' : 'hard');
const chip = (id: string, kind: Kind, title: string) =>
  `<span class="bf-chip ${kind}" title="${esc(title)}">${kind === 'later' ? '串接 ' : '等 '}${esc(id)}${kind === 'part' ? ' 部分' : ''}</span>`;

/** 莫蘭迪色系的批次色與依賴色；第 6 批以後用一般文字顏色。 */
export const batchFlowCss =
  STAGE_COLORS.map((c, i) => `.bf .s${i + 1}{--c:${c}}`).join('') +
  `
.bf{--c:var(--muted);--half:calc(var(--s1) / 2);--s1h:calc(var(--s1) * 1.5);container-type:inline-size;margin:var(--s3) 0 var(--s4)}
.bf-legend{display:flex;flex-wrap:wrap;gap:var(--s1) var(--s4);font-size:var(--small);color:var(--muted);margin:0 0 var(--s3)}
.bf-legend span{display:inline-flex;align-items:center;gap:var(--s1h)}
.bf-sw{display:inline-block;width:12px;height:12px;border-radius:3px;border:2px solid}
.bf-layout{display:grid;grid-template-columns:minmax(0,1fr) 280px;gap:var(--s4);align-items:start}
.bf-flow{display:flex;flex-direction:column;gap:var(--s2);min-width:0}
.bf-batch{border-left:4px solid var(--c);background:color-mix(in srgb,var(--c) 9%,var(--paper));border-radius:0 10px 10px 0;padding:var(--s2) var(--s3) var(--s3)}
.bf-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 var(--s2);margin-bottom:var(--s2);font-size:var(--small);color:var(--muted)}
.bf-head b{font-size:var(--body);color:color-mix(in srgb,var(--c) 70%,var(--ink))}
.bf-head code{font:inherit;color:var(--ink)}
.bf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:var(--s3) var(--s1h)}
a.bf-card{position:relative;display:block;background:var(--paper);border:1px solid var(--line);border-radius:7px;padding:var(--s1h) var(--s2) var(--s1h) var(--s3);color:var(--ink);text-decoration:none;cursor:pointer;transition:opacity .12s,box-shadow .12s,border-color .12s}
a.bf-card::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:2px;background:var(--c)}
a.bf-card:hover{border-color:color-mix(in srgb,var(--c) 60%,var(--line))}
a.bf-card:focus-visible{outline:2px solid var(--flow-up);outline-offset:1px}
.bf-name{display:block;font-weight:var(--medium);font-size:13.5px;line-height:1.35}
.bf-meta{display:flex;flex-wrap:wrap;gap:var(--half) var(--s1h);align-items:center;margin-top:var(--half);font-size:11.5px;color:var(--muted)}
.bf-id{color:color-mix(in srgb,var(--c) 65%,var(--ink));font-weight:var(--medium)}
.bf-stars{color:var(--flow-gold);letter-spacing:-1px}.bf-done{color:var(--flow-gold)}
.bf-chip{font-size:11px;line-height:1.45;padding:0 var(--s1);border-radius:9px;border:1px solid var(--flow-chip);color:var(--ink);background:var(--paper);white-space:nowrap}
.bf-chip.part{border-style:dashed}.bf-chip.later{border-style:dotted;color:var(--muted)}
.bf-flow.focus a.bf-card{opacity:.32}
.bf-flow.focus a.bf-card.me{opacity:1;border-color:var(--flow-me);box-shadow:0 0 0 2px var(--flow-me)}
.bf-flow.focus a.bf-card.up{opacity:1;border-color:var(--flow-up);box-shadow:0 0 0 2px var(--flow-up)}
.bf-flow.focus a.bf-card.down{opacity:1;border-color:var(--flow-down);box-shadow:0 0 0 2px var(--flow-down)}
.bf-flow.focus a.bf-card.up::after,.bf-flow.focus a.bf-card.down::after{content:attr(data-rel);position:absolute;right:6px;top:-9px;font-size:10.5px;line-height:1.5;padding:0 var(--s1);border-radius:8px;color:var(--paper)}
.bf-flow.focus a.bf-card.up::after{background:var(--flow-up)}.bf-flow.focus a.bf-card.down::after{background:var(--flow-down)}
.bf-flow.only a.bf-card:not(.me,.up,.down),.bf-flow.only .bf-batch.empty{display:none}
.bf-panel{position:sticky;top:var(--s3);max-height:calc(100vh - 24px);overflow:auto;border:1px solid var(--line);border-radius:10px;padding:var(--s3);font-size:13px;line-height:1.55;background:var(--paper)}
.bf-panel h4{margin:0 0 var(--half);font-size:14.5px}
.bf-panel h5{margin:var(--s3) 0 var(--s1);font-size:12.5px}
.bf-panel .k-up{color:var(--flow-up)}.bf-panel .k-down{color:var(--flow-down)}
.bf-panel .bf-sub,.bf-panel .bf-hint{color:var(--muted);font-size:var(--small)}
.bf-panel ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--half)}
.bf-panel li>button{all:unset;box-sizing:border-box;display:grid;grid-template-columns:auto 1fr auto;gap:0 var(--s2);width:100%;padding:var(--s1) var(--s1h);border-radius:6px;cursor:pointer}
.bf-panel li>button:hover,.bf-panel li>button:focus-visible{background:var(--soft)}
.bf-bt{font-size:11px;white-space:nowrap;align-self:start;margin-top:var(--half);padding:0 var(--s1h);border-radius:8px;color:color-mix(in srgb,var(--c) 55%,var(--ink));background:color-mix(in srgb,var(--c) 22%,var(--paper))}
.bf-why{grid-column:2/4;color:var(--muted);font-size:var(--small)}
.bf-panel label{display:flex;gap:var(--s1h);align-items:center;margin-top:var(--s3);padding-top:var(--s3);border-top:1px solid var(--line);font-size:12.5px;cursor:pointer}
.bf-tools{display:flex;justify-content:space-between;gap:var(--s2);margin-top:var(--s3);font-size:12.5px}
.bf-close{border:0;background:none;color:var(--muted);cursor:pointer;font:inherit;padding:0}
.bf-views{display:flex;flex-wrap:wrap;align-items:center;gap:var(--s1) var(--s1h);margin:0 0 var(--s3);font-size:12.5px}
.bf-views>span{color:var(--muted);margin-right:var(--s1)}
.bf-views i{width:1px;align-self:stretch;background:var(--line);margin:0 var(--s1)}
.bf-flow.group a.bf-card:not(.in),.bf-flow.group .bf-batch.out{display:none}
.bf-flow.group.pin a.bf-card.up,.bf-flow.group.pin a.bf-card.down{display:block}
.bf-flow.group.pin .bf-batch.out:has(.up,.down){display:block}
@container (max-width:760px){.bf-layout{grid-template-columns:1fr}.bf-grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}
.bf-panel{position:fixed;left:var(--s2);right:var(--s2);bottom:var(--s2);top:auto;max-height:45vh;z-index:20;box-shadow:0 -6px 24px color-mix(in srgb,var(--ink) 18%,transparent)}.bf-panel.idle{display:none}}
@media print{.bf-layout{grid-template-columns:1fr}.bf-panel{display:none}.bf-flow.focus a.bf-card{opacity:1}}
`;

/** 產生分批流程圖。id 要在頁面內唯一；stars 決定卡片是否顯示星級；print 時不輸出說明欄與互動資料。 */
export function renderBatchFlow(works: FlowWork[], opts: { id: string; stars: boolean; print?: boolean; groups?: FlowGroup[] }): string {
  const stages = computeStages(works);
  const finishes = computeFinishStages(works);
  const byId = new Map(works.map((w) => [w.id, w]));
  const deps = (w: FlowWork) => w.dependsOn.filter((d) => byId.has(d.id));
  const cls = (stage: number) => (stage <= STAGE_COLORS.length ? `s${stage}` : '');
  const batches = orderColumns(works, stages).map((ids, i) => {
    const stage = i + 1;
    const list = ids.map((id) => byId.get(id)!);
    const ups = [...new Set(list.flatMap((w) => deps(w).filter((d) => !d.later && (stages.get(d.id) ?? 1) < stage).map((d) => d.id)))].sort(compareIds);
    const head =
      `<div class="bf-head"><b>第 ${stage} 批</b><span>${list.length} 張</span><span>` +
      (stage === 1 ? '不用等其他工作，可以馬上開工' : `要等前面交付：<code>${ups.map(esc).join('、')}</code>`) +
      '</span></div>';
    const cards = list
      .map((w) => {
        const finish = finishes.get(w.id) ?? stage;
        const chips = deps(w)
          .map((d) => chip(d.id, kindOf(d), `${byId.get(d.id)!.name}：${d.note}`))
          .join('');
        return (
          `<a class="bf-card ${cls(stage)}" href="#${esc(w.id)}" data-id="${esc(w.id)}" title="${esc(w.summary ?? w.name)}">` +
          `<span class="bf-name">${esc(w.name)}</span><span class="bf-meta"><span class="bf-id">${esc(w.id)}</span>` +
          (opts.stars ? `<span class="bf-stars" aria-label="${w.stars} 星">${'★'.repeat(w.stars)}</span>` : '') +
          (finish > stage ? `<span class="bf-done">完成${circled(finish)}</span>` : '') +
          chips +
          '</span></a>'
        );
      })
      .join('');
    return `<section class="bf-batch ${cls(stage)}" data-stage="${stage}">${head}<div class="bf-grid">${cards}</div></section>`;
  });
  // 圖例的範例代號取本計畫實際出現的依賴，代號格式跟著計畫走
  const sample = (kind: Kind) => works.flatMap(deps).find((d) => kindOf(d) === kind)?.id ?? works[0]?.id ?? '';
  const legend =
    '<div class="bf-legend">' +
    '<span><i class="bf-sw" style="border-color:var(--flow-up)"></i>它要等的卡</span>' +
    '<span><i class="bf-sw" style="border-color:var(--flow-down)"></i>等它的卡</span>' +
    `<span>${chip(sample('hard'), 'hard', '')}開工前要等完成</span>` +
    `<span>${chip(sample('part'), 'part', '')}只等對方先交一部分</span>` +
    `<span>${chip(sample('later'), 'later', '')}可先開工，接真實資料時才要</span>` +
    '<span>完成③：最早第 3 批才算完成</span></div>';
  const groups = (opts.groups ?? []).map((g) => ({ ...g, works: g.works.filter((id) => byId.has(id)) })).filter((g) => g.works.length);
  const views = groups.length && !opts.print
    ? '<div class="bf-views" role="group" aria-label="依里程碑或 Demo 檢視"><span>檢視</span>' +
      filterButton('全部', works.length, true, { 'data-view': '' }) +
      groups.map((g, i) => (i && g.kind !== groups[i - 1].kind ? '<i aria-hidden="true"></i>' : '') +
        filterButton(g.short, g.works.length, false, { 'data-view': g.id, title: g.label })).join('') + '</div>'
    : '';
  const data = {
    groups,
    colors: STAGE_COLORS,
    works: works.map((w) => ({
      id: w.id,
      name: w.name,
      summary: w.summary ?? '',
      stage: stages.get(w.id) ?? 1,
      finish: finishes.get(w.id) ?? 1,
      deps: deps(w).map((d) => ({ id: d.id, kind: kindOf(d), note: d.note ?? '' })),
    })),
  };
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return (
    `<div class="bf" id="${esc(opts.id)}"${opts.print ? '' : ' data-bf'}>${views}${legend}<div class="bf-layout"><div class="bf-flow">${batches.join('')}</div>` +
    (opts.print ? '' : `<aside class="bf-panel idle" aria-live="polite" aria-label="分批流程圖說明"></aside>`) +
    '</div>' +
    (opts.print ? '' : `<script type="application/json" class="bf-data">${json}</script>`) +
    '</div>'
  );
}

/** 瀏覽器端：綁定頁面上所有分批流程圖。以 toString 注入，不能引用外部變數。 */
export function bindBatchFlows(): void {
  type Dep = { id: string; kind: 'hard' | 'part' | 'later'; note: string };
  type Work = { id: string; name: string; summary: string; stage: number; finish: number; deps: Dep[] };
  const kindText: Record<string, string> = { hard: '開工前要等完成', part: '只等一部分', later: '串接時才要' };
  const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  for (const root of Array.from(document.querySelectorAll<HTMLElement>('[data-bf]'))) {
    type Group = { id: string; kind: string; label: string; works: string[]; note?: string };
    const data = JSON.parse(root.querySelector('.bf-data')!.textContent!) as { colors: string[]; works: Work[]; groups?: Group[] };
    let view: Group | null = null;
    const flow = root.querySelector<HTMLElement>('.bf-flow')!;
    const panel = root.querySelector<HTMLElement>('.bf-panel')!;
    const byId = new Map(data.works.map((w) => [w.id, w]));
    const kids = new Map<string, Dep[]>(data.works.map((w) => [w.id, []]));
    for (const w of data.works) for (const d of w.deps) kids.get(d.id)!.push({ id: w.id, kind: d.kind, note: d.note });
    const count = Math.max(...data.works.map((w) => w.stage));
    const color = (s: number) => data.colors[s - 1] ?? 'var(--muted)';
    const card = (id: string) => flow.querySelector<HTMLAnchorElement>('a.bf-card[data-id="' + CSS.escape(id) + '"]')!;
    // 代號依數字逐段比較（T2 < T10，7-9 < 7-10）；以 toString 注入，不能引用 compareIds
    const parts = (id: string) => (id.match(/\d+/g) ?? []).map(Number);
    const byCode = (a: string, b: string) => { const x = parts(a), y = parts(b); for (let i = 0; i < Math.max(x.length, y.length); i += 1) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1); return 0; };
    let pinned: string | null = null;
    let only = false;
    const idle = () => {
      panel.classList.add('idle');
      if (view) {
        const v = view;
        const stagesIn = [...new Set(v.works.map((id) => byId.get(id)!.stage))].sort((a, b) => a - b);
        panel.classList.remove('idle');
        panel.innerHTML =
          '<h4>' + esc(v.label) + '</h4><div class="bf-sub">' + v.works.length + ' 張工作卡 · 分在第 ' + stagesIn.join('、') + ' 批</div>' +
          (v.note ? '<div>' + esc(v.note) + '</div>' : '') +
          '<h5>工作卡</h5><ul>' + [...v.works].sort((a, b) => byId.get(a)!.stage - byId.get(b)!.stage || byCode(a, b)).map((id) => {
            const w = byId.get(id)!;
            return '<li><button type="button" data-go="' + esc(id) + '" style="--c:' + color(w.stage) + '"><span class="bf-bt">第 ' + w.stage + ' 批</span><span>' + esc(id + ' ' + w.name) + '</span></button></li>';
          }).join('') + '</ul><div class="bf-tools"><span class="bf-hint">滑過或點卡片看依賴</span><button type="button" class="bf-close" data-view-clear>看全部 ✕</button></div>';
        return;
      }
      panel.innerHTML =
        '<h4>怎麼看</h4><div class="bf-hint">滑過卡片先看，點一下固定；固定後可只顯示相關的卡。</div><h5>各批</h5><ul>' +
        Array.from({ length: count }, (_, i) => {
          const s = i + 1;
          const n = data.works.filter((w) => w.stage === s).length;
          return '<li><button type="button" data-stage="' + s + '" style="--c:' + color(s) + '"><span class="bf-bt">第 ' + s + ' 批</span><span>' + (s === 1 ? (root.hasAttribute('data-tracking-flow') ? '無前置卡' : '可以馬上開工') : '等前面交付') + '</span><span class="bf-hint">' + n + ' 張</span></button></li>';
        }).join('') +
        '</ul>';
    };
    const rel = (list: Dep[], cls: string, title: string) => {
      if (!list.length) return '';
      const sorted = [...list].sort((a, b) => byId.get(a.id)!.stage - byId.get(b.id)!.stage || byCode(a.id, b.id));
      return (
        '<h5 class="' + cls + '">' + title + '（' + list.length + '）</h5><ul>' +
        sorted.map((d) => {
          const w = byId.get(d.id)!;
          return '<li><button type="button" data-go="' + esc(d.id) + '" style="--c:' + color(w.stage) + '"><span class="bf-bt">第 ' + w.stage + ' 批</span><span>' + esc(d.id + ' ' + w.name) + '</span><span class="bf-why">' + kindText[d.kind] + (d.note ? ' · ' + esc(d.note) : '') + '</span></button></li>';
        }).join('') +
        '</ul>'
      );
    };
    const show = (id: string | null) => {
      for (const el of Array.from(flow.querySelectorAll<HTMLElement>('a.bf-card'))) {
        el.classList.remove('me', 'up', 'down');
        el.removeAttribute('data-rel');
      }
      if (!id) {
        flow.classList.remove('focus', 'only', 'pin');
        for (const b of Array.from(flow.querySelectorAll('.bf-batch'))) b.classList.remove('empty');
        applyView();
        idle();
        return;
      }
      // 檢視某里程碑時，固定一張卡後，它在其他組的前置與後續卡也放出來
      flow.classList.toggle('pin', pinned === id);
      const w = byId.get(id)!;
      const down = kids.get(id)!;
      flow.classList.add('focus');
      card(id).classList.add('me');
      for (const d of w.deps) {
        const e = card(d.id);
        e.classList.add('up');
        e.dataset.rel = d.kind === 'later' ? '串接' : d.kind === 'part' ? '先交部分' : '前置';
      }
      for (const k of down) {
        const e = card(k.id);
        e.classList.add('down');
        e.dataset.rel = '等它';
      }
      flow.classList.toggle('only', only && pinned === id);
      for (const b of Array.from(flow.querySelectorAll('.bf-batch'))) b.classList.toggle('empty', !b.querySelector('.me,.up,.down'));
      panel.classList.remove('idle');
      panel.innerHTML =
        '<h4>' + esc(w.id + ' ' + w.name) + '</h4><div class="bf-sub">第 ' + w.stage + ' 批開工' + (w.finish > w.stage ? '，最早第 ' + w.finish + ' 批完成' : '') + '</div>' +
        (w.summary ? '<div>' + esc(w.summary) + '</div>' : '') +
        rel(w.deps, 'k-up', '它要等') + rel(down, 'k-down', '等它的') +
        (!w.deps.length && !down.length ? '<h5>沒有和其他工作卡的依賴</h5>' : '') +
        '<div class="bf-tools"><a href="#' + esc(w.id) + '" data-open>開工作卡 →</a>' + (pinned ? '<button type="button" class="bf-close" data-close>取消固定 ✕</button>' : '<span class="bf-hint">點卡片可固定</span>') + '</div>' +
        (pinned ? '<label><input type="checkbox" data-only' + (only ? ' checked' : '') + '> 只顯示相關的卡</label>' : '');
    };
    const applyView = () => {
      const ids = new Set(view?.works ?? []);
      flow.classList.toggle('group', !!view);
      for (const el of Array.from(flow.querySelectorAll<HTMLElement>('a.bf-card'))) el.classList.toggle('in', ids.has(el.dataset.id!));
      for (const b of Array.from(flow.querySelectorAll<HTMLElement>('.bf-batch'))) {
        b.classList.toggle('out', !!view && !b.querySelector('a.bf-card.in'));
        // 批次標題的張數跟著檢視：只看某組時寫「本組幾張／全批幾張」
        const count = b.querySelector<HTMLElement>('.bf-head > span')!;
        count.dataset.all ??= count.textContent!;
        count.textContent = view ? b.querySelectorAll('a.bf-card.in').length + '／' + count.dataset.all : count.dataset.all;
      }
    };
    const pick = (id: string) => {
      view = (data.groups ?? []).find((g) => g.id === id) ?? null;
      for (const b of Array.from(root.querySelectorAll<HTMLElement>('[data-view]'))) b.setAttribute('aria-pressed', String((b.dataset.view || null) === (view?.id ?? null)));
      pinned = null;
      only = false;
      show(null);
    };
    root.querySelector('.bf-views')?.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-view]');
      if (b) pick(b.dataset.view!);
    });
    const pin = (id: string | null) => {
      pinned = id;
      show(id);
    };
    flow.addEventListener('mouseover', (e) => {
      const c = (e.target as Element).closest<HTMLElement>('a.bf-card');
      if (c && !pinned) show(c.dataset.id!);
    });
    flow.addEventListener('mouseleave', () => {
      if (!pinned) show(null);
    });
    flow.addEventListener('focusin', (e) => {
      const c = (e.target as Element).closest<HTMLElement>('a.bf-card');
      if (c && !pinned) show(c.dataset.id!);
    });
    flow.addEventListener('click', (e) => {
      const c = (e.target as Element).closest<HTMLElement>('a.bf-card');
      if (!c || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      // 卡片點一下是固定說明，不切頁；分頁器在 document 層攔所有 # 連結，所以要擋住冒泡
      e.preventDefault();
      e.stopPropagation();
      pin(pinned === c.dataset.id ? null : c.dataset.id!);
    });
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && pinned) pin(null);
    });
    panel.addEventListener('click', (e) => {
      const t = e.target as Element;
      if (t.closest('[data-view-clear]')) return pick('');
      if (t.closest('[data-close]')) return pin(null);
      if (t.closest('[data-open]')) {
        only = false;
        return pin(null);
      }
      const go = t.closest<HTMLElement>('[data-go]');
      const st = t.closest<HTMLElement>('[data-stage]');
      if (go) {
        const el = card(go.dataset.go!);
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.animate([{ transform: 'scale(1.04)' }, { transform: 'none' }], { duration: 400 });
      }
      if (st) flow.querySelector('.bf-batch[data-stage="' + st.dataset.stage + '"]')!.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    panel.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.matches('[data-only]')) {
        only = t.checked;
        show(pinned);
      }
    });
    idle();
  }
}
