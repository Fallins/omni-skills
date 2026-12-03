/**
 * PO 篇幅的輸出：分頁 HTML 的「共用規格」分組、Markdown，以及 API 快照彈窗。
 * ER 圖與時序圖只畫在 HTML；Markdown 改用表格。同一份輸入永遠產出同樣的文字。
 */
import type { Api, Plan, Work } from './plan-schema.ts';
import { apiPath } from './plan-schema.ts';
import type { ApiSnapshots, PoEntity, PoField, PoFlow, PoLogic, PoMark, PoRule, PoSection, Port } from './plan-po.ts';
import {
  ACTOR_LABEL,
  COPY_CHANGE_LABEL,
  EVIDENCE_LABEL,
  FETCH_LABEL,
  FLOW_ACTORS,
  GAP_KIND_LABEL,
  NOTE_KINDS,
  NOTE_KIND_LABEL,
  OWNER_LABEL,
  PORT_LABEL,
  PORT_WORK_LABEL,
  SCENARIO_KINDS,
  SCENARIO_KIND_LABEL,
  STATE_LABEL,
  allFields,
  cleanSnapshot,
} from './plan-po.ts';

/** Jira 共用子任務可用的篇幅：plan 是協調層，其餘是 PO 篇幅切出來的。 */
export const SHARED_PARTS = ['plan', 'acceptance', 'model', 'demo', 'questions'] as const;
export type SharedPart = (typeof SHARED_PARTS)[number];

const MARK_LABEL: Record<PoMark, string> = { done: '定案', suggest: '建議', open: '待確認' };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type Inline = (text: string) => string;

/** 共用的名稱查詢 */
function lookup(plan: Plan) {
  const po = plan.po as PoSection;
  const byId = new Map(po.entities.map((e) => [e.id, e]));
  const screenName = (id: string) => po.screens.find((x) => x.id === id)?.name ?? id;
  const workName = (id: string) => plan.works.find((w) => w.id === id)?.name ?? id;
  const scenarioName = (id: string) => po.scenarios.find((x) => x.id === id)?.name ?? id;
  const fieldOf = (ref: string) => {
    const [id, code] = ref.split('.');
    const e = byId.get(id);
    return { e, f: e ? allFields(e).find((x) => x.code === code) : undefined };
  };
  const typeText = (t: string) => t.replace(/(enum|ref):(M\d+)/g, (_m, _k, id: string) => byId.get(id)?.code ?? id).replace(/^list:(.*)$/, '$1[]');
  /** 欄位條件裡的 M3.code 換成 Entity.code */
  const refText = (t: string) => t.replace(/\b(M\d{1,2})\.(\w+)/g, (m, id: string, code: string) => (byId.get(id) ? `${byId.get(id)!.code}.${code}` : m));
  return { po, byId, screenName, workName, scenarioName, fieldOf, typeText, refText };
}

/* ───────────── Markdown ───────────── */

const cell = (t: string) => t.replace(/\|/g, '\\|').replace(/\n/g, '<br>');

function mdTable(head: string[], rows: string[][]): string[] {
  return [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`), ''];
}

function mdField(plan: Plan, ref: string): string {
  const { fieldOf } = lookup(plan);
  const { e, f } = fieldOf(ref);
  return e && f ? `\`${e.code}.${f.code}\`（${e.name}的${f.name}）` : `\`${ref}\``;
}

function mdRule(plan: Plan, r: PoRule, h = '####'): string[] {
  const out = [`${h} ${r.title}（${OWNER_LABEL[r.owner]}）`, '', r.statement, ''];
  if (r.decision) out.push(...mdTable(r.decision.columns, r.decision.rows));
  out.push('**例子**', '', ...mdTable(['情況', '畫面應該'], r.examples.map((x) => [x.given, x.expect])));
  if (r.basis.length) out.push(`依據欄位：${r.basis.map((b) => mdField(plan, b)).join('、')}`, '');
  return out;
}

function mdFlow(plan: Plan, f: PoFlow, h = '####'): string[] {
  const apiName = (id: string) => plan.apis.find((a) => a.id === id)?.name ?? id;
  return [
    `${h} ${f.name}`,
    '',
    ...mdDiagram(`flow-${f.id}`, `${f.name}時序圖`),
    ...mdTable(['步驟', '從', '到', '內容', 'API'], f.steps.map((s, i) => [String(i + 1), ACTOR_LABEL[s.from], ACTOR_LABEL[s.to], s.text, (s.apis ?? []).map((a) => `${a} ${apiName(a)}`).join('、') || '—'])),
    '**失敗或刷新**',
    '',
    ...mdTable(['步驟', '情況', '處理', '狀態'], f.failures.map((x) => [String(x.step), x.what, x.handling, MARK_LABEL[x.mark ?? 'suggest']])),
  ];
}

function mdLogic(plan: Plan, l: PoLogic, h = '####'): string[] {
  return [
    `${h} ${l.name}`,
    '',
    l.purpose,
    '',
    `- 輸入：${l.inputs.map((b) => mdField(plan, b)).join('、') || '—'}`,
    `- 輸出：${l.output}`,
    '',
    '**步驟**',
    '',
    ...l.steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    ...mdTable(['輸入情況', '結果'], l.examples.map((x) => [x.input, x.output])),
    '<details>',
    '<summary>給工程師的 pseudocode</summary>',
    '',
    '```text',
    l.code,
    '```',
    '',
    '</details>',
    '',
  ];
}

function mdPremise(plan: Plan): string[] {
  const po = plan.po as PoSection;
  return [
    '### 核心前提與端口',
    '',
    ...po.premises.map((p) => `- **${p.title}**（${MARK_LABEL[p.mark ?? 'suggest']}）：${p.text}`),
    '',
    ...mdTable(
      ['畫面', '要處理的狀態', ...po.ports.map((p) => PORT_LABEL[p])],
      po.screens.map((s) => [s.name + (s.note ? `<br>${s.note}` : ''), s.states.map((x) => STATE_LABEL[x]).join('、'), ...po.ports.map((p) => {
        const pw = s.ports[p];
        return pw ? `${PORT_WORK_LABEL[pw.work]}${pw.note ? `：${pw.note}` : ''}` : '—';
      })]),
    ),
  ];
}

function mdPortNotes(plan: Plan): string[] {
  const { po, screenName } = lookup(plan);
  return [
    '### 各端注意事項',
    '',
    ...mdTable(['端', '分類', '畫面', '內容'], po.portNotes.map((n) => [PORT_LABEL[n.port], NOTE_KIND_LABEL[n.kind], n.screens?.length ? n.screens.map(screenName).join('、') : '整頁通用', n.text])),
  ];
}

function mdModel(plan: Plan): string[] {
  const { po, byId, screenName, typeText } = lookup(plan);
  const out = ['### 資料模型', '', ...(diagramSrc.er ? mdDiagram('er', '資料模型關聯圖') : ['ER 圖只在 HTML 版；這裡用關係表和欄位表。', ''])];
  const rel = po.entities.flatMap((e) => (e.relations ?? []).map((r) => {
    const [a, b] = r.cardinality.split(':');
    const word = (c: string) => (c === 'n' ? '多個' : '一個');
    return [`${word(a)} \`${e.code}\`（${e.name}）`, `${word(b)} \`${byId.get(r.to)?.code ?? r.to}\`（${byId.get(r.to)?.name ?? ''}）`, r.label];
  }));
  if (rel.length) out.push('**關係一覽**', '', ...mdTable(['從', '對應', '說明'], rel));
  const mapOf = (ref: string) => (po.backend?.mappings ?? []).filter((m) => m.field === ref).map((m) => `${m.api} \`${m.path}\``).join('<br>');
  const fieldRow = (e: PoEntity, f: PoField, prefix = '') => [
    `${prefix}\`${f.code}\`（${f.name}）${f.note ? `<br>${f.note}` : ''}`,
    `\`${typeText(f.type)}\``,
    f.required ? '必填' : '選填',
    f.missing ?? '—',
    f.screens.map(screenName).join('、'),
    ...(po.backend ? [mapOf(`${e.id}.${f.code}`) || '未對照'] : []),
  ];
  for (const e of po.entities.filter((x) => x.kind === 'entity')) {
    const rows = [...(e.fields ?? []).map((f) => fieldRow(e, f)), ...(e.variants ?? []).flatMap((v) => v.fields.map((f) => fieldRow(e, f, `（只有 ${v.when} 時）`)))];
    out.push(`#### \`${e.code}\` ${e.name}`, '', e.description, '', ...mdTable(['欄位', '型別', '必填', '缺值處理', '用在', ...(po.backend ? ['後端來源'] : [])], rows));
  }
  const enums = po.entities.filter((x) => x.kind === 'enum');
  if (enums.length) out.push('#### 列舉', '', ...mdTable(['列舉', '可以是'], enums.map((e) => [`\`${e.code}\`（${e.name}）`, (e.values ?? []).map((v) => `\`${v.code}\` ${v.name}${v.note ? `（${v.note}）` : ''}`).join('<br>')])));
  return out;
}

function mdData(plan: Plan): string[] {
  const { po, byId, screenName } = lookup(plan);
  const apisFor = (ents: string[]) => [...new Set((po.backend?.mappings ?? []).filter((m) => ents.includes(m.field.split('.')[0])).map((m) => m.api))];
  return [
    '### 畫面需要的資料',
    '',
    ...mdTable(
      ['資料', '取得時機', '更新與失效', '取不到時', '限制', '用在', '後端 API'],
      po.dataNeeds.map((d) => [
        `**${d.name}**<br>${d.meaning}<br>${d.entities.map((x) => `\`${byId.get(x)?.code ?? x}\``).join(' ')}`,
        d.timing.map((t) => FETCH_LABEL[t]).join('、'),
        d.refresh,
        d.onError,
        d.limits,
        d.screens.map(screenName).join('、'),
        apisFor(d.entities).join('、') || '待後端提供',
      ]),
    ),
  ];
}

function mdApis(plan: Plan): string[] {
  if (!plan.apis.length) return [];
  return ['### API', '', ...mdTable(['代號', '名稱', '路徑', '後端文件'], plan.apis.map((a) => [a.id, a.name, `\`${apiPath(a)}\``, a.spec ? `[開啟](${a.spec})` : '還沒有']))];
}

