/**
 * 「資料模型與介面」頁（新版審閱格式）與工作卡上的 model 規格。
 * 以畫面為主軸：一個畫面的圖、要的資料、每筆資料從哪個接口哪個欄位來、何時更新、取不到時怎麼辦，集中在同一張卡。
 * 共用資料另有說明卡；型別寫成 TypeScript；關係圖與全欄位來源收在附錄。
 */
import type { ImageEntry } from './plan-images.ts';
import { designImages } from './plan-images.ts';
import type { Plan } from './plan-schema.ts';
import { DEVICE_LABEL, resolveDesignNode } from './plan-schema.ts';
import type { PoEntity, PoField, PoSection } from './plan-po.ts';
import { DATA_ORIGIN_LABEL, FETCH_LABEL, PORT_LABEL, allFields } from './plan-po.ts';
import { escapeUi as esc, foldGroup, link, thumbnail, workTable } from './plan-ui.ts';

type DataNeed = PoSection['dataNeeds'][number];
type ApiChip = (id: string, dialog?: boolean) => string;

/* ───────────── 欄位來源 ───────────── */

export type ModelFieldSource = { works: string[]; questions?: string[] } & (
  | { kind: 'mapped'; api: string; path: string }
  | { kind: 'local'; evidence: { label: string; href: string } }
  | { kind: 'candidate'; api: string }
  | { kind: 'pending' }
);

export function fieldSources(plan: Plan, field: PoField, ref: string): ModelFieldSource[] {
  const rows: ModelFieldSource[] = (plan.po!.backend?.mappings ?? []).filter(m => m.field === ref)
    .map(m => ({ kind: 'mapped', api: m.api, path: m.path, works: m.work ? [m.work] : [] }));
  for (const source of field.sources ?? []) {
    const questions = source.kind === 'candidate' ? [...new Set(plan.works.flatMap(w => {
      const q = w.resourceReview?.fieldQuestions?.[ref];
      return q && source.works.includes(w.id) ? [q] : [];
    }))] : undefined;
    rows.push({ ...source, questions });
  }
  const scoped = new Set(rows.flatMap(row => row.works));
  for (const work of plan.works) {
    if (scoped.has(work.id)) continue;
    const localRule = work.resourceReview?.localInputs?.[ref];
    const pending = work.resourceReview?.fieldQuestions?.[ref];
    if (localRule) rows.push({ kind: 'local', works: [work.id], evidence: { label: '前端既有資料', href: '#rule-' + localRule } });
    else if (pending) rows.push({ kind: 'pending', works: [work.id], questions: [pending] });
  }
  return rows.length ? rows : [{ kind: 'pending', works: [] }];
}

/* ───────────── TypeScript 介面 ───────────── */

const TS_TYPE: Record<string, string> = { id: 'string', string: 'string', datetime: 'string', money: 'number', int: 'number', number: 'number', bool: 'boolean' };
const entityOf = (plan: Plan, id: string) => plan.po!.entities.find(e => e.id === id);

/** 欄位型別寫成 TypeScript；型別名稱沿用 model 的英文代號 */
export function tsType(plan: Plan, type: string): string {
  const list = type.startsWith('list:');
  const base = list ? type.slice(5) : type;
  const ref = base.match(/^(?:enum|ref):(M\d+)$/)?.[1];
  const name = ref ? entityOf(plan, ref)?.code ?? ref : TS_TYPE[base] ?? base;
  return list ? name + '[]' : name;
}

/** 列舉直接寫在註解裡，讀者不用再跳去列舉表 */
function enumHint(plan: Plan, type: string): string {
  const ref = type.match(/enum:(M\d+)/)?.[1];
  const e = ref ? entityOf(plan, ref) : undefined;
  if (!e?.values?.length) return '';
  const values = e.values.map(v => "'" + v.code + "' " + v.name);
  return values.length <= 4 ? '：' + values.join('｜') : '：' + values.slice(0, 3).join('｜') + '…共 ' + values.length + ' 種';
}

export function tsInterface(plan: Plan, e: PoEntity): string {
  if (e.kind === 'enum') return 'type ' + e.code + ' =\n' + (e.values ?? []).map(v => "  | '" + v.code + "' // " + v.name).join('\n') + ';';
  const line = (f: PoField, cond = '') => '  ' + f.code + (f.required && !cond ? '' : '?') + ': ' + tsType(plan, f.type) + ';' +
    ' // ' + f.name + (cond ? '（' + cond + '）' : '') + enumHint(plan, f.type) + (!f.required && f.missing ? '；缺值時' + f.missing : '');
  return 'interface ' + e.code + ' {\n' + [...(e.fields ?? []).map(f => line(f)),
    ...(e.variants ?? []).flatMap(v => v.fields.map(f => line(f, '只有 ' + v.when + ' 時')))].join('\n') + '\n}';
}

/** 資料需求用到的型別，依出現順序去重，並帶出欄位指到的列舉與子型別 */
export function workModels(plan: Plan, data: readonly DataNeed[]): PoEntity[] {
  const ids = [...new Set(data.flatMap(d => d.entities))];
  const refs = (e: PoEntity) => allFields(e).flatMap(f => [...f.type.matchAll(/(?:enum|ref):(M\d+)/g)].map(m => m[1]));
  for (let i = 0; i < ids.length; i++) {
    const e = entityOf(plan, ids[i]);
    if (e) for (const id of refs(e)) if (!ids.includes(id)) ids.push(id);
  }
  return ids.flatMap(id => plan.po!.entities.filter(e => e.id === id));
}

/* ───────────── 資料需求的欄位與來源 ───────────── */

interface NeedField { entity: PoEntity; field: PoField; ref: string }

/** 這份資料在某個畫面用到的欄位。有 fields 用 fields，沒有就依欄位的 screens 推導（標 derived） */
export function needFields(plan: Plan, need: DataNeed, screen?: string): { fields: NeedField[]; derived: boolean } {
  const all = need.entities.flatMap(id => {
    const e = entityOf(plan, id);
    return e?.kind === 'entity' ? allFields(e).map(f => ({ entity: e, field: f, ref: e.id + '.' + f.code })) : [];
  });
  if (need.fields?.length) {
    const listed = all.filter(x => need.fields!.includes(x.ref));
    const here = screen ? listed.filter(x => x.field.screens.includes(screen)) : listed;
    return { fields: here.length ? here : listed, derived: false };
  }
  const here = screen ? all.filter(x => x.field.screens.includes(screen)) : all;
  return { fields: here.length ? here : all, derived: true };
}

interface NeedSource { api: string; paths: string[] }
/** 依接口分組欄位路徑；沒有對照的欄位另列 */
export function needSources(plan: Plan, need: DataNeed, fields: NeedField[]) {
  const mappings = plan.po!.backend?.mappings ?? [];
  const byApi = new Map<string, Set<string>>();
  const missing: NeedField[] = [];
  // 有列 apis 時只採這份資料自己的接口，避免共用欄位帶出別的頁面的來源
  const allowed = need.apis?.length ? new Set(need.apis) : undefined;
  for (const x of fields) {
    const rows = mappings.filter(m => m.field === x.ref && (!allowed || allowed.has(m.api)));
    if (!rows.length) { missing.push(x); continue; }
    for (const m of rows) byApi.set(m.api, (byApi.get(m.api) ?? new Set()).add(m.path));
  }
  for (const api of need.apis ?? []) if (!byApi.has(api)) byApi.set(api, new Set());
  const apis: NeedSource[] = [...byApi].map(([api, paths]) => ({ api, paths: [...paths] }))
    .sort((a, b) => +a.api.slice(1) - +b.api.slice(1));
  return { apis, missing: need.origin && need.origin !== 'api' ? [] : missing };
}

// 顯示路徑最後兩段（例如 markets[].question），比只顯示欄位名更好對照，也不會和狀態用字撞名
const leaf = (path: string) => path.split('.').slice(-2).join('.');