function mdBackend(plan: Plan): string[] {
  const po = plan.po as PoSection;
  if (!po.backend) return [];
  return [
    '### 後端對照',
    '',
    ...mdTable(['模型欄位', 'API', '後端欄位'], po.backend.mappings.map((m) => [mdField(plan, m.field), m.api, `\`${m.path}\``])),
    ...(po.backend.gaps.length ? ['**對不上的地方**', '', ...po.backend.gaps.map((g) => `- ${GAP_KIND_LABEL[g.kind]}：${g.text}${g.question ? `（要問：${g.question}）` : ''}`), ''] : []),
  ];
}

function mdScenarios(plan: Plan): string[] {
  const { po, screenName } = lookup(plan);
  const stagesOf = (id: string) => po.stages.filter((g) => g.scenarios.includes(id)).map((g) => g.name).join('、') || '還沒排';
  const missing = SCENARIO_KINDS.filter((k) => !po.scenarios.some((x) => x.kind === k));
  return [
    '### 共用測試情境',
    '',
    '兩端用同一份假資料自測，Demo 也照它走。',
    '',
    ...(missing.length ? [`還沒有的情境類別：${missing.map((k) => SCENARIO_KIND_LABEL[k]).join('、')}`, ''] : []),
    ...mdTable(['#', '情境', '準備的資料', '預期看到', '在哪些畫面驗', '哪個階段跑'], po.scenarios.map((x, i) => [String(i + 1), `${x.name}（${SCENARIO_KIND_LABEL[x.kind]}）`, x.data, x.expect, x.screens.map(screenName).join('、'), stagesOf(x.id)])),
  ];
}

function mdStages(plan: Plan): string[] {
  const { po, workName, scenarioName } = lookup(plan);
  return [
    '### 階段與驗收證據',
    '',
    ...mdTable(['階段', '證據', '工作', '要跑的情境', '不涵蓋'], po.stages.map((g, i) => [`${i + 1}. ${g.name}`, EVIDENCE_LABEL[g.evidence], g.works.map(workName).join('、'), g.scenarios.map(scenarioName).join('、'), g.notCovered])),
  ];
}