/* ───────────── HTML ───────────── */

export const PO_MODEL_CSS = `
.po-model-lead{margin:0 0 var(--s3);color:var(--muted)}
.po-model-screen,.po-model-need,.po-model-type{border:var(--hairline) solid var(--line);border-radius:var(--s2);padding:var(--s3) var(--s4);margin-block:var(--s3);min-width:0;overflow-wrap:anywhere}
.po-model-screen h4,.po-model-need h4,.po-model-type h4{margin:0 0 var(--s1);font-size:16px}
.po-model-screen h4 small,.po-model-need h4 small{font-weight:var(--normal);color:var(--muted);margin-inline-start:var(--s1)}
.po-model-ports{display:flex;flex-wrap:wrap;gap:var(--s1);margin:0 0 var(--s2)}
.po-model-ports span,.po-model-tag{display:inline-block;font-size:var(--small);padding:0 var(--s1);border:var(--hairline) solid var(--line);border-radius:var(--s1);color:var(--muted);background:var(--soft)}
.po-model-shots.model-design{display:grid;grid-template-columns:repeat(auto-fill,minmax(7.5rem,1fr));gap:var(--s2);margin:var(--s2) 0 var(--s3)}
.po-model-shots .shot{display:flex;flex-direction:column;align-items:flex-start;min-width:0;max-width:100%;padding:0;border:0;background:none;text-align:left;cursor:zoom-in}
.po-model-shots .shot .dev{font-size:11px;line-height:1.35;color:var(--muted);margin-bottom:var(--s1)}
.po-model-shots img{width:auto;max-width:100%;height:var(--thumb);object-fit:contain;object-position:top left;margin:0}
.po-model-plain{margin:var(--s1) 0 var(--s2)}
.po-model-example{margin:var(--s2) 0;padding:var(--s2) var(--s3);border-inline-start:var(--stripe) solid var(--po-visual-arrow);background:var(--po-visual-panel)}
.po-model-flow{display:grid;grid-template-columns:minmax(0,1fr) 1.5em minmax(0,1fr) 1.5em minmax(0,1fr);gap:var(--s1) var(--s2);align-items:stretch;margin:var(--s2) 0}
.po-model-flow>h5{margin:0;font-size:var(--small);color:var(--muted)}
.po-model-flow>div{min-width:0;border:var(--hairline) solid var(--line);border-radius:var(--s1);padding:var(--s2);background:var(--paper)}
.po-model-flow>.po-model-api{background:var(--po-visual-info)}.po-model-flow>.po-model-mid{background:var(--po-visual-model)}.po-model-flow>.po-model-out{background:var(--po-visual-component)}
.po-model-flow>i{align-self:center;text-align:center;font-style:normal;font-weight:700;color:var(--po-visual-arrow)}
.po-model-flow ul{margin:var(--s1) 0 0;padding-inline-start:var(--s3)}
.po-model-facts{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:var(--s1) var(--s3);margin:var(--s2) 0}
.po-model-facts dt{color:var(--muted)}.po-model-facts dd{margin:0}
.po-model-type pre{margin:var(--s2) 0}
.po-model-legend{font-size:var(--small);color:var(--muted)}
.po-model-index td:first-child{min-width:7em}
@media(max-width:620px){.po-model-flow{grid-template-columns:minmax(0,1fr)}.po-model-flow>h5{display:none}.po-model-flow>i{transform:rotate(90deg)}.po-model-facts{grid-template-columns:minmax(0,1fr)}}
`;

export interface ModelPageCtx {
  prefix: string;
  chip: ApiChip;
  p: (text: string) => string;
  /** 附錄用的關係圖（SVG），沒有就不畫 */
  er?: string;
  manifest?: readonly ImageEntry[];
  image?: (src: string, rasterOnly?: boolean) => string;
  /** 列印時附錄展開 */
  print?: boolean;
  /** 有 viewContracts 的畫面另外附上的元件對照 */
  views?: (screen: string) => string;
}

function screenShots(plan: Plan, screen: string, ctx: ModelPageCtx): string {
  const seen = new Set<string>();
  const shots: string[] = [];
  const missing: string[] = [];
  for (const card of plan.works) for (const binding of card.designs ?? []) {
    if (binding.screen !== screen) continue;
    const node = resolveDesignNode(binding.node, ctx.manifest ?? []);
    if (!node || seen.has(node.url)) continue;
    seen.add(node.url);
    let found = false;
    for (const image of designImages(binding.node, ctx.manifest ?? [])) {
      const src = ctx.image?.(image.file, true);
      if (!src) continue;
      found = true;
      if (seen.has(image.file)) continue;
      seen.add(image.file);
      shots.push(thumbnail(shots.length, '<img src="' + esc(src) + '" alt="' + esc(image.screen) + '" loading="lazy">',
        DEVICE_LABEL[image.device] + ' · ' + image.screen));
    }
    if (!found) missing.push(link(node.url, 'Figma ' + node.nodeId));
  }
  return (shots.length ? '<figure class="gallery model-design po-model-shots">' + shots.join('') + '</figure>' : '') +
    (missing.length ? '<p class="po-model-legend">未附可預覽的設計圖 · ' + missing.join('、') + '</p>' : '');
}

const timingText = (d: DataNeed) => d.timing.map(t => FETCH_LABEL[t]).join('、');

function sourceCell(plan: Plan, need: DataNeed, fields: NeedField[], chip: ApiChip): string {
  if (need.origin && need.origin !== 'api') return DATA_ORIGIN_LABEL[need.origin];
  const { apis, missing } = needSources(plan, need, fields);
  const mapped = apis.filter(a => a.paths.length), other = apis.filter(a => !a.paths.length);
  return [...mapped.map(a => chip(a.api, false) + ' ' + [...new Set(a.paths.map(leaf))].map(x => '<code>' + esc(x) + '</code>').join('、')),
    ...(other.length ? ['<small>另用 ' + other.map(a => chip(a.api, false)).join(' ') + '</small>'] : []),
    ...(missing.length ? ['<span class="warn">待確認：' + missing.map(x => esc(x.field.name)).join('、') + '</span>'] : [])].join('<br>') || '<span class="warn">待確認</span>';
}

function fieldCell(fields: NeedField[], derived: boolean): string {
  return fields.map(x => '<span title="' + esc(x.ref) + ' · ' + esc(x.field.code) + '">' + esc(x.field.name) + '</span>').join('、') +
    (derived ? '<small>依欄位用途推導，待補 fields</small>' : '');
}