function mdCopy(plan: Plan, work?: string, level = 3): string[] {
  const { po, screenName, refText } = lookup(plan);
  const list = po.copy.filter((c) => work === undefined || c.work === work);
  if (!list.length) return [];
  return [
    `${'#'.repeat(level)} 文案與翻譯`,
    '',
    ...mdTable(
      ['用途', '現況 → 調整後', '什麼時候用', ...po.ports.map((p) => PORT_LABEL[p])],
      list.map((c) => [
        `${c.name}<br>${screenName(c.screen)}`,
        `${c.before !== undefined ? `~~${c.before}~~ → ` : '（新增）'}${c.after}`,
        c.when ? refText(c.when) : '—',
        ...po.ports.map((p) => `${COPY_CHANGE_LABEL[c.change[p]!] ?? '—'}<br>${c.keys[p] ? `\`${c.keys[p]}\`` : 'key 待交付'}`),
      ]),
    ),
  ];
}

function mdDemo(plan: Plan): string[] {
  const { po, scenarioName } = lookup(plan);
  if (!po.demo) return [];
  const d = po.demo;
  return [
    '### Demo 議程',
    '',
    `- 時間：${d.when}`,
    `- 主持：${d.host}`,
    `- 展示：${d.presenters}`,
    '',
    '**展示順序**',
    '',
    ...d.order.map((o, i) => `${i + 1}. **${o.title}**：${o.text}${o.scenarios?.length ? `（情境：${o.scenarios.map(scenarioName).join('、')}）` : ''}`),
    '',
    '**會前準備**',
    '',
    ...d.prep.map((x) => `- **${x.title}**：${x.text}`),
    '',
    '**資料標示**',
    '',
    ...po.stages.map((g) => `- ${EVIDENCE_LABEL[g.evidence]}｜${g.name}：${g.scenarios.map(scenarioName).join('、')}`),
    '',
  ];
}

/** 歸某張卡（或 undefined＝多張卡共用）的規則、流程、邏輯 */
function mdOwned(plan: Plan, work: string | undefined, level = 3): string[] {
  const po = plan.po as PoSection;
  const g = '#'.repeat(level);
  const h = '#'.repeat(level + 1);
  const rules = po.rules.filter((x) => x.work === work);
  const flows = po.flows.filter((x) => x.work === work);
  const logic = po.logic.filter((x) => x.work === work);
  const title = work ? '' : '多張卡共用的';
  return [
    ...(rules.length ? [`${g} ${title}規則與負責端`, '', ...rules.flatMap((r) => mdRule(plan, r, h))] : []),
    ...(flows.length ? [`${g} ${title}關鍵流程`, '', ...flows.flatMap((f) => mdFlow(plan, f, h))] : []),
    ...(logic.length ? [`${g} ${title}邏輯`, '', ...logic.flatMap((l) => mdLogic(plan, l, h))] : []),
  ];
}

/**
 * Markdown 要嵌的圖：鍵是 poDiagrams 的 name，值是圖片網址或相對路徑（例如上傳到 Jira 的附件）。
 * 沒給就只有表格；每個輸出函式開頭設定一次。
 */
export type DiagramSrc = Record<string, string>;
let diagramSrc: DiagramSrc = {};
const mdDiagram = (name: string, alt: string) => (diagramSrc[name] ? [`![${alt}](${diagramSrc[name]})`, ''] : []);

/** 完整 Markdown 裡的 PO 篇幅（## 共用規格） */
export function poMarkdown(plan: Plan, heading: string, diagrams: DiagramSrc = {}): string[] {
  if (!plan.po) return [];
  diagramSrc = diagrams;
  return [
    `## ${heading}`,
    '',
    ...mdPremise(plan),
    ...mdModel(plan),
    ...mdData(plan),
    ...mdOwned(plan, undefined),
    ...plan.works.flatMap((w) => {
      const owned = mdOwned(plan, w.id, 4);
      return owned.length ? [`### ${w.name}的規格`, '', ...owned] : [];
    }),
    ...mdPortNotes(plan),
    ...mdCopy(plan),
    ...mdScenarios(plan),
    ...mdStages(plan),
    ...mdDemo(plan),
    ...mdBackend(plan),
  ];
}

/** 協調層子任務要附上的 PO 內容：前提、端口、各端注意事項 */
export function poPlanPartMarkdown(plan: Plan): string[] {
  if (!plan.po) return [];
  return ['## 共用規格：前提與端口', '', ...mdPremise(plan), ...mdPortNotes(plan)];
}

/** 工作卡子任務要附上的 PO 內容：做在哪一端，以及歸這張卡的規則、流程、邏輯、文案 */
export function poWorkMarkdown(plan: Plan, w: Work, diagrams: DiagramSrc = {}): string[] {
  if (!plan.po) return [];
  diagramSrc = diagrams;
  const out = [`**做在：**${(w.ports ?? []).map((p) => PORT_LABEL[p]).join('、') || '—'}`, ''];
  return [...out, ...mdOwned(plan, w.id, 4), ...mdCopy(plan, w.id, 4)];
}

/** PO 篇幅切出來的共用子任務（acceptance、model、demo） */
export function poPartMarkdown(plan: Plan, part: Exclude<SharedPart, 'plan' | 'questions'>, diagrams: DiagramSrc = {}): string[] {
  if (!plan.po) throw new Error(`Shared part "${part}" needs plan.po`);
  diagramSrc = diagrams;
  if (part === 'acceptance') return ['## 內部驗收重點', '', ...mdScenarios(plan), ...mdStages(plan)];
  if (part === 'model') return ['## model／interface', '', ...mdModel(plan), ...mdData(plan), ...mdApis(plan), ...mdBackend(plan), ...mdOwned(plan, undefined)];
  if (!plan.po.demo) throw new Error('Shared part "demo" needs plan.po.demo');
  return ['## Demo 議程與會議紀錄', '', ...mdDemo(plan)];
}

/* ───────────── HTML ───────────── */

/** 段落：遇到句號或分號換行 */
function prose(inline: Inline, t: string): string {
  return t
    .split(/(?<=[。；])/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map(inline)
    .join('<br>');
}

/** API 編號標籤：點了開快照彈窗 */
export function apiChip(api: Api | undefined, id: string, withName = true): string {
  return `<button type="button" class="api-chip" data-api="${esc(id)}" title="${esc(api ? `${api.name}　${apiPath(api)}` : id)}">${esc(id)}${withName && api ? ` ${esc(api.name)}` : ''}<span class="ext">↗</span></button>`;
}

/** ER 圖：由上往下分層、資料表樣式方塊、鴉爪記號；有後端對照時標來源 API。 */
/** 每個實體的資料來源 API（由後端對照推得） */
function apiSourcesOf(plan: Plan): Map<string, Api[]> {
  const out = new Map<string, Api[]>();
  for (const m of plan.po?.backend?.mappings ?? []) {
    const id = m.field.split('.')[0];
    const list = out.get(id) ?? [];
    const a = plan.apis.find((x) => x.id === m.api);
    if (a && !list.includes(a)) list.push(a);
    out.set(id, list);
  }
  return out;
}

export interface PoDiagram {
  /** 固定名稱：er、flow-F1；拿來當附件檔名與 Markdown 的 diagrams 鍵 */
  name: string;
  title: string;
  width: number;
  height: number;
  /** 單獨的 SVG 檔：內含樣式與白底，不依賴頁面 CSS，可以直接轉成 PNG */
  svg: string;
}

/** 單獨輸出 ER 圖與每條流程的時序圖，給 Jira 附件之類不能放 HTML 的地方轉成圖片用 */
export function poDiagrams(plan: Plan): PoDiagram[] {
  const po = plan.po;
  if (!po) return [];
  const apiName = (id: string) => plan.apis.find((a) => a.id === id)?.name ?? id;
  const standalone = (name: string, title: string, svg: string): PoDiagram => {
    const m = /^<svg class="([^"]+)" viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)" style="[^"]*"/.exec(svg);
    if (!m) throw new Error(`diagram ${name}: unexpected svg header`);
    const [, cls, w, h] = m;
    const head = `<svg class="${cls}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="-apple-system,BlinkMacSystemFont,'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif"`;
    const body = svg.slice(m[0].length).replace(/^([^>]*>)/, `$1<style>${DIAGRAM_CSS}</style><rect width="100%" height="100%" fill="#fff"/>`);
    return { name, title, width: Number(w), height: Number(h), svg: `${head}${body}` };
  };
  const out: PoDiagram[] = [];
  if (po.entities.some((e) => e.kind === 'entity')) out.push(standalone('er', '資料模型關聯圖', erSvg(po, apiSourcesOf(plan))));
  for (const f of po.flows) out.push(standalone(`flow-${f.id}`, `${f.name}時序圖`, seqSvg(f, apiName)));
  return out;
}

export function erSvg(po: PoSection, apiSources: Map<string, Api[]>): string {
  const ents = po.entities.filter((e) => e.kind === 'entity');
  if (!ents.length) return '';
  const byId = new Map(po.entities.map((e) => [e.id, e]));
  const layer = new Map<string, number>(ents.map((e) => [e.id, 0]));
  for (let round = 0; round < ents.length; round += 1)
    for (const e of ents) for (const r of e.relations ?? []) if (layer.has(r.to)) layer.set(r.to, Math.max(layer.get(r.to)!, layer.get(e.id)! + 1));
  const hasIncoming = new Set(ents.flatMap((e) => (e.relations ?? []).map((r) => r.to)));
  for (const e of ents)
    if (!hasIncoming.has(e.id) && e.relations?.length) layer.set(e.id, Math.max(0, Math.min(...e.relations.map((r) => layer.get(r.to) ?? 1)) - 1));
  const typeLabel = (t: string) => t.replace(/(enum|ref):(M\d+)/g, (_m, _k, id: string) => byId.get(id)?.code ?? id).replace(/^list:(.*)$/, '$1[]');

  const W = 250, GX = 90, GY = 76, ROW = 22, HEAD = 40, SRC = 20;
  type Row = { code: string; type: string; required: boolean } | { band: string };
  const rowsOf = (e: PoEntity): Row[] => {
    const rows: Row[] = (e.fields ?? []).map((f) => ({ code: f.code, type: typeLabel(f.type), required: f.required }));
    for (const v of e.variants ?? []) {
      rows.push({ band: `只有 ${v.when} 時` });
      for (const f of v.fields) rows.push({ code: f.code, type: typeLabel(f.type), required: f.required });
    }
    return rows;
  };
  const heightOf = (e: PoEntity) => {
    const src = apiSources.get(e.id) ?? [];
    return HEAD + src.length * SRC + (src.length ? 6 : 0) + rowsOf(e).length * ROW + 6;
  };
  const parents = new Map<string, string[]>();
  for (const e of ents) for (const r of e.relations ?? []) parents.set(r.to, [...(parents.get(r.to) ?? []), e.id]);
  const maxLayer = Math.max(...layer.values());
  /** 畫布寬度跟著最寬的一層走，資料少時不會留一大片空白、也不會在窄版面出現捲軸 */
  const widest = Math.max(1, ...Array.from({ length: maxLayer + 1 }, (_, l) => ents.filter((e) => layer.get(e.id) === l).length));
  const CW = widest * W + (widest - 1) * GX + 40;
  const boxes = new Map<string, { x: number; y: number; h: number }>();
  let top = 20;
  for (let l = 0; l <= maxLayer; l += 1) {
    const row = ents.filter((e) => layer.get(e.id) === l);
    if (!row.length) continue;
    const key = (e: PoEntity) => {
      const px = (parents.get(e.id) ?? []).map((p) => boxes.get(p)?.x).filter((x): x is number => x !== undefined);
      return px.length ? px.reduce((a, b) => a + b, 0) / px.length : Number.MAX_SAFE_INTEGER;
    };
    row.sort((a, b) => key(a) - key(b));
    const total = row.length * W + (row.length - 1) * GX;
    let x = Math.max(20, (CW - total) / 2);
    for (const e of row) {
      boxes.set(e.id, { x, y: top, h: heightOf(e) });
      x += W + GX;
    }
    top += Math.max(...row.map(heightOf)) + GY;
  }
  const body: string[] = [];
  for (const e of ents) {
    const { x, y, h } = boxes.get(e.id)!;
    const src = apiSources.get(e.id) ?? [];
    const g: string[] = [];
    g.push(`<rect class="box" x="${x}" y="${y}" width="${W}" height="${h}" rx="6"/>`);
    g.push(`<path class="head" d="M${x} ${y + 6} a6 6 0 0 1 6 -6 h${W - 12} a6 6 0 0 1 6 6 v${HEAD - 6} h-${W} z"/>`);
    g.push(`<text class="nm" x="${x + 12}" y="${y + 25}">${esc(e.name)}</text><text class="cd" x="${x + W - 12}" y="${y + 25}" text-anchor="end">${esc(e.code)}</text>`);
    let ty = y + HEAD;
    if (src.length) {
      ty += 4;
      for (const a of src) {
        g.push(`<text class="src" data-api="${esc(a.id)}" x="${x + 12}" y="${ty + 14}">來源 ${esc(a.id)} ${esc(a.name)} ↗</text>`);
        ty += SRC;
      }
      ty += 2;
    }
    rowsOf(e).forEach((r, i) => {
      const ry = ty + i * ROW;
      if ('band' in r) {
        g.push(`<rect class="band" x="${x + 1}" y="${ry}" width="${W - 2}" height="${ROW}"/><text class="bandt" x="${x + 12}" y="${ry + 15}">◆ ${esc(r.band)}</text>`);
        return;
      }
      if (i > 0) g.push(`<line class="sep" x1="${x}" y1="${ry}" x2="${x + W}" y2="${ry}"/>`);
      g.push(`<circle class="${r.required ? 'req' : 'opt'}" cx="${x + 14}" cy="${ry + 11}" r="3.5"/>`);
      g.push(`<text class="f" x="${x + 26}" y="${ry + 15}">${esc(r.code)}</text><text class="t" x="${x + W - 12}" y="${ry + 15}" text-anchor="end">${esc(r.type)}</text>`);
    });
    body.push(`<g class="ent">${g.join('')}</g>`);
  }
  const edges: string[] = [];
  const labels: string[] = [];
  const outAll = new Map<string, number>(), inAll = new Map<string, number>();
  for (const e of ents) for (const r of e.relations ?? []) {
    outAll.set(e.id, (outAll.get(e.id) ?? 0) + 1);
    inAll.set(r.to, (inAll.get(r.to) ?? 0) + 1);
  }
  const outN = new Map<string, number>(), inN = new Map<string, number>();
  for (const e of ents)
    for (const r of e.relations ?? []) {
      const a = boxes.get(e.id), b = boxes.get(r.to);
      if (!a || !b) continue;
      const o = outN.get(e.id) ?? 0, k = inN.get(r.to) ?? 0;
      outN.set(e.id, o + 1);
      inN.set(r.to, k + 1);
      const x1 = a.x + W / 2 + (o - ((outAll.get(e.id) ?? 1) - 1) / 2) * 60;
      const x2 = b.x + W / 2 + (k - ((inAll.get(r.to) ?? 1) - 1) / 2) * 60;
      const y1 = a.y + a.h, y2 = b.y;
      const ym = y2 - GY / 2;
      const [c1, c2] = r.cardinality.split(':');
      const mark = (c: string) => (c === 'n' ? 'po-many' : 'po-one');
      edges.push(`<path class="rel" d="M${x1} ${y1} V${ym} H${x2} V${y2}" marker-start="url(#${mark(c1)})" marker-end="url(#${mark(c2)})"/>`);
      const lw = [...r.label].length * 12.5 + 16;
      const lx = x1 === x2 ? x1 : (x1 + x2) / 2;
      labels.push(`<rect class="pill" x="${lx - lw / 2}" y="${ym - 10}" width="${lw}" height="20" rx="10"/><text class="rl" x="${lx}" y="${ym + 4}" text-anchor="middle">${esc(r.label)}</text>`);
    }
  const width = Math.max(CW, ...[...boxes.values()].map((b) => b.x + W + 20));
  const height = Math.max(...[...boxes.values()].map((b) => b.y + b.h)) + 20;
  const defs = `<defs><marker id="po-one" viewBox="0 0 12 12" refX="12" refY="6" markerWidth="12" markerHeight="12" orient="auto-start-reverse"><path d="M4 0 V12" class="mk"/></marker><marker id="po-many" viewBox="0 0 12 12" refX="12" refY="6" markerWidth="12" markerHeight="12" orient="auto-start-reverse"><path d="M0 6 L12 0 M0 6 L12 6 M0 6 L12 12" class="mk"/></marker></defs>`;
  return `<svg class="po-er" viewBox="0 0 ${width} ${height}" style="width:100%;min-width:${Math.round(width * 0.85)}px;max-width:${width}px" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="資料模型關聯圖">${defs}${edges.join('')}${labels.join('')}${body.join('')}</svg>`;
}

/** 時序圖：使用者、前端、後端 API、推播各一條線，步驟由上到下編號 */
export function seqSvg(f: PoFlow, apiName: (id: string) => string): string {
  const COL = 210, TOP = 56, STEP = 58;
  /** 只畫這條流程用到的角色，順序固定 */
  const actors = FLOW_ACTORS.filter((a) => f.steps.some((s) => s.from === a || s.to === a));
  const x = (a: (typeof FLOW_ACTORS)[number]) => 90 + actors.indexOf(a) * COL;
  const h = TOP + f.steps.length * STEP + 24;
  const w = 90 + (actors.length - 1) * COL + 120;
  const parts: string[] = [];
  for (const a of actors) parts.push(`<rect class="actor" x="${x(a) - 55}" y="8" width="110" height="30" rx="6"/><text class="an" x="${x(a)}" y="28" text-anchor="middle">${ACTOR_LABEL[a]}</text><line class="life" x1="${x(a)}" y1="38" x2="${x(a)}" y2="${h - 8}"/>`);
  f.steps.forEach((s, i) => {
    const y = TOP + i * STEP + 22;
    const x1 = x(s.from), x2 = x(s.to);
    const fail = f.failures.some((z) => z.step === i + 1);
    const self = x1 === x2;
    parts.push(
      self
        ? `<path class="msg" d="M${x1} ${y - 4} h40 v14 h-34" fill="none" marker-end="url(#po-ah)"/>`
        : `<line class="msg${s.from === 'api' || s.from === 'push' ? ' back' : ''}" x1="${x1}" y1="${y}" x2="${x2 + (x2 > x1 ? -6 : 6)}" y2="${y}" marker-end="url(#po-ah)"/>`,
    );
    parts.push(`<text class="mt" x="${self ? x1 + 48 : (x1 + x2) / 2}" y="${y - 8}" text-anchor="${self ? 'start' : 'middle'}">${i + 1}. ${esc(s.text)}${fail ? ' ⚠' : ''}</text>`);
    if (s.apis?.length) {
      let ax = (self ? x1 + 48 : (x1 + x2) / 2 - (s.apis.length * 44) / 2);
      for (const a of s.apis) {
        parts.push(`<g class="apichip" data-api="${esc(a)}"><title>${esc(apiName(a))}</title><rect x="${ax}" y="${y + 6}" width="38" height="18" rx="9"/><text x="${ax + 19}" y="${y + 19}" text-anchor="middle">${esc(a)}</text></g>`);
        ax += 44;
      }
    }
  });
  return `<svg class="po-seq" viewBox="0 0 ${w} ${h}" style="width:100%;min-width:${Math.min(w, 760)}px;max-width:${w}px" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(f.name)}時序圖"><defs><marker id="po-ah" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#5b636e"/></marker></defs>${parts.join('')}</svg>`;
}

export interface PoPage {
  id: string;
  nav: string;
  body: string;
}

/** 「共用規格」分組的頁面 */
export function poPages(plan: Plan, opts: { inline: Inline; print: boolean }): PoPage[] {
  if (!plan.po) return [];
  const { po, byId, screenName, workName, scenarioName, fieldOf, typeText, refText } = lookup(plan);
  const p = (t: string) => prose(opts.inline, t);
  const apiById = new Map(plan.apis.map((a) => [a.id, a]));
  const chip = (id: string, withName = true) => apiChip(apiById.get(id), id, withName);
  const scList = (ids: string[]) => ids.map((x) => `<span class="chip">${esc(screenName(x))}</span>`).join('');
  const ownerTag = (w?: string) => `<span class="own">${w ? `歸 <a href="#${esc(w)}">${esc(workName(w))}</a>` : '多張卡共用'}</span>`;
  const fieldRef = (ref: string) => {
    const { e, f } = fieldOf(ref);
    return e && f ? `<code>${esc(e.code)}.${esc(f.code)}</code><span class="zh">${esc(e.name)}的${esc(f.name)}</span>` : `<code>${esc(ref)}</code>`;
  };
  const entRef = (id: string) => `<code>${esc(byId.get(id)?.code ?? id)}</code><span class="zh">${esc(byId.get(id)?.name ?? '')}</span>`;
  const mark = (m?: PoMark) => `<span class="pmark ${m ?? 'suggest'}">${MARK_LABEL[m ?? 'suggest']}</span>`;
  const open = opts.print ? ' open' : '';
  const apiSources = apiSourcesOf(plan);
  const mapOf = (ref: string) => (po.backend?.mappings ?? []).filter((m) => m.field === ref).map((m) => `${chip(m.api, false)} <code>${esc(m.path)}</code>`).join('<br>');
  const wrap = (title: string, inner: string) => `<div class="po"><h2>${esc(title)}</h2>${inner}</div>`;
  const pages: PoPage[] = [];

  pages.push({
    id: 'po-premise',
    nav: '核心前提與端口',
    body: wrap('核心前提與端口', `<div class="cards">${po.premises.map((x) => `<div class="pcard"><div class="ch">${mark(x.mark)}<b>${esc(x.title)}</b></div><div>${p(x.text)}</div></div>`).join('')}</div>
<h3>畫面 × 端口</h3><table><thead><tr><th>畫面</th><th>要處理的狀態</th>${po.ports.map((x) => `<th>${PORT_LABEL[x]}</th>`).join('')}</tr></thead><tbody>${po.screens
      .map((s) => `<tr><td><b>${esc(s.name)}</b>${s.note ? `<div class="sub">${p(s.note)}</div>` : ''}</td><td>${s.states.map((st) => `<span class="chip">${STATE_LABEL[st]}</span>`).join('')}</td>${po.ports
        .map((x) => {
          const pw = s.ports[x];
          return `<td>${pw ? `<span class="work ${pw.work}">${PORT_WORK_LABEL[pw.work]}</span>${pw.note ? `<div class="sub">${p(pw.note)}</div>` : ''}` : '—'}</td>`;
        })
        .join('')}</tr>`)
      .join('')}</tbody></table>`),
  });

  const relRows = po.entities.flatMap((e) => (e.relations ?? []).map((r) => {
    const [c1, c2] = r.cardinality.split(':');
    const word = (c: string) => (c === 'n' ? '多個' : '一個');
    return `<tr><td>${word(c1)} <code>${esc(e.code)}</code>${esc(e.name)}</td><td>對應 ${word(c2)} <code>${esc(byId.get(r.to)?.code ?? r.to)}</code>${esc(byId.get(r.to)?.name ?? '')}</td><td>${esc(r.label)}</td></tr>`;
  }));
  const cols = po.backend ? 6 : 5;
  const fieldRow = (e: PoEntity, f: PoField, cls: string) =>
    `<tr class="${cls}"><td><code>${esc(f.code)}</code><span class="zh">${esc(f.name)}</span>${f.note ? `<div class="sub">${p(f.note)}</div>` : ''}</td><td><code>${esc(typeText(f.type))}</code></td><td>${f.required ? '<span class="dot req"></span>必填' : '<span class="dot opt"></span>選填'}</td><td>${f.missing ? p(f.missing) : '—'}</td><td>${scList(f.screens)}</td>${po.backend ? `<td>${mapOf(`${e.id}.${f.code}`) || '<span class="warn">未對照</span>'}</td>` : ''}</tr>`;
  pages.push({
    id: 'po-model',
    nav: '資料模型',
    body: wrap('資料模型', `<details class="howto"${open || ' open'}><summary>怎麼看這張圖</summary><ol>
<li><b>每個方塊是一種資料。</b>上方是中文名，右邊灰字是程式裡用的英文名。</li>
<li><b>方塊裡一行是一個欄位。</b>左邊是英文欄位名，右邊是型別。<span class="dot req"></span> 是必填，<span class="dot opt"></span> 是選填；選填欄位缺值時怎麼處理，寫在下面的欄位表。</li>
<li><b>黃色那一列以下</b>，是只有某種情況才有的欄位。</li>
<li><b>線是兩種資料的關係，看線兩端的記號。</b>一條直線代表「一個」，分岔的爪代表「多個」；線上的字是關係的說明。</li>
<li><b>型別寫的是另一個英文名</b>，代表值只能從那個列舉裡選，或指向那種資料；後面加 <code>[]</code> 代表是一串清單。</li>
${po.backend ? '<li><b>藍字「來源」</b>是這個方塊的資料由哪支後端 API 提供，點了可以看後端文件。</li>' : ''}
</ol></details>
<div class="scroll">${erSvg(po, apiSources)}</div>
${relRows.length ? `<h3>關係一覽</h3><table class="narrow"><thead><tr><th>從</th><th>到</th><th>說明</th></tr></thead><tbody>${relRows.join('')}</tbody></table>` : ''}
${po.entities
      .filter((e) => e.kind === 'entity')
      .map((e) => `<h3><code class="big">${esc(e.code)}</code> ${esc(e.name)}</h3><p class="sub">${p(e.description)}</p><table><thead><tr><th>欄位</th><th>型別</th><th>必填</th><th>缺值處理</th><th>用在</th>${po.backend ? '<th>後端來源</th>' : ''}</tr></thead><tbody>${(e.fields ?? []).map((f) => fieldRow(e, f, '')).join('')}${(e.variants ?? [])
        .map((v) => `<tr class="vh"><td colspan="${cols}">◆ 只有 ${esc(v.when)} 時</td></tr>${v.fields.map((f) => fieldRow(e, f, 'v')).join('')}`)
        .join('')}</tbody></table>`)
      .join('')}
${po.entities.some((e) => e.kind === 'enum') ? `<h3>列舉</h3><table><thead><tr><th>列舉</th><th>可以是</th></tr></thead><tbody>${po.entities
      .filter((e) => e.kind === 'enum')
      .map((e) => `<tr><td><code class="big">${esc(e.code)}</code><span class="zh">${esc(e.name)}</span></td><td>${(e.values ?? []).map((v) => `<code>${esc(v.code)}</code> ${esc(v.name)}${v.note ? `<span class="sub">（${esc(v.note)}）</span>` : ''}`).join('<br>')}</td></tr>`)
      .join('')}</tbody></table>` : ''}`),
  });

  pages.push({
    id: 'po-data',
    nav: '畫面需要的資料',
    body: wrap('畫面需要的資料', `<table><thead><tr><th>資料</th><th>取得時機</th><th>更新與失效</th><th>取不到時</th><th>限制</th><th>用在</th><th>後端 API</th></tr></thead><tbody>${po.dataNeeds
      .map((d) => {
        const apisFor = [...new Set((po.backend?.mappings ?? []).filter((m) => d.entities.includes(m.field.split('.')[0])).map((m) => m.api))];
        return `<tr><td><b>${esc(d.name)}</b><div class="sub">${p(d.meaning)}</div><div class="models">${d.entities.map(entRef).join('')}</div></td><td>${d.timing.map((t) => `<span class="chip">${FETCH_LABEL[t]}</span>`).join('')}</td><td>${p(d.refresh)}</td><td class="${/沒有定義|未定義/.test(d.onError) ? 'warn' : ''}">${p(d.onError)}</td><td>${p(d.limits)}</td><td>${scList(d.screens)}</td><td>${apisFor.length ? apisFor.map((a) => chip(a)).join('') : '<span class="warn">待後端提供</span>'}</td></tr>`;
      })
      .join('')}</tbody></table>`),
  });

  pages.push({
    id: 'po-rules',
    nav: '規則與負責端',
    body: wrap('規則與負責端', `<p class="sub">每條規則先看一句話，再看判斷表或例子。<br>「負責」是這條規則由哪一邊保證正確：後端負責時，前端只照後端給的值顯示、不自己算。</p>
<div class="rules">${po.rules
      .map((r) => `<article class="rule" id="po-${esc(r.id)}"><header><b>${esc(r.title)}</b><span><span class="owner ${r.owner}">${OWNER_LABEL[r.owner]}</span>${ownerTag(r.work)}</span></header>
<div class="stmt">${p(r.statement)}</div>
${r.decision ? `<table class="decision"><thead><tr>${r.decision.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.decision.rows.map((row) => `<tr>${row.map((c) => `<td>${opts.inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}
<div class="lbl">例子</div><table class="extable"><thead><tr><th>情況</th><th>畫面應該</th></tr></thead><tbody>${r.examples.map((x) => `<tr><td>${p(x.given)}</td><td>${p(x.expect)}</td></tr>`).join('')}</tbody></table>
${r.basis.length ? `<div class="basis"><span class="lbl">依據欄位</span>${r.basis.map((b) => `<span class="fref">${fieldRef(b)}</span>`).join('')}</div>` : ''}</article>`)
      .join('')}</div>`),
  });

  pages.push({
    id: 'po-flows',
    nav: '關鍵流程',
    body: wrap('關鍵流程', `<p class="sub">由上往下照順序讀，箭頭是誰把什麼交給誰。<br>帶 ⚠ 的步驟有失敗處理，寫在圖下面的表；藍色編號是用到的 API，點了看後端文件。</p>${po.flows
      .map((f) => `<h3 id="po-${esc(f.id)}">${esc(f.name)} ${ownerTag(f.work)}</h3><div class="scroll">${seqSvg(f, (id) => {
        const a = apiById.get(id);
        return a ? `${a.name}　${apiPath(a)}` : id;
      })}</div><table><thead><tr><th>步驟</th><th>失敗或刷新</th><th>處理</th><th>狀態</th></tr></thead><tbody>${f.failures.map((x) => `<tr><td>${x.step}</td><td>${esc(x.what)}</td><td>${p(x.handling)}</td><td>${mark(x.mark)}</td></tr>`).join('')}</tbody></table>`)
      .join('')}`),
  });

  pages.push({
    id: 'po-logic',
    nav: '邏輯',
    body: wrap('邏輯', `<p class="sub">先看中文步驟和例子就能理解。<br>pseudocode 給工程師實作用，寫法接近 JS 但不寫型別，Web 和 App 各自翻成自己的程式。</p>${po.logic
      .map((l) => `<article class="logic" id="po-${esc(l.id)}"><h3>${esc(l.name)} ${ownerTag(l.work)}</h3><p>${p(l.purpose)}</p>
<div class="io"><div><div class="lbl">輸入</div>${l.inputs.map((b) => `<div class="fref">${fieldRef(b)}</div>`).join('')}</div><div><div class="lbl">輸出</div>${p(l.output)}</div></div>
<div class="lbl">步驟</div><ol class="steps">${l.steps.map((x) => `<li>${p(x)}</li>`).join('')}</ol>
${l.examples.length ? `<table class="extable"><thead><tr><th>輸入情況</th><th>結果</th></tr></thead><tbody>${l.examples.map((x) => `<tr><td>${p(x.input)}</td><td>${p(x.output)}</td></tr>`).join('')}</tbody></table>` : ''}
<details${open}><summary>給工程師的 pseudocode</summary><pre>${esc(l.code)}</pre></details></article>`)
      .join('')}`),
  });

  const noteRows = [...po.screens.map((x) => ({ id: x.id, name: x.name })), { id: '', name: '整頁通用' }];
  pages.push({
    id: 'po-ports',
    nav: '各端注意事項',
    body: wrap('各端注意事項', `<p class="sub">依畫面分列、兩端對照；條目多的時候用按鈕只看某一類。</p>${opts.print ? '' : `<div class="filter"><button type="button" class="on" data-kind="all">全部 ${po.portNotes.length}</button>${NOTE_KINDS.map((k) => `<button type="button" data-kind="${k}">${NOTE_KIND_LABEL[k]} ${po.portNotes.filter((n) => n.kind === k).length}</button>`).join('')}</div>`}
<table class="notes"><thead><tr><th>畫面</th>${po.ports.map((x) => `<th>${PORT_LABEL[x]}</th>`).join('')}</tr></thead><tbody>${noteRows
      .map((row) => {
        const notesFor = (port: Port) => po.portNotes.filter((n) => n.port === port && (row.id ? n.screens?.includes(row.id) : !n.screens?.length));
        if (!po.ports.some((x) => notesFor(x).length)) return '';
        return `<tr><td><b>${esc(row.name)}</b></td>${po.ports.map((x) => `<td>${notesFor(x).map((n) => `<div class="note" data-kind="${n.kind}"><span class="tag ${n.kind}">${NOTE_KIND_LABEL[n.kind]}</span><div>${p(n.text)}</div></div>`).join('') || '<span class="sub">—</span>'}</td>`).join('')}</tr>`;
      })
      .join('')}</tbody></table>`),
  });

  if (po.copy.length) {
    pages.push({
      id: 'po-copy',
      nav: '文案與翻譯',
      body: wrap('文案與翻譯', `<p class="sub">一列一段文案。文案寫預設語系的實際模板；插值寫法各端可不同，名稱要一致。<br>「key 待交付」要列成待確認問題，交付後補上。</p>
<table class="copy"><thead><tr><th>用途</th><th>現況 → 調整後</th><th>什麼時候用</th>${po.ports.map((x) => `<th>${PORT_LABEL[x]}</th>`).join('')}</tr></thead><tbody>${po.copy
        .map((c) => `<tr id="po-${esc(c.id)}"><td><b>${esc(c.name)}</b><div>${scList([c.screen])}</div>${ownerTag(c.work)}${c.note ? `<div class="sub">${esc(c.note)}</div>` : ''}</td><td>${c.before !== undefined ? `<div class="old">${esc(c.before)}</div><div class="to">↓</div>` : '<div class="sub">（新增）</div>'}<div class="new">${esc(c.after)}</div></td><td>${c.when ? esc(refText(c.when)) : '—'}</td>${po.ports
          .map((x) => `<td><span class="chg ${c.change[x]}">${COPY_CHANGE_LABEL[c.change[x]!]}</span>${c.keys[x] ? `<div><code>${esc(c.keys[x]!)}</code></div>` : '<div class="pend">key 待交付</div>'}</td>`)
          .join('')}</tr>`)
        .join('')}</tbody></table>`),
    });
  }

  const missingKinds = SCENARIO_KINDS.filter((k) => !po.scenarios.some((x) => x.kind === k));
  const stagesOf = (id: string) => po.stages.filter((g) => g.scenarios.includes(id));
  pages.push({
    id: 'po-scenarios',
    nav: '共用測試情境',
    body: wrap('共用測試情境', `<p class="sub">兩端用同一份假資料自測，Demo 也照它走。<br>一列是一個測試案例：照「準備的資料」做出畫面，要看到「預期看到」。</p>
${missingKinds.length ? `<p class="gapline">還沒有的情境類別：${missingKinds.map((k) => `<span class="tag gap">${SCENARIO_KIND_LABEL[k]}</span>`).join('')}</p>` : ''}
<table class="cases"><thead><tr><th class="no">#</th><th>情境</th><th>準備的資料</th><th>預期看到</th><th>在哪些畫面驗</th><th>哪個階段跑</th></tr></thead><tbody>${po.scenarios
      .map((x, i) => `<tr><td class="no">${i + 1}</td><td><b>${esc(x.name)}</b><div><span class="tag k">${SCENARIO_KIND_LABEL[x.kind]}</span></div></td><td>${p(x.data)}</td><td>${p(x.expect)}</td><td>${scList(x.screens)}</td><td>${stagesOf(x.id).map((g) => `<span class="ev ${g.evidence}">${esc(g.name)}</span>`).join(' ') || '<span class="sub">還沒排</span>'}</td></tr>`)
      .join('')}</tbody></table>`),
  });

  pages.push({
    id: 'po-stages',
    nav: '階段與驗收證據',
    body: wrap('階段與驗收證據', `<p class="sub">由左到右是驗收的順序。<br>每一階段只證明它那一種證據；「不涵蓋」的部分要等後面的階段。</p>
<div class="stepper">${po.stages
      .map((g, i) => `${i ? '<div class="step-arrow">→</div>' : ''}<div class="stage-card"><div class="sn">第 ${i + 1} 階段</div><div class="st">${esc(g.name)}</div><span class="ev ${g.evidence}">證據：${EVIDENCE_LABEL[g.evidence]}</span><div class="lbl">工作</div><div>${g.works.map((w) => `<span class="chip">${esc(workName(w))}</span>`).join('')}</div><div class="lbl">要跑的情境（${g.scenarios.length}）</div><div>${g.scenarios.map((x) => `<span class="chip">${esc(scenarioName(x))}</span>`).join('')}</div><div class="lbl">不涵蓋</div><div class="nc">${p(g.notCovered)}</div></div>`)
      .join('')}</div>`),
  });

  if (po.demo) {
    const d = po.demo;
    pages.push({
      id: 'po-demo',
      nav: 'Demo 議程',
      body: wrap('Demo 議程', `<p class="sub">Jira 的 Demo 子任務由這頁產生。<br>會後紀錄由人寫在 Jira 自動區塊的下方，同步不會覆蓋。</p>
<table class="narrow"><tbody><tr><th>時間</th><td>${esc(d.when)}</td></tr><tr><th>主持</th><td>${esc(d.host)}</td></tr><tr><th>展示</th><td>${esc(d.presenters)}</td></tr></tbody></table>
<h3>展示順序</h3><ol class="steps">${d.order.map((o) => `<li><b>${esc(o.title)}</b>：${p(o.text)}${o.scenarios?.length ? `<div>${o.scenarios.map((x) => `<span class="chip">${esc(scenarioName(x))}</span>`).join('')}</div>` : ''}</li>`).join('')}</ol>
<h3>會前準備</h3><table class="narrow"><tbody>${d.prep.map((x) => `<tr><th>${esc(x.title)}</th><td>${p(x.text)}</td></tr>`).join('')}</tbody></table>
<h3>資料標示</h3><p class="sub">由階段產生：每一段註明用真資料還是假資料。</p><ul>${po.stages.map((g) => `<li><span class="ev ${g.evidence}">${EVIDENCE_LABEL[g.evidence]}</span> ${esc(g.name)}：${g.scenarios.map((x) => esc(scenarioName(x))).join('、')}</li>`).join('')}</ul>`),
    });
  }

  if (po.backend) {
    pages.push({
      id: 'po-backend',
      nav: '後端對照',
      body: wrap('後端對照', `<p class="sub">每列是 wire up 要做的事；對不上的地方列在下面，要變成待確認問題。</p><table><thead><tr><th>模型欄位</th><th>API</th><th>後端欄位</th></tr></thead><tbody>${po.backend.mappings.map((m) => `<tr><td>${fieldRef(m.field)}</td><td>${chip(m.api)}</td><td><code>${esc(m.path)}</code>${m.note ? `<div class="sub">${p(m.note)}</div>` : ''}</td></tr>`).join('')}</tbody></table>${po.backend.gaps.length ? `<h3>對不上的地方</h3><ul class="gaps">${po.backend.gaps.map((g) => `<li><span class="tag">${GAP_KIND_LABEL[g.kind]}</span><div>${p(g.text)}${g.question ? `<div class="sub">要問：${p(g.question)}</div>` : ''}</div></li>`).join('')}</ul>` : ''}`),
    });
  }

  const byWork = (w?: string) => [
    ...po.rules.filter((x) => x.work === w).map((x) => `規則：${x.title}`),
    ...po.flows.filter((x) => x.work === w).map((x) => `流程：${x.name}（時序圖）`),
    ...po.logic.filter((x) => x.work === w).map((x) => `邏輯：${x.name}`),
    ...(w ? po.copy.filter((x) => x.work === w).map((x) => `文案：${x.name}`) : []),
  ];
  const subtasks: [string, string[]][] = [
    ['開發計劃', ['範圍、決策頁、工作總覽', '核心前提與端口', '各端注意事項']],
    ['內部驗收重點', ['共用測試情境', '階段與驗收證據']],
    ['model／interface', ['資料模型（ER 圖、關係一覽、欄位表、列舉）', '畫面需要的資料、API', ...(po.backend ? ['後端對照'] : []), ...byWork(undefined)]],
    ...plan.works.map((w): [string, string[]] => [`${w.id} ${w.name}`, ['卡片內容', ...byWork(w.id)]]),
    ...(po.demo ? [['Demo 議程與會議紀錄', ['展示順序、會前準備、資料標示', '會後紀錄由人寫在自動區塊外']] as [string, string[]]] : []),
    ['確認管理', ['待確認題目與狀態']],
  ];
  pages.push({
    id: 'po-jira',
    nav: 'Jira 子任務',
    body: wrap('Jira 子任務', `<p class="sub">每列是一張 Jira 子任務，內容由腳本從計劃書產生，寫在自動區塊裡。<br>圖片上傳成附件；某張太長時再拆，不放留言。</p><table><thead><tr><th>子任務</th><th>放什麼</th></tr></thead><tbody>${subtasks.map(([t, items]) => `<tr><td><b>${esc(t)}</b></td><td>${items.map(esc).join('<br>')}</td></tr>`).join('')}</tbody></table>`),
  });
  return pages;
}

/** 工作卡頁要加的 PO 資訊：做在哪一端、歸這張卡的規格 */
export function poWorkHtml(plan: Plan, w: Work): string {
  if (!plan.po) return '';
  const po = plan.po;
  const links = [
    ...po.rules.filter((x) => x.work === w.id).map((x) => `<a href="#po-rules">規則：${esc(x.title)}</a>`),
    ...po.flows.filter((x) => x.work === w.id).map((x) => `<a href="#po-flows">流程：${esc(x.name)}</a>`),
    ...po.logic.filter((x) => x.work === w.id).map((x) => `<a href="#po-logic">邏輯：${esc(x.name)}</a>`),
    ...po.copy.filter((x) => x.work === w.id).map((x) => `<a href="#po-copy">文案：${esc(x.name)}</a>`),
  ];
  return `<div class="po po-work"><p><b>做在：</b>${(w.ports ?? []).map((p) => `<span class="port ${p}">${PORT_LABEL[p]}</span>`).join('')}</p>${links.length ? `<p><b>這張卡的規格：</b>${links.join('、')}</p>` : ''}</div>`;
}

/** API 快照彈窗：HTML 與腳本。print 模式不需要。 */
export function apiDialog(plan: Plan, snapshots: ApiSnapshots): string {
  const data = JSON.stringify(
    Object.fromEntries(
      plan.apis.map((a) => {
        const snap = snapshots[a.id];
        const fresh = snap && snap.spec === a.spec;
        return [a.id, { id: a.id, name: a.name, path: apiPath(a), spec: a.spec ?? null, snap: fresh ? { html: cleanSnapshot(snap.html), capturedAt: snap.capturedAt, sourceVersion: snap.sourceVersion } : null, stale: !!snap && !fresh }];
      }),
    ),
  ).replace(/</g, '\\u003c');
  return `<dialog id="po-api-dlg" aria-labelledby="po-api-title"><header><div><b id="po-api-title"></b><div class="sub"><code id="po-api-path"></code></div></div><div class="acts"><a id="po-api-open" target="_blank" rel="noopener noreferrer">開啟原文件 ↗</a><button type="button" id="po-api-close" aria-label="關閉">✕</button></div></header><div class="hint" id="po-api-meta"></div><div id="po-api-body" class="snap"></div><div id="po-api-none" class="none"></div></dialog>
<script>(${apiDialogScript.toString()})(${data});</script>`;
}

/** 在瀏覽器執行：點 [data-api] 開彈窗；各端注意事項的分類篩選 */
function apiDialogScript(APIS: Record<string, { id: string; name: string; path: string; spec: string | null; snap: { html: string; capturedAt: string; sourceVersion: string } | null; stale: boolean }>): void {
  const dlg = document.getElementById('po-api-dlg') as HTMLDialogElement | null;
  if (!dlg) return;
  const body = document.getElementById('po-api-body') as HTMLElement;
  const meta = document.getElementById('po-api-meta') as HTMLElement;
  const none = document.getElementById('po-api-none') as HTMLElement;
  const link = document.getElementById('po-api-open') as HTMLAnchorElement;
  document.addEventListener('click', (ev) => {
    const target = ev.target as Element | null;
    const t = target?.closest?.('[data-api]');
    if (t) {
      const a = APIS[t.getAttribute('data-api') ?? ''];
      if (!a) return;
      (document.getElementById('po-api-title') as HTMLElement).textContent = `${a.id} ${a.name}`;
      (document.getElementById('po-api-path') as HTMLElement).textContent = a.path;
      link.hidden = !a.spec;
      if (a.spec) link.href = a.spec;
      if (a.snap) {
        body.innerHTML = a.snap.html;
        body.hidden = false;
        none.hidden = true;
        meta.hidden = false;
        meta.textContent = `快照：擷取於 ${a.snap.capturedAt}｜原文件第 ${a.snap.sourceVersion} 版。後端改了文件要重新擷取，最新內容以原文件為準。`;
      } else {
        body.hidden = true;
        body.innerHTML = '';
        meta.hidden = true;
        none.hidden = false;
        none.textContent = !a.spec ? '這支 API 還沒有後端文件連結。' : a.stale ? '後端文件連結換了，舊快照已不適用，要重新擷取；可以先用右上角開啟原文件。' : '還沒擷取快照；可以先用右上角開啟原文件。';
      }
      dlg.showModal();
      return;
    }
    const f = target?.closest?.('.po .filter button');
    if (f) {
      const box = f.parentElement as HTMLElement;
      box.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === f));
      const k = f.getAttribute('data-kind');
      box.parentElement?.querySelectorAll<HTMLElement>('.note').forEach((n) => {
        n.hidden = k !== 'all' && n.getAttribute('data-kind') !== k;
      });
    }
  });
  (document.getElementById('po-api-close') as HTMLElement).addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (ev) => {
    if (ev.target === dlg) dlg.close();
  });
}

/** ER 圖與時序圖的樣式：HTML 和單獨輸出的 SVG 共用 */
const DIAGRAM_CSS = `svg .rel{fill:none;stroke:#6b7480;stroke-width:1.5}svg .mk{fill:none;stroke:#1f2328;stroke-width:1.6}
svg.po-er .box{fill:#fff;stroke:#b8c0c9}svg.po-er .head{fill:#e7f3ec}
svg.po-er .nm{font-weight:700;font-size:14.5px;fill:#1f2328}svg.po-er .cd{font:12.5px ui-monospace,Menlo,monospace;fill:#5b636e}
svg.po-er .f{font:12.5px ui-monospace,Menlo,monospace;fill:#1f2328}svg.po-er .t{font:12px ui-monospace,Menlo,monospace;fill:#7d8590}
svg.po-er .sep{stroke:#eef0f2}svg.po-er .req{fill:#1f2328}svg.po-er .opt{fill:#fff;stroke:#8b949e;stroke-width:1.5}
svg.po-er .band{fill:#f6efcf}svg.po-er .bandt{font-size:12px;fill:#7a5c00}
svg.po-er .src{font-size:12.5px;fill:#1c4fb0;cursor:pointer;text-decoration:underline}
svg.po-er .pill{fill:#fff;stroke:#d0d7de}svg.po-er .rl{font-size:12px;fill:#5b636e}
svg.po-seq .actor{fill:#e7f3ec;stroke:#b8c0c9}svg.po-seq .an{font-size:13.5px;font-weight:700}svg.po-seq .life{stroke:#c4cbd3;stroke-dasharray:4 4}
svg.po-seq .msg{stroke:#5b636e;stroke-width:1.4}svg.po-seq .msg.back{stroke-dasharray:5 3}svg.po-seq .mt{font-size:13px;fill:#1f2328}
svg .apichip{cursor:pointer}svg .apichip rect{fill:#e8eefc;stroke:#9db4e8}svg .apichip text{font:12px ui-monospace,Menlo,monospace;fill:#1c4fb0}`;

export const PO_CSS = `
.po{--blue:#1c4fb0;--err:#cf222e}
.po .sub{color:var(--muted);font-size:13px}.po .warn{color:var(--warn)}
.po .lbl{font-size:12px;color:var(--muted);font-weight:600;margin:10px 0 4px}
.po .zh{color:var(--muted);font-size:13px;margin-left:6px}
.po code.big{font-size:14px;font-weight:600}
.po .chip{display:inline-block;font-size:12.5px;background:var(--soft);border:1px solid var(--line);border-radius:999px;padding:0 9px;margin:2px 4px 2px 0;white-space:nowrap}
.po .pmark{font-size:12px;border-radius:4px;padding:1px 6px;margin-right:6px;background:#eef1f4}.po .pmark.done{background:#dcf2e6;color:#135c40}.po .pmark.open{background:#fde2e1;color:#9a1c16}.po .pmark.suggest{background:#e8eefc;color:var(--blue)}
.po .tag{display:inline-block;font-size:12px;border-radius:4px;padding:0 6px;margin-right:6px;background:#e8eefc;color:var(--blue);white-space:nowrap}
.po .tag.special{background:#fde9d7;color:#8a4300}.po .tag.diff{background:#f1e6fb;color:#5b2a86}.po .tag.reuse{background:#dcf2e6;color:#135c40}.po .tag.risk{background:#fde2e1;color:#9a1c16}.po .tag.k{background:#eef1f4;color:var(--muted)}.po .tag.gap{background:#fff4f3;color:var(--err);border:1px solid #f0b4b0}
.po .owner{font-size:12px;border-radius:999px;padding:2px 10px;font-weight:600}.po .owner.fe{background:#dcf2e6;color:#135c40}.po .owner.be{background:#e8eefc;color:var(--blue)}.po .owner.both{background:#f1e6fb;color:#5b2a86}
.po .own{display:inline-block;font-size:12px;font-weight:400;color:#5b4a9e;background:#f3f0ff;border-radius:10px;padding:1px 8px;margin-left:6px}
.po .work{font-size:13px;font-weight:600}.po .work.build{color:var(--accent)}.po .work.verify{color:var(--blue)}.po .work.none{color:var(--muted)}
.po .port{display:inline-block;font-size:12px;border-radius:4px;padding:0 6px;margin:1px 4px 1px 0}.po .port.web{background:#dcf2e6;color:#135c40}.po .port.app{background:#e8eefc;color:var(--blue)}
.po .cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}.po .pcard{border:1px solid var(--line);border-radius:8px;padding:12px 14px}.po .pcard .ch{margin-bottom:6px}
.po table.narrow{width:auto;min-width:min(560px,100%)}
.po tr.v td{background:#fdfbf1}.po tr.vh td{background:#f6efcf;font-size:13px;color:#7a5c00}
.po .scroll{overflow:auto;border:1px solid var(--line);border-radius:8px;padding:10px;background:#fcfdfd}
.po .howto{background:#f4f8ff;border:1px solid #cbd9f5;border-radius:8px;padding:6px 16px 8px;margin-bottom:14px}.po .howto summary{font-weight:600}.po .howto li{margin:6px 0}
.po .dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin:0 4px 0 2px;vertical-align:1px}.po .dot.req{background:#1f2328}.po .dot.opt{border:1.5px solid #8b949e}
.po .models{margin-top:4px}.po .models .zh{margin-right:10px}
.po .rules{display:grid;gap:16px}.po .rule{border:1px solid var(--line);border-radius:10px;padding:14px 18px}
.po .rule header{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:16px;margin-bottom:8px}
.po .stmt{background:var(--soft);border-left:3px solid var(--accent);padding:8px 12px;border-radius:0 6px 6px 0}
.po table.decision,.po table.extable{width:auto;min-width:min(480px,100%);margin-top:8px}.po table.decision th{background:#e7f3ec}
.po .basis{margin-top:10px}.po .basis .lbl{display:inline;margin-right:8px}.po .fref{display:inline-block;margin:2px 14px 2px 0}
.po .logic{border:1px solid var(--line);border-radius:10px;padding:4px 18px 12px;margin-bottom:16px}
.po .io{display:grid;grid-template-columns:1fr 1fr;gap:16px;background:var(--soft);border-radius:8px;padding:4px 12px 10px}.po .io .fref{display:block}
.po ol.steps{padding-left:22px;margin-top:0}.po ol.steps li{margin:4px 0}
.po pre{background:#0f1720;color:#e6edf3;border-radius:8px;padding:14px 16px;font-size:13px;line-height:1.6;overflow:auto}
.po .filter{margin:6px 0 10px}.po .filter button{font:inherit;font-size:13px;border:1px solid var(--line);background:#fff;border-radius:999px;padding:2px 12px;margin-right:6px;cursor:pointer}.po .filter button.on{background:var(--ink);color:#fff;border-color:var(--ink)}
.po table.notes td{width:45%}.po table.notes td:first-child{width:10%;white-space:nowrap}.po .note{display:flex;gap:4px;margin:0 0 10px}.po .note .tag{margin-top:3px;flex:none}.po .note[hidden]{display:none}
.po table.copy .old{color:var(--muted);text-decoration:line-through}.po table.copy .to{color:var(--muted);font-size:12px}.po table.copy .new{font-weight:600}.po .chg{font-size:12px;border-radius:4px;padding:1px 6px;background:#eef1f4}.po .chg.change{background:#fff4dc;color:#8a5a00}.po .chg.new{background:#e6f4ea;color:#1e6b3a}.po .pend{color:var(--err);font-size:13px}
.po table.cases .no{width:28px;color:var(--muted);text-align:center}.po table.cases .ev{display:inline-block;margin:0 4px 4px 0}
.po .gapline{font-size:14px}
.po .stepper{display:flex;align-items:stretch;gap:8px;overflow:auto}.po .step-arrow{align-self:center;font-size:26px;color:var(--muted)}
.po .stage-card{flex:1;min-width:260px;border:1px solid var(--line);border-radius:10px;padding:12px 16px}.po .stage-card .sn{font-size:12px;color:var(--muted)}.po .stage-card .st{font-size:17px;font-weight:700;margin-bottom:6px}
.po .ev{font-size:12px;border-radius:999px;padding:2px 10px;font-weight:600;background:#eef1f4}.po .ev.mock{background:#fff1d6;color:#8a5a00}.po .ev.real{background:#dcf2e6;color:#135c40}.po .ev.ui{background:#e8eefc;color:var(--blue)}
.po .nc{color:var(--warn)}
.po .gaps li{display:flex;gap:4px;margin:8px 0}
.po-work{border:1px dashed var(--line);border-radius:8px;padding:2px 14px;margin:8px 0 12px}
button.api-chip{font-family:inherit;font-size:12.5px;line-height:1.4;color:#1c4fb0;background:#eef3fd;border:1px solid #c5d4f3;border-radius:999px;padding:1px 10px;margin:2px 4px 2px 0;cursor:pointer;white-space:nowrap}button.api-chip:hover{background:#dde8fb}button.api-chip .ext{margin-left:3px;font-size:11px}
${DIAGRAM_CSS}
dialog#po-api-dlg{width:min(1100px,92vw);height:min(760px,88vh);padding:0;border:1px solid var(--line);border-radius:12px;box-shadow:0 20px 60px rgba(0,0,0,.25);flex-direction:column}
dialog#po-api-dlg[open]{display:flex}dialog#po-api-dlg::backdrop{background:rgba(15,23,32,.45)}
dialog#po-api-dlg header{display:flex;justify-content:space-between;align-items:center;padding:12px 18px;border-bottom:1px solid var(--line)}
dialog#po-api-dlg .acts{display:flex;gap:14px;align-items:center}dialog#po-api-dlg .acts a{color:#1c4fb0;font-size:14px}dialog#po-api-dlg .acts a[hidden]{display:none}
dialog#po-api-dlg .acts button{font-size:18px;border:0;background:none;cursor:pointer;color:var(--muted)}
dialog#po-api-dlg .hint{font-size:12px;color:var(--muted);padding:4px 18px;background:var(--soft)}
dialog#po-api-dlg .snap{flex:1;overflow:auto;padding:8px 24px 24px}dialog#po-api-dlg [hidden]{display:none}
dialog#po-api-dlg .snap .img{color:var(--muted);font-size:13px}dialog#po-api-dlg .none{padding:40px;text-align:center;color:var(--muted)}
@media (max-width:720px){.po .io{grid-template-columns:1fr}.po table.notes td,.po table.notes td:first-child{width:auto}}
`;