export function modelPageHtml(plan: Plan, ctx: ModelPageCtx): string {
  const po = plan.po!;
  const { prefix, chip, p } = ctx;
  const screenName = (id: string) => po.screens.find(s => s.id === id)?.name ?? id;
  const workName = (id: string) => plan.works.find(w => w.id === id)?.name ?? id;
  const needsOf = (screen: string) => po.dataNeeds.filter(d => d.screens.includes(screen));
  const needLink = (d: DataNeed) => link('#' + prefix + d.id, esc(d.id + ' ' + d.name));
  const summary = (d: DataNeed) => d.plain ?? d.meaning;

  const index = workTable('畫面索引', ['畫面', '用到的資料', '主要接口', '待確認欄位'], po.screens.map(s => {
    const needs = needsOf(s.id);
    const apis = new Set<string>();
    let pending = 0;
    for (const d of needs) {
      const { fields } = needFields(plan, d, s.id);
      const src = needSources(plan, d, fields);
      src.apis.forEach(a => apis.add(a.api));
      pending += src.missing.length;
    }
    return [link('#' + prefix + 'screen-' + s.id, esc(s.name)), needs.map(needLink).join('、') || '—',
      [...apis].sort((a, b) => +a.slice(1) - +b.slice(1)).map(id => chip(id, false)).join(' ') || '—',
      pending ? '<span class="warn">' + pending + ' 個</span>' : '—'];
  }), { className: 'work-table po-model-index' });

  const screens = po.screens.map(s => {
    const needs = needsOf(s.id);
    const shots = screenShots(plan, s.id, ctx);
    const views = ctx.views?.(s.id) ?? '';
    if (!needs.length && !shots && !views) return '';
    const rows = needs.map(d => {
      const { fields, derived } = needFields(plan, d, s.id);
      return [needLink(d) + (d.screens.length > 1 ? ' <span class="po-model-tag">共用</span>' : '') + '<small>' + esc(summary(d)) + '</small>',
        fieldCell(fields, derived), sourceCell(plan, d, fields, chip),
        esc(timingText(d)) + '<small>' + esc(d.refresh) + '</small>', esc(d.onError)];
    });
    return '<section class="po-model-screen" id="' + prefix + 'screen-' + s.id + '"><h4>' + esc(s.name) + '</h4>' +
      '<div class="po-model-ports">' + Object.keys(s.ports).map(port => '<span>' + esc(PORT_LABEL[port as keyof typeof PORT_LABEL] ?? port) + '</span>').join('') + '</div>' +
      (s.note ? '<p class="po-model-plain">' + p(s.note) + '</p>' : '') + shots +
      (rows.length ? workTable(s.name + '要的資料', ['資料', '畫面上的欄位', '從哪裡來', '何時取得與更新', '取不到時'], rows) :
        '<p class="po-model-legend">這個畫面沒有另外取資料。</p>') + views + '</section>';
  }).join('');

  const needCard = (d: DataNeed) => {
    const usage = d.screens.map(id => {
      const { fields } = needFields(plan, d, id);
      return '<li>' + link('#' + prefix + 'screen-' + id, esc(screenName(id))) + '：' + fields.map(x => esc(x.field.name)).join('、') + '</li>';
    }).join('');
    const { fields } = needFields(plan, d);
    const { apis, missing } = needSources(plan, d, fields);
    const models = d.entities.map(id => link('#' + prefix + id, '<code>' + esc(entityOf(plan, id)?.code ?? id) + '</code> ' + esc(entityOf(plan, id)?.name ?? ''))).join('<br>');
    const other = apis.filter(a => !a.paths.length);
    const origin = d.origin && d.origin !== 'api' ? '<b>' + esc(DATA_ORIGIN_LABEL[d.origin]) + '</b>' :
      apis.filter(a => a.paths.length).map(a => '<div>' + chip(a.api, false) + '<ul>' + [...new Set(a.paths)].map(x => '<li><code>' + esc(x) + '</code></li>').join('') + '</ul></div>').join('') +
      (other.length ? '<div><small>另用</small> ' + other.map(a => chip(a.api, false)).join(' ') + '</div>' : '') +
      (missing.length ? '<div class="warn">待確認：' + missing.map(x => esc(x.field.name)).join('、') + '</div>' : '') || '<span class="warn">待確認</span>';
    return '<section class="po-model-need" id="' + prefix + d.id + '"><h4>' + esc(d.name) + '<small>' + esc(d.id) + '</small></h4>' +
      '<p class="po-model-plain">' + p(summary(d)) + '</p>' +
      (d.example ? '<div class="po-model-example"><b>舉例</b>　' + p(d.example) + '</div>' : '') +
      '<div class="po-model-flow"><h5>資料從哪裡來</h5><span></span><h5>整理成的 model</h5><span></span><h5>用在哪些畫面</h5>' +
      '<div class="po-model-api">' + origin + '</div><i aria-hidden="true">→</i><div class="po-model-mid">' + models + '</div><i aria-hidden="true">→</i>' +
      '<div class="po-model-out"><ul>' + usage + '</ul></div></div>' +
      '<dl class="po-model-facts"><dt>何時取得</dt><dd>' + esc(timingText(d)) + '</dd><dt>更新與失效</dt><dd>' + p(d.refresh) + '</dd>' +
      '<dt>取不到時</dt><dd>' + p(d.onError) + '</dd><dt>限制</dt><dd>' + p(d.limits) + '</dd>' +
      '<dt>實作卡</dt><dd>' + ((d.works ?? []).map(id => link('#' + id, esc(id + ' ' + workName(id)))).join('、') || '未指定工作卡') + '</dd>' +
      (d.plain && d.plain !== d.meaning ? '<dt>技術說明</dt><dd>' + p(d.meaning) + '</dd>' : '') + '</dl></section>';
  };

  const usedBy = (e: PoEntity) => {
    const needs = po.dataNeeds.filter(d => d.entities.includes(e.id));
    const parents = po.entities.filter(x => allFields(x).some(f => new RegExp('(?:enum|ref):' + e.id + '\\b').test(f.type)));
    return [needs.length ? '資料 ' + needs.map(needLink).join('、') : '', parents.length ? '被 ' + parents.map(x => link('#' + prefix + x.id, '<code>' + esc(x.code) + '</code>')).join('、') + ' 使用' : '']
      .filter(Boolean).join('　');
  };
  const relations = (e: PoEntity) => (e.relations ?? []).map(r => r.label + ' ' + (entityOf(plan, r.to)?.code ?? r.to) + '（' + (r.cardinality.endsWith('n') ? '多個' : '一個') + '）').join('、');
  const types = po.entities.map(e => '<section class="po-model-type" id="' + prefix + e.id + '"><h4><code>' + esc(e.code) + '</code> ' + esc(e.name) + '</h4>' +
    '<p class="po-model-plain">' + p(e.description) + '</p>' + '<div class="po-review-code"><pre><code>' + esc(tsInterface(plan, e)) + '</code></pre></div>' +
    '<p class="po-model-legend">' + [relations(e) ? '關聯：' + esc(relations(e)) : '', usedBy(e)].filter(Boolean).join('　') + '</p></section>').join('');

  const allRows = po.entities.filter(e => e.kind === 'entity').flatMap(e => allFields(e).map(f => {
    const ref = e.id + '.' + f.code;
    const src = fieldSources(plan, f, ref);
    return { pending: src.every(x => x.kind === 'pending'), cells: ['<code>' + esc(e.code + '.' + f.code) + '</code><small>' + esc(f.name) + '</small>',
      src.map(x => x.kind === 'mapped' ? chip(x.api, false) + ' <code>' + esc(x.path) + '</code>' : x.kind === 'candidate' ? '候選 ' + chip(x.api, false) :
        x.kind === 'local' ? link(x.evidence.href, esc(x.evidence.label)) : '<span class="warn">待確認</span>').join('<br>'),
      [...new Set(src.flatMap(x => x.works))].map(id => link('#' + id, esc(id))).join('、') || '—',
      f.screens.map(id => link('#' + prefix + 'screen-' + id, esc(screenName(id)))).join('、')] };
  })).sort((a, b) => Number(b.pending) - Number(a.pending));

  return '<div class="po-pilot po-model-page"><span id="' + prefix + 'data"></span>' +
    '<p class="po-model-lead">先從畫面索引找到要看的畫面；每張畫面卡列出這個畫面要的資料、欄位從哪個接口來、何時更新與取不到時怎麼辦。共用資料的白話說明與例子在後面，型別細節在型別參考。</p>' +
    '<h3>畫面索引</h3>' + index + '<h3>各畫面的資料</h3>' + screens +
    '<h3>資料說明</h3>' + po.dataNeeds.map(needCard).join('') +
    '<h3>型別參考</h3><p class="po-model-legend">欄位名後的 ? 代表選填；註解寫中文名稱、列舉值與缺值處理。金額與價格是後端原值，顯示前再換算。</p>' + types +
    '<h3>附錄：關係圖與全欄位來源</h3>' +
    (ctx.er ? foldGroup('型別關係圖（' + po.entities.filter(e => e.kind === 'entity').length + ' 個型別）',
      '<p class="po-model-legend">方塊是型別，線是包含關係；● 必填、○ 選填；線尾分岔代表「多個」。</p><div class="scroll">' + ctx.er + '</div>', !!ctx.print) : '') +
    foldGroup('全欄位來源總表（' + allRows.length + ' 筆，待確認排前面）', workTable('全欄位來源', ['欄位', '來源', '負責卡', '用在畫面'], allRows.map(r => r.cells)), !!ctx.print) + '</div>';
}

/* ───────────── Markdown ───────────── */

const cell = (t: string) => t.replace(/\|/g, '\\|').replace(/\n/g, '<br>');
const mdTable = (head: string[], rows: string[][]) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map(r => `| ${r.map(cell).join(' | ')} |`), ''];

export function modelPageMarkdown(plan: Plan, prefix: string, manifest: readonly ImageEntry[] = [], planHref = ''): string[] {
  const po = plan.po!;
  const screenName = (id: string) => po.screens.find(s => s.id === id)?.name ?? id;
  const needsOf = (screen: string) => po.dataNeeds.filter(d => d.screens.includes(screen));
  const api = (id: string) => `[API ${id}](${planHref}#api-${id.slice(1)})`;
  const source = (d: DataNeed, fields: NeedField[]) => {
    if (d.origin && d.origin !== 'api') return DATA_ORIGIN_LABEL[d.origin];
    const { apis, missing } = needSources(plan, d, fields);
    return [...apis.map(a => api(a.api) + (a.paths.length ? ' ' + [...new Set(a.paths.map(leaf))].map(x => '`' + x + '`').join('、') : ' 欄位待對照')),
      ...(missing.length ? ['待確認：' + missing.map(x => x.field.name).join('、')] : [])].join('<br>') || '待確認';
  };
  const out: string[] = ['先從畫面找資料；共用資料的白話說明與例子在「資料說明」，型別在「型別參考」。', '', '#### 各畫面的資料', ''];
  for (const s of po.screens) {
    const needs = needsOf(s.id);
    if (!needs.length) continue;
    const images = plan.works.flatMap(w => (w.designs ?? []).filter(b => b.screen === s.id).flatMap(b => designImages(b.node, manifest)));
    out.push('<a id="' + prefix + 'screen-' + s.id + '"></a>', '', '##### ' + s.name, '',
      ...(images.length ? [[...new Set(images.map(i => '[' + DEVICE_LABEL[i.device] + ' · ' + i.screen + '](' + encodeURI(i.file) + ')'))].join('、'), ''] : []),
      ...mdTable(['資料', '畫面上的欄位', '從哪裡來', '何時取得與更新', '取不到時'], needs.map(d => {
        const { fields, derived } = needFields(plan, d, s.id);
        return [`[${d.id} ${d.name}](#${prefix}${d.id})：${d.plain ?? d.meaning}`, fields.map(x => x.field.name).join('、') + (derived ? '（推導）' : ''),
          source(d, fields), timingText(d) + '：' + d.refresh, d.onError];
      })));
  }
  out.push('#### 資料說明', '');
  for (const d of po.dataNeeds) {
    const { fields } = needFields(plan, d);
    out.push('<a id="' + prefix + d.id + '"></a>', '', '##### ' + d.id + ' ' + d.name, '', d.plain ?? d.meaning, '',
      ...(d.example ? ['> 舉例：' + d.example, ''] : []),
      '- 從哪裡來：' + source(d, fields),
      '- 整理成：' + d.entities.map(id => '`' + (entityOf(plan, id)?.code ?? id) + '`').join('、'),
      '- 用在：' + d.screens.map(id => screenName(id) + '（' + needFields(plan, d, id).fields.map(x => x.field.name).join('、') + '）').join('；'),
      '- 何時取得：' + timingText(d) + '；' + d.refresh, '- 取不到時：' + d.onError, '- 限制：' + d.limits,
      '- 實作卡：' + ((d.works ?? []).join('、') || '未指定工作卡'), '');
  }
  out.push('#### 型別參考', '');
  for (const e of po.entities) out.push('<a id="' + prefix + e.id + '"></a>', '', '**`' + e.code + '` ' + e.name + '**　' + e.description, '', '```ts', tsInterface(plan, e), '```', '');
  return out;
}
