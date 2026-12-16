import { workTable } from './plan-ui.ts';
import { reportHeading, reportReference, reportTable, reportStatus, reportFold } from './plan-report-ui.ts';
import type { ImageEntry } from './plan-images.ts';
import type { ModelMedia } from './plan-po-review-render.ts';
import { demoSessionsHtml, demoSessionsMarkdown } from './plan-development-render.ts';
import { reviewVersion, scenarioWorks, usesWork, workCardPresentation } from './plan-po-review.ts';
import { copyAuditHtml, copyAuditMarkdown, flowBranchesMarkdown, gapHtml, gapMarkdown, logicTypeHtml, logicTypeMarkdown, mdTsIllustration, modelMarkdown, screenViewsHtml, screenViewsMarkdown, reviewUseHtml, reviewUseMarkdown, scenarioHtml, scenarioMarkdown, stageScenarioAnchors, tsIllustration } from './plan-po-review-render.ts';
import { copyRows, workCopies } from './plan-copy-render.ts';
import { fieldSources, modelPageHtml, modelPageMarkdown, tsInterface, workModels } from './plan-po-model.ts';
import { READER_LABELS as R, highlightPseudo, dialog, dialogTool, filterButton, helpButton, secondaryAction, copyReferenceTitle, foldGroup, tokenCss, link } from './plan-ui.ts';
/**
 * PO 篇幅的輸出：分頁 HTML 的「共用規格」分組、Markdown，以及 API 快照彈窗。
 * ER 圖與時序圖只畫在 HTML；Markdown 改用表格。同一份輸入永遠產出同樣的文字。
 */
import type { Api, Plan, PlanIssue, Work } from './plan-schema.ts';
import { apiPath } from './plan-schema.ts';
import type { ApiSnapshots, PoComposition, PoCopy, PoEntity, PoField, PoFlow, PoLogic, PoMark, PoPortNote, PoRule, PoSection, Port } from './plan-po.ts';
import {
  ACTOR_LABEL, stageCoverage,
  partitionCopy,
  EVIDENCE_LABEL,
  FETCH_LABEL,
  COMPOSITION_LABEL,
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

function mdRule(plan: Plan, r: PoRule, h = '####', prefix='po-'): string[] {
  const out = [...(reviewVersion(plan) ? [`<a id="${prefix}${r.id}"></a>`, ''] : []), `${h} ${reviewVersion(plan) ? r.id + ' ' : ''}${r.title}（${OWNER_LABEL[r.owner]}）`, '', ...reviewUseMarkdown(r.use), r.statement, '', ...mdTsIllustration(r.illustrationTs)];
  if (r.decision) out.push(...mdTable(r.decision.columns, r.decision.rows));
  out.push('**例子**', '', ...mdTable(['情況', '畫面應該'], r.examples.map((x) => [x.given, x.expect])));
  if (r.basis.length) out.push(`依據欄位：${r.basis.map((b) => mdField(plan, b)).join('、')}`, '');
  return out;
}

function mdFlow(plan: Plan, f: PoFlow, h = '####', prefix='po-'): string[] {
  const apiName = (id: string) => plan.apis.find((a) => a.id === id)?.name ?? id;
  return [
    ...(reviewVersion(plan) ? [`<a id="${prefix}${f.id}"></a>`, ''] : []), `${h} ${reviewVersion(plan) ? f.id + ' ' : ''}${f.name}`,
    '', ...reviewUseMarkdown(f.use), ...(f.branchAfter !== undefined ? ['- 分支點：共同步驟第 ' + f.branchAfter + ' 步之後', ''] : []), ...flowBranchesMarkdown(f.branches),
    ...mdDiagram(`flow-${f.id}`, `${f.name}時序圖`),
    ...mdTable(['步驟', '從', '到', '內容', 'API'], f.steps.map((s, i) => [String(i + 1), ACTOR_LABEL[s.from], ACTOR_LABEL[s.to], s.text, (s.apis ?? []).map((a) => `${a} ${apiName(a)}`).join('、') || '—'])),
    '**失敗或刷新**',
    '',
    ...mdTable(['步驟', '情況', '處理', '狀態'], f.failures.map((x) => [String(x.step), x.what, x.handling, MARK_LABEL[x.mark ?? 'suggest']])),
  ];
}

function mdLogic(plan: Plan, l: PoLogic, h = '####', prefix='po-'): string[] {
  return [
    ...(reviewVersion(plan) ? [`<a id="${prefix}${l.id}"></a>`, ''] : []), `${h} ${reviewVersion(plan) ? l.id + ' ' : ''}${l.name}`,
    '', ...reviewUseMarkdown(l.use), ...logicTypeMarkdown(l.typeContract, l.illustrationTs),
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

function hasFieldSources(plan: Plan): boolean {
  const po = plan.po!;
  return Boolean(reviewVersion(plan) || po.backend || po.entities.some(e => allFields(e).some(f => f.sources?.length)) ||
    plan.works.some(w => w.resourceReview?.localInputs || w.resourceReview?.fieldQuestions));
}

function mdModel(plan: Plan, planHref: string): string[] {
  const { po, byId, screenName, typeText } = lookup(plan);
  const out = ['### 資料模型', '', ...(diagramSrc.er ? mdDiagram('er', '資料模型關聯圖') : ['ER 圖只在 HTML 版；這裡用關係表和欄位表。', ''])];
  const rel = po.entities.flatMap((e) => (e.relations ?? []).map((r) => {
    const [a, b] = r.cardinality.split(':');
    const word = (c: string) => (c === 'n' ? '多個' : '一個');
    return [`${word(a)} \`${e.code}\`（${e.name}）`, `${word(b)} \`${byId.get(r.to)?.code ?? r.to}\`（${byId.get(r.to)?.name ?? ''}）`, r.label];
  }));
  if (rel.length) out.push('**關係一覽**', '', ...mdTable(['從', '對應', '說明'], rel));
  const showSources = hasFieldSources(plan);
  const sourcesOf = (field: PoField, ref: string) => fieldSources(plan, field, ref).map(row => {
    const scope = row.works.map(id => `[${id} ${workNameForMap(plan,id)}](${planHref}#${id})`).join('、');
    const questions = (row.questions ?? []).map(id => `[${id}](${planHref}#${id})`).join('、');
    const api = (id: string) => `[API ${id}](${planHref}#api-${id.slice(1)})`;
    const evidence = row.kind === 'mapped' ? `已確認來源 · ${api(row.api)} \`${row.path}\`` :
      row.kind === 'candidate' ? `候選來源 · ${api(row.api)} · 待確認` :
      row.kind === 'local' ? `[${row.evidence.label}](${row.evidence.href.startsWith('#') ? planHref + row.evidence.href : row.evidence.href})` :
      '待確認';
    return [scope, evidence, questions].filter(Boolean).join(' · ');
  }).join('<br>');
  const fieldRow = (e: PoEntity, f: PoField, prefix = '') => [
    `${prefix}\`${f.code}\`（${f.name}）${f.note ? `<br>${f.note}` : ''}`,
    `\`${typeText(f.type)}\``,
    f.required ? '必填' : '選填',
    f.missing ?? '—',
    f.screens.map(screenName).join('、'),
    ...(showSources ? [sourcesOf(f, `${e.id}.${f.code}`)] : []),
  ];
  for (const e of po.entities.filter((x) => x.kind === 'entity')) {
    const rows = [...(e.fields ?? []).map((f) => fieldRow(e, f)), ...(e.variants ?? []).flatMap((v) => v.fields.map((f) => fieldRow(e, f, `（只有 ${v.when} 時）`)))];
    out.push(`#### \`${e.code}\` ${e.name}`, '', e.description, '', ...mdTable(['欄位', '型別', '必填', '缺值處理', '用在', ...(showSources ? ['欄位來源'] : [])], rows));
  }
  const enums = po.entities.filter((x) => x.kind === 'enum');
  if (enums.length) out.push('#### 列舉', '', ...mdTable(['列舉', '可以是'], enums.map((e) => [`\`${e.code}\`（${e.name}）`, (e.values ?? []).map((v) => `\`${v.code}\` ${v.name}${v.note ? `（${v.note}）` : ''}`).join('<br>')])));
  return out;
}

export function poModelMarkdown(plan: Plan, prefix: string, manifest: readonly ImageEntry[] = [], planHref = 'plan.html'): string[] {
  if (reviewVersion(plan)) return [...modelPageMarkdown(plan, prefix, manifest, planHref), ...(plan.po!.viewContracts?.length ? ['#### 元件對照', '', ...screenViewsMarkdown(plan, prefix)] : [])];
  return [...modelMarkdown(plan, prefix, manifest), ...mdModel(plan, planHref)];
}

/** 開發計畫導讀只放資料模型的摘要與連結，不再嵌入整頁 */
export function modelSummary(plan: Plan) {
  const po = plan.po!;
  const screens = po.screens.filter(s => po.dataNeeds.some(d => d.screens.includes(s.id))).length;
  const pending = po.entities.filter(e => e.kind === 'entity').flatMap(e => allFields(e).filter(f => fieldSources(plan, f, e.id + '.' + f.code).every(x => x.kind === 'pending'))).length;
  return { screens, data: po.dataNeeds.length, types: po.entities.length, pending };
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

/** 新版審閱把欄位對照併入資料模型頁的「欄位來源」；只有還有對不上的缺口時才另出後端對照頁。 */
export function backendPage(plan: Plan): boolean {
  const b = plan.po?.backend;
  return !!b && (!reviewVersion(plan) || !!b.gapDetails?.length || b.gaps.length > 0);
}

function mdBackend(plan: Plan): string[] {
  const po = plan.po as PoSection;
  if (!po.backend || !backendPage(plan)) return [];
  return [
    '### 後端對照',
    '',
    ...gapMarkdown(plan),
    ...mdTable(['模型欄位', 'API', '後端欄位'], po.backend.mappings.map((m) => [mdField(plan, m.field) + (m.work ? '（'+workNameForMap(plan,m.work)+'）' : ''), m.api, `\`${m.path}\``])),
    ...(po.backend.gaps.length ? ['**對不上的地方**', '', ...po.backend.gaps.map((g) => `- ${GAP_KIND_LABEL[g.kind]}：${g.text}${g.question ? `（要問：${g.question}）` : ''}`), ''] : []),
  ];
}

function mdScenarios(plan: Plan): string[] {
  const { po, screenName } = lookup(plan);
  const stageTargets = po.development ? [...stageScenarioAnchors(plan)] : [];
  const stagesOf = (id: string) => po.stages.filter((g) => g.scenarios.includes(id)).map((g) => g.name).join('、') || '還沒排';
  const missing = SCENARIO_KINDS.filter((k) => !po.scenarios.some((x) => x.kind === k));
  return [
    '### 共用測試情境',
    '',
    '兩端用同一份假資料自測，Demo 也照它走。',
    '',
    ...(missing.length ? [`還沒有的情境類別：${missing.map((k) => SCENARIO_KIND_LABEL[k]).join('、')}`, ''] : []),
    ...mdTable(['#', '情境', '準備的資料', '預期看到', '在哪些畫面驗', '哪個階段跑'], po.scenarios.map((x, i) => [String(i + 1),
      stageTargets.filter(([, scenario]) => scenario === x.id).map(([id]) => `<a id="${esc(id)}"></a>`).join('') +
      `${x.name}（${SCENARIO_KIND_LABEL[x.kind]}）`, x.data, x.expect, x.screens.map(screenName).join('、'), stagesOf(x.id)])),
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

function mdCopy(plan: Plan, work?: string, level = 3, resourceWarnings: PlanIssue[] = []): string[] {
  const { po, refText } = lookup(plan);
  const owner = plan.works.find(w => w.id === work);
  const items = owner ? workCopies(plan, owner) : po.copy;
  if (!items.length) return [];
  const warning = (id: string) => resourceWarnings
    .filter(i => i.code === 'copy-owner-unverified' && i.subject?.endsWith(':' + id))
    .map(i => '<small>' + esc(i.message) + '</small>').join('');
  return ['#'.repeat(level) + ' ' + R.workCopy, '', copyRows(plan, items, 'main', { work: owner, refText, warning }), ''];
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
  const applies = (x: typeof po.rules[number] | typeof po.flows[number] | typeof po.logic[number]) =>
    work ? usesWork(x, work) : reviewVersion(plan) || x.work === undefined;
  const rules = po.rules.filter(applies);
  const flows = po.flows.filter(applies);
  const logic = po.logic.filter(applies);
  const title = work ? '' : '多張卡共用的';
  return [
    ...(rules.length ? [`${g} ${title}規則與負責端`, '', ...rules.flatMap((r) => mdRule(plan, r, h, work ? work + '-' : 'po-'))] : []),
    ...(flows.length ? [`${g} ${title}關鍵流程`, '', ...flows.flatMap((f) => mdFlow(plan, f, h, work ? work + '-' : 'po-'))] : []),
    ...(logic.length ? [`${g} ${title}邏輯`, '', ...logic.flatMap((l) => mdLogic(plan, l, h, work ? work + '-' : 'po-'))] : []),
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
export function poMarkdown(plan: Plan, heading: string, diagrams: DiagramSrc = {}, resourceWarnings?: PlanIssue[], copyCsv?: string, manifest?: readonly ImageEntry[], planHref = 'plan.html'): string[] {
  if (!plan.po) return [];
  diagramSrc = diagrams;
  return [
    `## ${heading}`,
    '',
    ...(reviewVersion(plan) ? ['<a id="po-model"></a>', '', '### 資料模型與介面', '', ...poModelMarkdown(plan, 'po-', manifest, planHref)] : [...mdPremise(plan), ...mdModel(plan, planHref), ...mdData(plan)]),
    ...mdOwned(plan, undefined),
    ...(!reviewVersion(plan) ? plan.works : []).flatMap((w) => {
      const owned = mdOwned(plan, w.id, 4);
      return owned.length ? [`### ${w.name}的規格`, '', ...owned] : [];
    }),
    ...(crossPortNotes(plan).length ? mdPortNotes(plan) : []),
    ...(reviewVersion(plan) ? copyAuditMarkdown(plan, copyCsv) : mdCopy(plan, undefined, 3, resourceWarnings)),
    ...(reviewVersion(plan) ? ['<a id="po-scenarios"></a>', '', '### 測試情境', '', ...scenarioMarkdown(plan, 'all', 'po-'), ...(!plan.po.development ? ['<a id="review-acceptance"></a>', '', '### 內部驗收重點', '', ...scenarioMarkdown(plan,'internal','review-')] : [])] : [...mdScenarios(plan), ...mdStages(plan)]),
    ...(reviewVersion(plan) && plan.po.development ? [] : mdDemo(plan)),
    ...mdBackend(plan),
    ...(reviewVersion(plan) ? mdJiraSubtasks(plan) : []),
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
  const { screenName } = lookup(plan);
  const x = workPoScope(plan, w);
  const apiName = (id: string) => plan.apis.find((a) => a.id === id)?.name ?? id;
  const out = [
    `**做在：**${(w.ports ?? []).map((p) => PORT_LABEL[p]).join('、') || '—'}`,
    '',
    ...(x.screens.length ? [`**畫面：**${x.screens.map((sc) => sc.name).join('、')}`, ''] : []),
  ];
  const data = x.data.length || x.apis.length
    ? [
        '#### 資料與 API',
        '',
        ...(!w.resourceReview && x.apis.length ? [`會用到的 API：${x.apis.map((id) => `${id} ${apiName(id)}`).join('、')}`, ''] : []),
        ...(x.data.length ? mdTable(['資料', '更新與失效', '取不到時'], x.data.map((d) => [`${d.name}：${d.meaning}`, d.refresh, d.onError])) : []),
      ]
    : [];
  const notes = x.notes.length
    ? ['#### 各端注意事項', '', ...mdTable(['端', '分類', '畫面', '內容'], x.notes.map((n) => [PORT_LABEL[n.port], NOTE_KIND_LABEL[n.kind], n.screens?.length ? n.screens.map(screenName).join('、') : '整頁通用', n.text]))]
    : [];
  const workCases = reviewVersion(plan) ? plan.po!.scenarios.filter(c => scenarioWorks(plan,c.id).includes(w.id)) : x.scenarios;
  const cases = workCases.length ? ['#### 測試情境', '', ...mdTable(['情境', '類別', '準備的資料', '預期看到'], workCases.map((c) => [reviewVersion(plan) ? `[${c.id} ${c.name}](#po-${c.id})` : c.name, SCENARIO_KIND_LABEL[c.kind], c.data, c.expect]))] : [];
  return [...out, ...mdOwned(plan, w.id, 4), ...(w.resourceReview ? [] : mdCopy(plan, w.id, 4)), ...data, ...notes, ...cases];
}

/** PO 篇幅切出來的共用子任務（acceptance、model、demo） */
export function poPartMarkdown(plan: Plan, part: Exclude<SharedPart, 'plan' | 'questions'>, diagrams: DiagramSrc = {}, manifest?: readonly ImageEntry[], planHref = 'plan.html'): string[] {
  if (!plan.po) throw new Error(`Shared part "${part}" needs plan.po`);
  diagramSrc = diagrams;
  if (part === 'acceptance') return ['## 內部驗收重點', '', ...(reviewVersion(plan) ? scenarioMarkdown(plan, 'internal', 'review-') : [...mdScenarios(plan), ...mdStages(plan)])];
  if (part === 'model') return ['## model／interface', '', ...(reviewVersion(plan) ? poModelMarkdown(plan, 'po-', manifest, planHref) : [...mdModel(plan, planHref), ...mdData(plan)]), ...mdApis(plan), ...mdBackend(plan), ...mdOwned(plan, undefined)];
  if (reviewVersion(plan) && plan.po.development) return demoSessionsMarkdown(plan);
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
  return link(api?.spec || '#api-'+id.slice(1),esc(id+(withName && api ? ' '+api.name : '')),{class:'api-chip','data-api':id,'aria-haspopup':'dialog',title:api ? api.name+' '+apiPath(api) : id});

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
    const body = svg.slice(m[0].length).replace(/^([^>]*>)/, `$1<style>${tokenCss}${DIAGRAM_CSS}</style><rect width="100%" height="100%" fill="var(--paper)"/>`);
    return { name, title, width: Number(w), height: Number(h), svg: `${head}${body}` };
  };
  const out: PoDiagram[] = [];
  if (po.entities.some((e) => e.kind === 'entity')) out.push(standalone('er', '資料模型關聯圖', erSvg(po, apiSourcesOf(plan))));
  for (const f of po.flows) out.push(standalone(`flow-${f.id}`, `${f.name}時序圖`, branchedFlowSvg(f, apiName)));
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
  // 同一層超過三個方塊就換行，避免沒有關係的型別擠成一條很寬的列
  const PER_ROW = 3;
  const widest = Math.min(PER_ROW, Math.max(1, ...Array.from({ length: maxLayer + 1 }, (_, l) => ents.filter((e) => layer.get(e.id) === l).length)));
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
    for (let start = 0; start < row.length; start += PER_ROW) {
      const line = row.slice(start, start + PER_ROW);
      const total = line.length * W + (line.length - 1) * GX;
      let x = Math.max(20, (CW - total) / 2);
      for (const e of line) {
        boxes.set(e.id, { x, y: top, h: heightOf(e) });
        x += W + GX;
      }
      top += Math.max(...line.map(heightOf)) + GY;
    }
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
        const mappings = (po.backend?.mappings ?? []).filter(m => m.api === a.id && m.field.startsWith(e.id + '.'));
        const scoped = mappings.length > 0 && mappings.every(m => m.work);
        const works = scoped ? [...new Set(mappings.map(m => m.work))].join('、') : '';
        const label = scoped ? `欄位對照 ${a.id} · ${works}` : `來源 ${a.id} ${a.name}`;
        g.push(`<text class="src" data-api="${esc(a.id)}" x="${x + 12}" y="${ty + 14}"><title>${esc(a.name)}</title>${esc(label)} ↗</text>`);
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
  return `<svg class="po-er" viewBox="0 0 ${width} ${height}" style="width:100%;min-width:${width}px;max-width:${width}px" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="資料模型關聯圖">${defs}${edges.join('')}${labels.join('')}${body.join('')}</svg>`;
}

/** 時序圖：使用者、前端、後端 API、推播各一條線，步驟由上到下編號 */
export function seqSvg(f: PoFlow, apiName: (id: string) => string, location = 'flow'): string {
  const marker = esc(location + '-' + f.id + '-arrow');
  const COL = 210, TOP = 56, STEP = 58;
  /** 只畫這條流程用到的角色，順序固定 */
  const actors = FLOW_ACTORS.filter((a) => f.steps.some((s) => s.from === a || s.to === a));
  const x = (a: (typeof FLOW_ACTORS)[number]) => 90 + actors.indexOf(a) * COL;
  const labels = f.steps.map((step, i) => {
    const rows: string[] = [''];
    let width = 0;
    for (const char of (i + 1) + '. ' + step.text + (f.failures.some(failure => failure.step === i + 1) ? ' ⚠' : '')) {
      const advance = char.charCodeAt(0) <= 127 ? 8 : 16;
      if (width + advance > COL - 24) { rows.push(''); width = 0; }
      rows[rows.length - 1] += char;
      width += advance;
    }
    return rows;
  });
  let top = TOP;
  const positions = labels.map(lines => {
    top += (lines.length - 1) * 20;
    const y = top + 22;
    top += STEP;
    return y;
  });
  const h = top + 24;
  const rightLoop = f.steps.some(step => step.from === step.to && step.to === actors.at(-1));
  const w = 90 + (actors.length - 1) * COL + (rightLoop ? COL + 55 : 120);
  const parts: string[] = [];
  for (const a of actors) parts.push(`<rect class="actor" x="${x(a) - 55}" y="8" width="110" height="30" rx="6"/><text class="an" x="${x(a)}" y="28" text-anchor="middle">${ACTOR_LABEL[a]}</text><line class="life" x1="${x(a)}" y1="38" x2="${x(a)}" y2="${h - 8}"/>`);
  f.steps.forEach((s, i) => {
    const y = positions[i];
    const x1 = x(s.from), x2 = x(s.to);
    const self = x1 === x2;
    parts.push(
      self
        ? `<path class="msg" d="M${x1} ${y - 4} h40 v14 h-34" fill="none" marker-end="url(#${marker})"/>`
        : `<line class="msg${s.from === 'api' || s.from === 'push' ? ' back' : ''}" x1="${x1}" y1="${y}" x2="${x2 + (x2 > x1 ? -6 : 6)}" y2="${y}" marker-end="url(#${marker})"/>`,
    );
    const labelX = self ? x1 + 48 : (x1 + x2) / 2;
    parts.push(`<text class="mt" text-anchor="${self ? 'start' : 'middle'}">${labels[i].map((line,j) =>
      `<tspan x="${labelX}" y="${y - 8 - 20 * (labels[i].length - 1 - j)}">${esc(line)}</tspan>`).join('')}</text>`);
    if (s.apis?.length) {
      let ax = (self ? x1 + 48 : (x1 + x2) / 2 - (s.apis.length * 44) / 2);
      for (const a of s.apis) {
        parts.push(`<g class="apichip" data-api="${esc(a)}"><title>${esc(apiName(a))}</title><rect x="${ax}" y="${y + 6}" width="38" height="18" rx="9"/><text x="${ax + 19}" y="${y + 19}" text-anchor="middle">${esc(a)}</text></g>`);
        ax += 44;
      }
    }
  });
  return `<svg class="po-seq" viewBox="0 0 ${w} ${h}" style="width:${w}px;min-width:${w}px;height:auto" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(f.name)}時序圖"><defs><marker id="${marker}" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--muted)"/></marker></defs>${parts.join('')}</svg>`;
}

function splitPoint(f: PoFlow): number | null {
  return Number.isInteger(f.branchAfter) && f.branchAfter! >= 1 && f.branchAfter! <= f.steps.length &&
    (f.branches?.length ?? 0) > 1 ? f.branchAfter! : null;
}
function wrapFlowText(text:string, limit:number): string[] {
  const lines=[''];
  let width=0;
  for(const c of text) {
    const n=c.charCodeAt(0)<=127?1:2;
    if(c==='\n'||width+n>limit){lines.push('');width=0;}
    if(c!=='\n'){lines[lines.length-1]+=c;width+=n;}
  }
  return lines;
}
/** Attachment uses the same flow/branch data, without requiring browser HTML or foreignObject. */
function branchedFlowSvg(f:PoFlow,apiName:(id:string)=>string): string {
  const branches=f.branches??[];
  if(!branches.length) return seqSvg(f,apiName);
  const point=splitPoint(f);
  const main=seqSvg({...f,steps:f.steps.slice(0,point??f.steps.length)},apiName);
  const match=/viewBox="0 0 (\d+) (\d+)"/.exec(main)!;
  const [baseW,baseH]=[Number(match[1]),Number(match[2])];
  const W=Math.max(860,baseW+28);
  const pad=16,gap=12,cardW=(W-pad*2-gap)/2;
  const blocks=branches.map((b,i)=>{
    const lines=[...wrapFlowText((i+1)+'. '+b.label,Math.floor((cardW-28)/7)),
      ...wrapFlowText('條件：'+b.when,Math.floor((cardW-28)/7)),
      ...b.steps.flatMap((st,j)=>wrapFlowText((j+1)+'. '+ACTOR_LABEL[st.from]+' → '+ACTOR_LABEL[st.to]+'：'+st.text+
        (st.apis?.length?' · '+st.apis.join('、'):''),Math.floor((cardW-28)/7)))];
    return {lines,height:28+lines.length*21};
  });
  const text=(lines:string[],x:number,y:number)=>lines.map((line,i)=>'<text x="'+x+'" y="'+(y+i*21)+'" font-size="14" fill="var(--ink)">'+esc(line)+'</text>').join('');
  let y=baseH+67;
  const cards:string[]=[];
  for(let i=0;i<blocks.length;i+=2){
    const row=blocks.slice(i,i+2),h=Math.max(...row.map(b=>b.height));
    cards.push(...row.map((b,j)=>{
      const x=pad+j*(cardW+gap);
      return '<rect x="'+x+'" y="'+y+'" width="'+cardW+'" height="'+h+'" rx="7" fill="var(--soft)" stroke="var(--line)"/>'+
        '<line x1="'+(x+8)+'" x2="'+(x+cardW-8)+'" y1="'+(y+1)+'" y2="'+(y+1)+'" stroke="'+(j?'var(--act)':'var(--link)')+'" stroke-width="3"/>'+
        text(b.lines,x+14,y+23);
    }));
    y+=h+gap;
  }
  const tail=point!==null?f.steps.slice(point):[];
  const extra=tail.length ? ['原流程補充與限制',...tail.flatMap(st=>wrapFlowText(ACTOR_LABEL[st.from]+' → '+ACTOR_LABEL[st.to]+'：'+st.text+
    (st.apis?.length?' · '+st.apis.join('、'):''),Math.floor((W-48)/7)))]:[];
  const extraSvg=extra.length?text(extra,pad+10,y+18):'';
  const h=y+extra.length*21+16;
  const inner=main.slice(main.indexOf('>')+1,-6);
  return '<svg class="po-seq" viewBox="0 0 '+W+' '+h+'" style="width:'+W+'px;height:auto" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="'+esc(f.name)+'">'+
    text([point!==null?'共同步驟':'原流程'],pad,20)+'<g transform="translate('+((W-baseW)/2)+',28)">'+inner+'</g>'+
    text([point!==null?'第 '+point+' 步後依情況分流':'分支情境 · 接續點尚未標註'],pad,baseH+53)+cards.join('')+extraSvg+'</svg>';
}

/** One figure: shared steps once, conditions and outcomes beside each other. */
export function flowFigure(f: PoFlow, apiName: (id:string)=>string, chip:(id:string)=>string, location:string): string {
  const svg = (flow:PoFlow) => '<div class="scroll">' + seqSvg(flow,apiName,location) + '</div>';
  if (!f.branches?.length) return svg(f);
  const split = splitPoint(f);
  const hasFork = split !== null;
  const point = split ?? f.steps.length;
  const steps = (items:PoFlow['steps']) => '<ol>' + items.map(s=>'<li><b>'+esc(ACTOR_LABEL[s.from]+' → '+ACTOR_LABEL[s.to])+'</b><div>'+esc(s.text)+
    (s.apis?.length ? ' '+s.apis.map(chip).join(' ') : '')+'</div></li>').join('')+'</ol>';
  const after = hasFork && point < f.steps.length ? '<div class="po-flow-supplement">'+
    '<b>原流程補充與限制</b>'+steps(f.steps.slice(point))+'</div>' : '';
  return '<figure class="po-flow-map"><figcaption>' + (hasFork ? '共同步驟' : '原流程') + '</figcaption>' +
    svg({...f,steps:f.steps.slice(0,point)}) + '<div class="po-flow-junction">' +
    (hasFork ? '第 '+point+' 步後依情況分流' : '分支情境 · 接續點尚未標註') + '</div>' +
    '<div class="po-flow-branches">'+f.branches.map((branch,index)=>'<section class="po-flow-branch"><h4><small>' +
      (index+1) + '</small> ' + esc(branch.label) + '</h4><p><b>條件：</b>'+esc(branch.when)+'</p>'+steps(branch.steps)+'</section>').join('')+
    '</div>'+after+'</figure>';
}

export interface PoPage {
  id: string;
  nav: string;
  body: string;
}

/** 「共用規格」分組的頁面 */
/** HTML 共用的小元件；共用規格頁與工作卡都用這一份，內容才不會兩邊不一樣 */
function htmlCtx(plan: Plan, opts: { inline: Inline; print: boolean }) {
  const { po, byId, screenName, workName, fieldOf, refText } = lookup(plan);
  const p = (t: string) => prose(opts.inline, t);
  const apiById = new Map(plan.apis.map((a) => [a.id, a]));
  const chip = (id: string, withName = true) => apiChip(apiById.get(id), id, withName);
  const scList = (ids: string[]) => ids.map((x) => `<span class="chip">${esc(screenName(x))}</span>`).join('');
  const ownerTag = (w?: string, shared = 0) => `<span class="own">${w ? `歸 ${link(`#${w}`, esc(workName(w)))}` : reviewVersion(plan) ? shared > 1 ? '多張卡共用' : '' : '多張卡共用'}</span>`;
  const fieldRef = (ref: string) => {
    const { e, f } = fieldOf(ref);
    return e && f ? `<code>${esc(e.code)}.${esc(f.code)}</code><span class="zh">${esc(e.name)}的${esc(f.name)}</span>` : `<code>${esc(ref)}</code>`;
  };
  const entRef = (id: string) => `<code>${esc(byId.get(id)?.code ?? id)}</code><span class="zh">${esc(byId.get(id)?.name ?? '')}</span>`;
  const mark = (m?: PoMark) => `<span class="pmark ${m ?? 'suggest'}">${MARK_LABEL[m ?? 'suggest']}</span>`;
  const open = opts.print ? ' open' : '';
  /** anchor 為 false 時不帶 id（工作卡裡的副本），改放一個連到共用頁的「原處」 */
  const idAttr = (id: string, anchor: boolean) => (anchor ? ` id="po-${esc(id)}"` : '');
  const home = (id: string, anchor: boolean) => (anchor ? '' : ` ${link(`#po-${id}`, '原處', {'class': 'home'})}`);
  const rule = (r: PoRule, anchor = true) => `<article class="rule${reviewVersion(plan) ? ' po-rule-review' : ''}"${idAttr(r.id, anchor)}><header><b>${esc((reviewVersion(plan) ? r.id + ' ' : '') + r.title)}</b><span><span class="owner ${r.owner}">${OWNER_LABEL[r.owner]}</span>${anchor ? ownerTag(r.work, r.use?.works?.length) : home(r.id, anchor)}</span></header>
${reviewUseHtml(plan, r, undefined, 'refs')}${r.illustrationTs ? '<div class="po-rule-layout"><div>' : ''}<div class="stmt">${reviewVersion(plan) ? '<h4>怎麼判定</h4>' : ''}${p(r.statement)}</div>
${r.decision ? `<table class="decision"><thead><tr>${r.decision.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.decision.rows.map((row) => `<tr>${row.map((c) => `<td>${opts.inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}
<div class="lbl">例子</div><table class="extable"><thead><tr><th>情況</th><th>畫面應該</th></tr></thead><tbody>${r.examples.map((x) => `<tr><td>${p(x.given)}</td><td>${p(x.expect)}</td></tr>`).join('')}</tbody></table>
${r.basis.length ? `<div class="field-basis"><span class="lbl">依據欄位</span>${r.basis.map((b) => `<span class="fref">${fieldRef(b)}</span>`).join('')}</div>` : ''}${r.illustrationTs ? '</div><div>' + tsIllustration(r.illustrationTs) + '</div></div>' : ''}${reviewUseHtml(plan, r, undefined, 'works')}</article>`;
  const flow = (f: PoFlow, anchor = true, h = 'h3', location = 'flow') => `<${h}${idAttr(f.id, anchor)}>${esc((reviewVersion(plan) ? f.id + ' ' : '') + f.name)} ${anchor ? ownerTag(f.work, f.use?.works?.length) : home(f.id, anchor)}</${h}>${reviewUseHtml(plan, f, anchor ? undefined : location)}${flowFigure(f, id => {
        const a = apiById.get(id);
        return a ? a.name + '　' + apiPath(a) : id;
      }, chip, location)}${f.failures.length || (anchor && !reviewVersion(plan)) ? `<table><thead><tr><th>步驟</th><th>失敗或刷新</th><th>處理</th><th>狀態</th></tr></thead><tbody>${f.failures.map((x) => `<tr><td>${x.step}</td><td>${esc(x.what)}</td><td>${p(x.handling)}</td><td>${mark(x.mark)}</td></tr>`).join('')}</tbody></table>` : ''}`;
  const logic = (l: PoLogic, anchor = true, h = 'h3', location?: string) => `<article class="logic"${anchor ? idAttr(l.id, true) : location ? ' id="' + esc(location + '-' + l.id) + '"' : ''}><${h}>${esc((reviewVersion(plan) ? l.id + ' ' : '') + l.name)} ${anchor ? ownerTag(l.work, l.use?.works?.length) : home(l.id, anchor)}</${h}>${reviewUseHtml(plan, l, anchor ? undefined : location)}${logicTypeHtml(l.typeContract, chip, l.illustrationTs)}<p>${p(l.purpose)}</p>
<div class="io"><div><div class="lbl">輸入</div>${l.inputs.map((b) => `<div class="fref">${fieldRef(b)}</div>`).join('')}</div><div><div class="lbl">輸出</div>${p(l.output)}</div></div>
<div class="lbl">步驟</div><ol class="steps">${l.steps.map((x) => `<li>${p(x)}</li>`).join('')}</ol>
${l.examples.length ? `<table class="extable"><thead><tr><th>輸入情況</th><th>結果</th></tr></thead><tbody>${l.examples.map((x) => `<tr><td>${p(x.input)}</td><td>${p(x.output)}</td></tr>`).join('')}</tbody></table>` : ''}
<div class="lbl">${R.pseudo}</div><pre>${highlightPseudo(l.code)}</pre></article>`;
  const copyTable = (items: PoCopy[], work?: Work, kind: 'main' | 'reuse' = 'main', warnings: PlanIssue[] = []) =>
    copyRows(plan, items, kind, {
      work, refText,
      warning: id => warnings.filter(i => i.subject?.endsWith(':' + id))
        .map(i => '<small>' + esc(i.message) + '</small>').join(''),
    });
  const note = (n: PoPortNote) => `<div class="note" data-kind="${n.kind}"><span class="tag ${n.kind}">${NOTE_KIND_LABEL[n.kind]}</span><div>${p(n.text)}${n.works?.length ? '<p>' + n.works.map(id => link('#' + id, esc(id + ' ' + workName(id)))).join('、') + '</p>' : ''}</div></div>`;
  return { p, apiById, chip, scList, ownerTag, fieldRef, entRef, mark, open, rule, flow, logic, copyTable, note };
}

/** 標題或欄位旁的說明。原生彈窗支援鍵盤、Esc 與點外關閉。 */
export function fieldHelp(id: string, label: string, body: string, print: boolean): string {
  if (!body) return '';
  return helpButton(id,label,body,print);
}

export function poPages(plan: Plan, opts: { inline: Inline; print: boolean; resourceWarnings?: PlanIssue[]; modelPrefix?: string; onlyModel?: boolean; copyCsv?: string; modelMedia?: ModelMedia }): PoPage[] {
  if (!plan.po) return [];
  const { po, byId, screenName, workName, scenarioName, fieldOf, typeText } = lookup(plan);
  const { p, apiById, chip, scList, fieldRef, entRef, mark, rule, flow, logic, copyTable, note } = htmlCtx(plan, opts);
  const apiSources = apiSourcesOf(plan);
  const showSources = hasFieldSources(plan);
  const sourcesOf = (field: PoField, ref: string) => fieldSources(plan, field, ref).map(row => {
    const scope = row.works.map(id => link('#' + id, esc(id + ' ' + workName(id)))).join('、');
    const questions = (row.questions ?? []).map(id => link('#' + id, esc(id))).join('、');
    const evidence = row.kind === 'mapped' ? `已確認來源 · ${chip(row.api, false)} <code>${esc(row.path)}</code>` :
      row.kind === 'candidate' ? `候選來源 · ${chip(row.api, false)} · 待確認` :
      row.kind === 'local' ? link(row.evidence.href, esc(row.evidence.label)) :
      '<span class="warn">待確認</span>';
    return [scope, evidence, questions].filter(Boolean).join(' · ');
  }).join('<br>');
  let helpNumber = 0;
  const help = (label: string, content: string) => fieldHelp((opts.modelPrefix ?? 'po-') + 'help-' + (++helpNumber), label, content, opts.print);
  const wrap = (title: string, inner: string, guide = '', reportTitle?: 'model-title' | 'copy-title') =>
    '<div class="po"><header class="po-title">' +
    (reportTitle ? reportHeading(title, 2, reportTitle) : '<h2>' + esc(title) + '</h2>') +
    (guide ? help(title + '閱讀說明', guide) : '') + '</header><div data-block="content">' + inner + '</div></div>';
  const pages: PoPage[] = [];

  if (!reviewVersion(plan) && (po.premises.length || po.screens.length)) pages.push({
    id: 'po-premise',
    nav: '核心前提與端口',
    body: wrap('核心前提與端口', `<div class="cards">${po.premises.map((x) => `<div class="pcard"><div class="ch">${mark(x.mark)}<b>${esc(x.title)}</b></div><div>${p(x.text)}</div></div>`).join('')}</div>
<h3>畫面 × 端口</h3><table><thead><tr><th>畫面</th><th>要處理的狀態</th>${po.ports.map((x) => `<th>${PORT_LABEL[x]}</th>`).join('')}</tr></thead><tbody>${po.screens
      .map((s) => `<tr id="po-${esc(s.id)}"><td><b>${esc(s.name)}</b>${s.note ? `<div class="sub">${p(s.note)}</div>` : ''}</td><td>${s.states.map((st) => `<span class="chip">${STATE_LABEL[st]}</span>`).join('')}</td>${po.ports
        .map((x) => {
          const pw = s.ports[x];
          return `<td>${pw ? `<span class="work ${pw.work}">${PORT_WORK_LABEL[pw.work]}</span>${pw.note ? `<div class="sub">${p(pw.note)}</div>` : ''}` : '—'}</td>`;
        })
        .join('')}</tr>`)
      .join('')}</tbody></table>`),
  });

  const revised = reviewVersion(plan);
  const modelPrefix = opts.modelPrefix ?? 'po-';
  const relRows = po.entities.flatMap((e) => (e.relations ?? []).map((r) => {
    const [c1, c2] = r.cardinality.split(':');
    const word = (c: string) => (c === 'n' ? '多個' : '一個');
    return `<tr><td>${word(c1)} <code>${esc(e.code)}</code>${esc(e.name)}</td><td>對應 ${word(c2)} <code>${esc(byId.get(r.to)?.code ?? r.to)}</code>${esc(byId.get(r.to)?.name ?? '')}</td><td>${esc(r.label)}</td></tr>`;
  }));
  const cols = showSources ? 6 : 5;
  const fieldRow = (e: PoEntity, f: PoField, cls: string) =>
    `<tr class="${cls}"><td><code>${esc(f.code)}</code><span class="zh">${esc(f.name)}</span>${f.note ? help(f.name + '欄位說明', `<p>${p(f.note)}</p>`) : ''}</td><td><code>${esc(typeText(f.type))}</code></td><td>${f.required ? '<span class="dot req"></span>必填' : '<span class="dot opt"></span>選填'}</td><td>${f.missing ? p(f.missing) : '—'}</td><td>${scList(f.screens)}</td>${showSources ? `<td>${sourcesOf(f, `${e.id}.${f.code}`)}</td>` : ''}</tr>`;
  const models = po.entities.length ? `
<div class="scroll">${erSvg(po, apiSources)}</div>
${relRows.length ? `<h3>關係一覽</h3><table class="narrow"><thead><tr><th>從</th><th>到</th><th>說明</th></tr></thead><tbody>${relRows.join('')}</tbody></table>` : ''}
${po.entities
      .filter((e) => e.kind === 'entity')
      .map((e) => `<h3 id="po-${esc(e.id)}"><code class="big">${esc(e.code)}</code> ${esc(e.name)}</h3><p class="sub">${p(e.description)}</p><table><thead><tr><th>欄位</th><th>型別</th><th>必填${help('必填欄位說明', '<p>資料來源必須提供這個欄位。選填欄位的缺值行為列在下一欄。</p>')}</th><th>缺值處理</th><th>用在</th>${showSources ? '<th>欄位來源</th>' : ''}</tr></thead><tbody>${(e.fields ?? []).map((f) => fieldRow(e, f, '')).join('')}${(e.variants ?? [])
        .map((v) => `<tr class="vh"><td colspan="${cols}">◆ 只有 ${esc(v.when)} 時</td></tr>${v.fields.map((f) => fieldRow(e, f, 'v')).join('')}`)
        .join('')}</tbody></table>`)
      .join('')}
${po.entities.some((e) => e.kind === 'enum') ? `<h3>列舉</h3><table><thead><tr><th>列舉</th><th>可以是</th></tr></thead><tbody>${po.entities
      .filter((e) => e.kind === 'enum')
      .map((e) => `<tr id="po-${esc(e.id)}"><td><code class="big">${esc(e.code)}</code><span class="zh">${esc(e.name)}</span></td><td>${(e.values ?? []).map((v) => `<code>${esc(v.code)}</code> ${v.note ? `<span class="nowrap">${esc(v.name)}${help(v.name + '列舉值說明', `<p>${p(v.note)}</p>`)}</span>` : esc(v.name)}`).join('<br>')}</td></tr>`)
      .join('')}</tbody></table>` : ''}` : '';
  if (models || (revised && (po.dataNeeds.length || po.viewContracts?.length))) {
    const title = revised ? '資料模型與介面' : '資料模型';
    const flowDiagram = (id: string, location: string) => {
      const flow = po.flows.find(item => item.id === id);
      if (!flow) return '';
      return flowFigure(flow, api => apiById.get(api)?.name ?? api, chip, location);
    };
    const content = revised ? modelPageHtml(plan, {
      prefix: modelPrefix, chip, p, print: opts.print, manifest: opts.modelMedia?.manifest, image: opts.modelMedia?.image,
      er: erSvg(po, apiSources).replaceAll('id="po-', 'id="' + modelPrefix).replaceAll('url(#po-', 'url(#' + modelPrefix),
      views: po.viewContracts?.length ? screen => screenViewsHtml(plan, screen, modelPrefix, chip, flowDiagram, opts.modelMedia) : undefined,
    }) : models;
    pages.push({id: 'po-model', nav: title, body: wrap(title, content, '', revised && !opts.onlyModel ? 'model-title' : undefined)});
  }

  if (opts.onlyModel) return pages.filter(page => page.id === 'po-model');
  if (!revised && po.dataNeeds.length) pages.push({
    id: 'po-data',
    nav: '畫面需要的資料',
    body: wrap('畫面需要的資料', `<table><thead><tr><th>資料</th><th>取得時機${help('取得時機說明', '<p>在哪個畫面事件讀取資料，例如進入頁面或送出操作後。</p>')}</th><th>更新與失效${help('更新與失效說明', '<p>何時重新取得資料，以及何時停止使用舊值。</p>')}</th><th>取不到時</th><th>限制</th><th>用在</th><th>後端 API</th></tr></thead><tbody>${po.dataNeeds
      .map((d) => {
        const apisFor = [...new Set((po.backend?.mappings ?? []).filter((m) => d.entities.includes(m.field.split('.')[0])).map((m) => m.api))];
        return `<tr id="po-${esc(d.id)}"><td><b>${esc(d.name)}</b><div class="sub">${p(d.meaning)}</div><div class="models">${d.entities.map(entRef).join('')}</div></td><td>${d.timing.map((t) => `<span class="chip">${FETCH_LABEL[t]}</span>`).join('')}</td><td>${p(d.refresh)}</td><td class="${/沒有定義|未定義/.test(d.onError) ? 'warn' : ''}">${p(d.onError)}</td><td>${p(d.limits)}</td><td>${scList(d.screens)}</td><td>${apisFor.length ? apisFor.map((a) => chip(a)).join('') : '<span class="warn">待後端提供</span>'}</td></tr>`;
      })
      .join('')}</tbody></table>`),
  });

  if (po.rules.length) pages.push({
    id: 'po-rules',
    nav: revised ? '共用規則' : '規則與負責端',
    body: wrap(revised ? '共用規則' : '規則與負責端', `
<div class="rules">${po.rules.map((r) => rule(r)).join('')}</div>`, `<p>每條規則先看一句話，再看判斷表或例子。<br>「負責」是這條規則由哪一邊保證正確：後端負責時，前端只照後端給的值顯示、不自己算。</p>`),
  });

  if (po.flows.length) pages.push({
    id: 'po-flows',
    nav: revised ? '流程時序' : '關鍵流程',
    body: wrap(revised ? '流程時序' : '關鍵流程', `${po.flows.map((f) => flow(f)).join('')}`, `<p>由上往下照順序讀，箭頭是誰把什麼交給誰。<br>帶 ⚠ 的步驟有失敗處理，寫在圖下面的表；藍色編號是用到的 API，點了看後端文件。</p>`),
  });

  if (po.logic.length) pages.push({
    id: 'po-logic',
    nav: revised ? '判斷邏輯' : '邏輯',
    body: wrap(revised ? '判斷邏輯' : '邏輯', `${po.logic.map((l) => logic(l)).join('')}`, `<p>先看中文步驟和例子就能理解。<br>pseudocode 給工程師實作用，寫法接近 JS 但不寫型別，Web 和 App 各自翻成自己的程式。</p>`),
  });

  const shownNotes = crossPortNotes(plan);
  const noteRows = [...po.screens.map((x) => ({ id: x.id, name: x.name })), { id: '', name: '整頁通用' }];
  if (shownNotes.length) pages.push({
    id: 'po-ports',
    nav: '各端注意事項',
    body: wrap('各端注意事項', `${opts.print ? '' : `<div class="filter" role="group" aria-label="篩選">${filterButton('全部',shownNotes.length,true,{'data-kind':'all',class:'on'})}${NOTE_KINDS.map(k => filterButton(NOTE_KIND_LABEL[k],shownNotes.filter(n => n.kind===k).length,false,{'data-kind':k})).join('')}</div>`}
<table class="notes"><thead><tr><th>畫面</th>${po.ports.map((x) => `<th>${PORT_LABEL[x]}</th>`).join('')}</tr></thead><tbody>${noteRows
      .map((row) => {
        const notesFor = (port: Port) => shownNotes.filter((n) => n.port === port && (row.id ? n.screens?.includes(row.id) : !n.screens?.length));
        if (!po.ports.some((x) => notesFor(x).length)) return '';
        return `<tr><td><b>${esc(row.name)}</b></td>${po.ports.map((x) => `<td>${notesFor(x).map(note).join('') || '<span class="sub">—</span>'}</td>`).join('')}</tr>`;
      })
      .join('')}</tbody></table><p class="filter-empty" hidden>${R.empty}</p>`, `<p>依畫面分列、兩端對照；條目多的時候用按鈕只看某一類。</p>`),
  });

  if (po.copy.length) {
    const warnings = (opts.resourceWarnings ?? []).filter(i => i.code === 'copy-owner-unverified');
    const { main, reused } = partitionCopy(po.copy, po.ports, id => warnings.some(i => i.subject?.endsWith(':' + id)));
    const primary = main.length ? copyTable(main, undefined, 'main', warnings) : '';
    const reference = reused.length ? foldGroup(copyReferenceTitle(reused.length), copyTable(reused, undefined, 'reuse'),
      opts.print, { class: 'copy-reference' }) : '';
    pages.push({
      id: 'po-copy',
      nav: R.workCopy,
      body: wrap(R.workCopy, revised ? copyAuditHtml(plan, opts.copyCsv) : primary + reference, `<p>新增、改文案與待確認的項目列在前面。文案與 key 都不變的項目收在「沿用原 key」。文案寫預設語系的實際模板；插值寫法各端可不同，名稱要一致。<br>文案 ID 可用來對照規則和工作卡。文案或 key 待確認時，請分別追蹤。</p>`, revised ? 'copy-title' : undefined),
    });
  }

  const missingKinds = SCENARIO_KINDS.filter((k) => !po.scenarios.some((x) => x.kind === k));
  const stagesOf = (id: string) => po.stages.filter((g) => g.scenarios.includes(id));
  const legacyStageTargets = !revised && po.development ? stageScenarioAnchors(plan) : new Map<string, string>();
  if (revised && po.scenarios.length) {
    pages.push({id: 'review-acceptance', nav: '內部驗收重點', body: wrap('內部驗收重點', scenarioHtml(plan, 'internal', 'review-', opts.print))});
    pages.push({id: 'po-scenarios', nav: '測試情境', body: wrap('測試情境', scenarioHtml(plan, 'all', 'po-', opts.print))});
  }
  if (!revised && po.scenarios.length) pages.push({
    id: 'po-scenarios',
    nav: '共用測試情境',
    body: wrap('共用測試情境', `
${missingKinds.length ? `<p class="gapline">還沒有的情境類別：${missingKinds.map((k) => `<span class="tag gap">${SCENARIO_KIND_LABEL[k]}</span>`).join('')}</p>` : ''}
<table class="cases"><thead><tr><th class="no">#</th><th>情境</th><th>準備的資料</th><th>預期看到</th><th>在哪些畫面驗</th><th>哪個階段跑</th></tr></thead><tbody>${po.scenarios
      .map((x, i) => `<tr id="po-${esc(x.id)}"><td class="no">${i + 1}</td><td>${[...legacyStageTargets].filter(([, scenario]) => scenario === x.id).map(([id]) => `<span id="${esc(id)}"></span>`).join('')}<b>${esc(x.name)}</b><div><span class="tag k">${SCENARIO_KIND_LABEL[x.kind]}</span></div></td><td>${p(x.data)}</td><td>${p(x.expect)}</td><td>${scList(x.screens)}</td><td>${stagesOf(x.id).map((g) => `<span class="ev ${g.evidence}">${esc(g.name)}</span>`).join(' ') || '<span class="sub">還沒排</span>'}</td></tr>`)
      .join('')}</tbody></table>`, `<p>兩端用同一份假資料自測，Demo 也照它走。<br>一列是一個測試案例：照「準備的資料」做出畫面，要看到「預期看到」。</p>`),
  });

  if ((!revised || !po.development) && po.stages.length) pages.push({
    id: 'po-stages',
    nav: '階段與驗收證據',
    body: wrap('階段與驗收證據', `
<div class="stepper">${po.stages
      .map((g, i) => `${i ? '<div class="step-arrow">→</div>' : ''}<div class="stage-card" id="${legacyStageTargets.has('po-' + g.id) ? 'po-stage-detail-' : 'po-'}${esc(g.id)}"><div class="sn">第 ${i + 1} 階段</div><div class="st">${esc(g.name)}</div><span class="ev ${g.evidence}">證據：${EVIDENCE_LABEL[g.evidence]}</span><div class="lbl">工作</div><div>${g.works.map((w) => `<span class="chip">${esc(workName(w))}</span>`).join('')}</div><div class="lbl">要跑的情境（${g.scenarios.length}）</div><div>${g.scenarios.map((x) => `<span class="chip">${esc(scenarioName(x))}</span>`).join('')}</div><div class="lbl">不涵蓋</div><div class="nc">${p(g.notCovered)}</div></div>`)
      .join('')}</div>`, `<p>由左到右是驗收的順序。<br>每一階段只證明它那一種證據；「不涵蓋」的部分要等後面的階段。</p>`),
  });

  if (revised && po.development) pages.push({id:'po-demo', nav:'Demo 議程', body:wrap('Demo 議程', demoSessionsHtml(plan, true))});
  else if (po.demo) {
    const d = po.demo;
    pages.push({
      id: 'po-demo',
      nav: 'Demo 議程',
      body: wrap('Demo 議程', `
<table class="narrow"><tbody><tr><th>時間</th><td>${esc(d.when)}</td></tr><tr><th>主持</th><td>${esc(d.host)}</td></tr><tr><th>展示</th><td>${esc(d.presenters)}</td></tr></tbody></table>
<h3>展示順序</h3><ol class="steps">${d.order.map((o) => `<li><b>${esc(o.title)}</b>：${p(o.text)}${o.scenarios?.length ? `<div>${o.scenarios.map((x) => `<span class="chip">${esc(scenarioName(x))}</span>`).join('')}</div>` : ''}</li>`).join('')}</ol>
<h3>會前準備</h3><table class="narrow"><tbody>${d.prep.map((x) => `<tr><th>${esc(x.title)}</th><td>${p(x.text)}</td></tr>`).join('')}</tbody></table>
<h3>資料標示</h3><p class="sub">由階段產生：每一段註明用真資料還是假資料。</p><ul>${po.stages.map((g) => `<li><span class="ev ${g.evidence}">${EVIDENCE_LABEL[g.evidence]}</span> ${esc(g.name)}：${g.scenarios.map((x) => esc(scenarioName(x))).join('、')}</li>`).join('')}</ul>`, `<p>Jira 的 Demo 子任務由這頁產生。<br>會後紀錄由人寫在 Jira 自動區塊的下方，同步不會覆蓋。</p>`),
    });
  }

  if (po.backend && backendPage(plan)) {
    pages.push({
      id: 'po-backend',
      nav: '後端對照',
      body: wrap('後端對照', (po.backend.gapDetails?.length ? gapHtml(plan, chip) + '<details><summary>原有欄位對照及缺口（' + (po.backend.mappings.length + po.backend.gaps.length) + ' 筆）</summary>' : '') + `<table><thead><tr><th>模型欄位</th><th>API</th><th>後端欄位</th></tr></thead><tbody>${po.backend.mappings.map((m) => `<tr><td>${fieldRef(m.field)}${m.work ? '（'+esc(workNameForMap(plan,m.work))+'）' : ''}</td><td>${chip(m.api)}</td><td><code>${esc(m.path)}</code>${m.note ? `<div class="sub">${p(m.note)}</div>` : ''}</td></tr>`).join('')}</tbody></table>${po.backend.gaps.length ? `<h3>對不上的地方</h3><ul class="gaps">${po.backend.gaps.map((g) => `<li><span class="tag">${GAP_KIND_LABEL[g.kind]}</span><div>${p(g.text)}${g.question ? `<div class="sub">要問：${p(g.question)}</div>` : ''}</div></li>`).join('')}</ul>` : ''}` + (po.backend.gapDetails?.length ? '</details>' : ''), `<p>每列是 wire up 要做的事；對不上的地方列在下面，要變成待確認問題。</p>`),
    });
  }

  const subtasks = poSubtasks(plan);
  const newJira = () => {
    const sources: Record<string,{target:string;label:string}> = {
      '開發計劃':{target:'development-plan',label:'開發計畫'},'內部驗收重點':{target:'review-acceptance',label:'內部驗收重點'},
      'model／interface':{target:'po-model',label:'資料模型'},'Demo 議程與會議紀錄':{target:'po-demo',label:'Demo 議程'},
      '確認管理':{target:'appendix-questions',label:'待確認追蹤'},
    };
    const support = subtasks.filter(([name]) => !plan.works.some(w => name === w.id + ' ' + w.name));
    const impl = subtasks.filter(([name]) => plan.works.some(w => name === w.id + ' ' + w.name));
    const supportRows = support.map(([name,items]) => {
      const source = sources[name];
      return [esc(name),items.map(esc).join('、'),source ? link('#'+source.target,esc(source.label)) : '—'];
    });
    const implRows = impl.map(([name,items]) => {
      const id = name.split(' ',1)[0];
      const groups = Map.groupBy(items,item=>item.includes('：') ? item.slice(0,item.indexOf('：')) : item);
      const detail = [...groups].map(([label,items]) => '<span' + (label === '文案' ? ' class="copy"' : '') + '><b>' + esc(label) + '</b>' +
        (items[0] === label ? '' : '　' + items.map(item=>esc(item.slice(label.length+1))).join('、')) + '</span>').join('');
      return [reportReference({kind:'work',id,title:name.slice(id.length+1)},'title'),'<div class="jira-compact">'+detail+'</div>'];
    });
    return '<span id="po-jira-support"></span>'+reportHeading('配套子任務（'+support.length+' 張）',3)+
      reportTable([{label:'任務',width:25},{label:'收錄內容',width:53},{label:'規劃書來源',width:22}],supportRows,'compact')+
      foldGroup('實作子任務（'+impl.length+' 張）',reportTable([{label:'工作卡',width:24},{label:'收錄內容',width:76}],implRows,'wide'),opts.print,{class:'po-jira-implementation'});
  };
  pages.push({
    id: 'po-jira',
    nav: 'Jira 子任務',
    body: wrap('Jira 子任務', revised ? newJira() : `<table><thead><tr><th>子任務</th><th>放什麼</th></tr></thead><tbody>${subtasks.map(([t, items]) => `<tr><td><b>${t==='開發計劃'&&po.development?link('#development-plan',esc(t)):esc(t)}</b></td><td>${items.map(esc).join('<br>')}</td></tr>`).join('')}</tbody></table>`, `<p>每列是一張 Jira 子任務，內容由腳本從計劃書產生，寫在自動區塊裡。<br>圖片上傳成附件；某張太長時再拆，不放留言。</p>`),
  });
  return pages;
}

export function crossPortNotes(plan: Plan): PoPortNote[] {
  const po = plan.po!;
  if (!reviewVersion(plan)) return po.portNotes;
  const candidates = po.portNotes.filter(note => note.kind === 'diff' && note.works?.length && note.evidence);
  const grouped = Map.groupBy(candidates.filter(n => n.comparison), n => n.comparison);
  return [...grouped.values()].filter(notes => new Set(notes.map(n => n.port)).size > 1).flat();
}

export function embeddedPoHtml(plan: Plan, inline: Inline, print: boolean, modelMedia?: ModelMedia) {
  void inline; void modelMedia;
  const m = modelSummary(plan);
  const model = plan.po!.entities.length || plan.po!.dataNeeds.length ?
    '<p>' + m.screens + ' 個畫面要取資料，共 ' + m.data + ' 份資料、' + m.types + ' 個型別' + (m.pending ? '；' + m.pending + ' 個欄位的來源待確認' : '') + '。' +
    link('#po-model', '開啟資料模型與介面 →') + '</p>' : '';
  return { model, acceptance: plan.po!.scenarios.length ? scenarioHtml(plan, 'internal', 'brief-case-', print) : '' };
}

function mdJiraSubtasks(plan: Plan): string[] {
  const subtasks = poSubtasks(plan);
  const workNames = new Map(plan.works.map(w => [w.id + ' ' + w.name, w.id]));
  const support = subtasks.filter(([name]) => !workNames.has(name));
  const implementation = subtasks.filter(([name]) => workNames.has(name));
  return ['<a id="po-jira"></a>', '', '### Jira 子任務', '',
    ...(support.length ? ['<a id="po-jira-support"></a>', '', '#### 配套子任務（' + support.length + ' 張）', '',
      ...mdTable(['任務','收錄內容'], support.map(([name,items]) => [name,items.join('、')]))] : []),
    ...(implementation.length ? ['#### 實作子任務（' + implementation.length + ' 張）','',
      ...mdTable(['工作卡','收錄內容'], implementation.map(([name,items]) => [
        '[' + name + '](#' + workNames.get(name) + ')',items.join('、'),
      ]))] : []),
  ];
}

function workNameForMap(plan: Plan, id: string): string { return plan.works.find(w => w.id === id)?.name ?? id; }

/** 這張工作卡會用到的 PO 內容與畫面資料。 */

export function workPoScope(plan: Plan, w: Work) {
  const po = plan.po as PoSection;
  const screens = new Set(w.screens ?? []);
  const touches = (ids: string[] | undefined) => (ids ?? []).some((x) => screens.has(x));
  const flows = po.flows.filter((x) => usesWork(x, w.id));
  const data = po.dataNeeds.filter((d) => touches(d.screens));
  const ents = new Set(data.flatMap((d) => d.entities));
  const apis = [
    ...new Set([
      ...flows.flatMap((f) => f.steps.flatMap((st) => st.apis ?? [])),
      ...(po.backend?.mappings ?? []).filter((m) => (!m.work || m.work === w.id) && ents.has(m.field.split('.')[0])).map((m) => m.api),
    ]),
  ].filter((id) => plan.apis.some((a) => a.id === id));
  const ports = new Set(w.ports ?? []);
  return {
    screens: po.screens.filter((x) => screens.has(x.id)),
    rules: po.rules.filter((x) => usesWork(x, w.id)),
    flows,
    logic: po.logic.filter((x) => usesWork(x, w.id)),
    copy: workCopies(plan, w),
    data,
    apis,
    notes: po.portNotes.filter((n) => ports.has(n.port) && (n.works ? n.works.includes(w.id) : !reviewVersion(plan) && (!n.screens?.length || touches(n.screens)))),
    scenarios: po.scenarios.filter((x) => touches(x.screens)),
    /** 這張卡負責實作的資料（model 模組），由 dataNeeds.works 指定 */
    modelData: po.dataNeeds.filter((d) => d.works?.includes(w.id)),
  };
}

const CMP_NO = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const cmpNo = (n: number) => CMP_NO[n - 1] ?? String(n);

/** 資料組成圖：左邊資料來源（含欄位）、中間 model 記住與整理什麼、右邊畫面拿到的資料 */
export function compositionHtml(plan: Plan, c: PoComposition, opts: { inline: Inline; print: boolean }): string {
  const { p, chip } = htmlCtx(plan, opts);
  const fields = (list: string[]) => list.map(x => '<code>' + esc(x) + '</code>').join(' ');
  const src = c.sources.map((x, i) => '<li class="cmp-src k-' + x.kind + '"><div class="cmp-head"><span class="cmp-no">' + cmpNo(i + 1) + '</span><b>' + esc(x.name) + '</b>' +
    (x.writes ? '<span class="cmp-w">會寫回</span>' : '') + '</div><div class="cmp-meta">' + esc(COMPOSITION_LABEL[x.kind]) +
    (x.from ? '：' + p(x.from) : '') + (x.apis?.length ? ' ' + x.apis.map(a => chip(a)).join(' ') : '') + '</div>' +
    (opts.print ? '<div class="cmp-fields">' + fields(x.fields) + '</div>' :
      '<details class="cmp-fields"><summary>欄位（' + x.fields.length + '）</summary>' + fields(x.fields) + '</details>') + '</li>').join('');
  const group = (title: string, list: string[]) => list.length ? '<p class="cmp-lab">' + title + '</p><ul>' + list.map(x => '<li>' + p(x) + '</li>').join('') + '</ul>' : '';
  const out = c.outputs.map(o => '<li class="cmp-out"><b>' + esc(o.name) + '</b><div class="cmp-meta">來自 ' + o.from.map(cmpNo).join('') + '</div></li>').join('');
  const kinds = [...new Set(c.sources.map(x => x.kind))];
  return '<figure class="cmp" data-card-composition="' + esc(c.work) + '"><div class="cmp-grid">' +
    '<div class="cmp-col"><p class="cmp-title">資料來源</p><ol>' + src + '</ol></div><div class="cmp-arrow" aria-hidden="true">→</div>' +
    '<div class="cmp-col cmp-model"><p class="cmp-title">' + esc(c.model) + '</p>' + group('記住的選取', c.keeps) + group('清空時機', c.clears) + group('整理', c.derives) + '</div>' +
    '<div class="cmp-arrow" aria-hidden="true">→</div><div class="cmp-col"><p class="cmp-title">畫面拿到的</p><ul>' + out + '</ul></div></div>' +
    '<figcaption>' + kinds.map(k => '<span class="cmp-key k-' + k + '">' + esc(COMPOSITION_LABEL[k]) + '</span>').join('') +
    (c.note ? '<span class="cmp-note">' + p(c.note) + '</span>' : '') + '</figcaption></figure>';
}

export function compositionMarkdown(plan: Plan, c: PoComposition, planHref = ''): string[] {
  const api = (id: string) => `[API ${id}](${planHref}#api-${id.slice(1)})`;
  const out = ['#### 資料組成', '', '**' + c.model + '**' + (c.note ? '　' + c.note : ''), '', '資料來源：', ''];
  c.sources.forEach((x, i) => {
    out.push(`${i + 1}. **${x.name}**：${COMPOSITION_LABEL[x.kind]}${x.from ? '，' + x.from : ''}${x.apis?.length ? '，' + x.apis.map(api).join('、') : ''}${x.writes ? '，會寫回' : ''}`);
    let line = '';
    for (const fld of x.fields.map(v => '`' + v + '`')) {
      if (line && (line + '、' + fld).length > 100) { out.push('   - 欄位：' + line); line = fld; }
      else line = line ? line + '、' + fld : fld;
    }
    if (line) out.push('   - 欄位：' + line);
  });
  out.push('');
  for (const [title, list] of [['記住的選取', c.keeps], ['清空時機', c.clears], ['整理', c.derives]] as const)
    if (list.length) out.push(title + '：', '', ...list.map(x => '- ' + x), '');
  out.push(...mdTable(['畫面拿到的', '來自'], c.outputs.map(o => [o.name, o.from.map(n => '來源 ' + n).join('、')])), '');
  return out;
}

/** model 卡的「model 規格」：資料組成、負責的資料、介面定義與每個欄位在本卡的來源 */
export function workModelHtml(plan: Plan, w: Work, opts: { inline: Inline; print: boolean }): string {
  const po = plan.po;
  if (!po) return '';
  const comp = po.compositions?.find(c => c.work === w.id);
  const compHtml = comp ? '<h4>資料組成</h4>' + compositionHtml(plan, comp, opts) : '';
  const data = po.dataNeeds.filter(d => d.works?.includes(w.id));
  if (!data.length) return compHtml;
  const { workName, typeText } = lookup(plan);
  const { p, chip, entRef } = htmlCtx(plan, opts);
  const dataTable = '<table class="work-model-data"><thead><tr><th>資料</th><th>取得時機</th><th>更新與失效</th><th>取不到時</th><th>用到的 model</th></tr></thead><tbody>' +
    data.map(d => '<tr><td>' + link('#po-model', '<b>' + esc(d.name) + '</b>') + '<div class="sub">' + p(d.meaning) + '</div></td><td>' +
      d.timing.map(t => FETCH_LABEL[t]).join('、') + '</td><td>' + p(d.refresh) + '</td><td>' + p(d.onError) + '</td><td>' +
      d.entities.map(entRef).join('') + '</td></tr>').join('') + '</tbody></table>';
  const source = (field: PoField, ref: string) => {
    const rows = fieldSources(plan, field, ref);
    const mine = rows.filter(r => r.works.includes(w.id));
    return (mine.length ? mine : rows).map(r => {
      const owner = mine.length || !r.works.length ? '' : r.works.map(id => link('#' + id, esc(id + ' ' + workName(id)))).join('、') + ' · ';
      return owner + (r.kind === 'mapped' ? chip(r.api, false) + ' <code>' + esc(r.path) + '</code>' :
        r.kind === 'candidate' ? '候選 ' + chip(r.api, false) + ' · 待確認' :
        r.kind === 'local' ? link(r.evidence.href, esc(r.evidence.label)) : '<span class="warn">待確認</span>') +
        (r.questions?.length ? ' · ' + r.questions.map(id => link('#' + id, esc(id))).join('、') : '');
    }).join('<br>');
  };
  const fieldRow = (e: PoEntity, f: PoField, cond = '') => '<tr><td><code>' + esc(f.code) + '</code> ' + esc(f.name) +
    (cond ? '<div class="sub">只有 ' + esc(cond) + ' 時</div>' : '') + (f.note ? '<div class="sub">' + p(f.note) + '</div>' : '') +
    '</td><td><code>' + esc(typeText(f.type)) + '</code></td><td>' + (f.required ? '必填' : '選填') + '</td><td>' + (f.missing ? p(f.missing) : '—') +
    '</td><td>' + source(f, e.id + '.' + f.code) + '</td></tr>';
  const models = workModels(plan, data).map(e => '<article class="work-model" data-card-model="' + esc(e.id) + '"><h5>' +
    link('#po-' + e.id, '<code>' + esc(e.code) + '</code> ' + esc(e.name)) + '</h5><p class="sub">' + p(e.description) + '</p>' +
    '<pre><code>' + esc(tsInterface(plan, e)) + '</code></pre>' +
    (e.kind === 'entity' ? '<table><thead><tr><th>欄位</th><th>型別</th><th>必填</th><th>缺值處理</th><th>本卡來源</th></tr></thead><tbody>' +
      (e.fields ?? []).map(f => fieldRow(e, f)).join('') + (e.variants ?? []).flatMap(v => v.fields.map(f => fieldRow(e, f, v.when))).join('') + '</tbody></table>' :
      '<p>' + (e.values ?? []).map(v => '<code>' + esc(v.code) + '</code> ' + esc(v.name)).join('、') + '</p>') + '</article>').join('');
  return compHtml + '<h4>本卡負責的資料</h4>' + dataTable + '<h4>model 介面與欄位</h4>' + models;
}

export function workModelMarkdown(plan: Plan, w: Work, planHref = ''): string[] {
  const po = plan.po;
  if (!po) return [];
  const comp = po.compositions?.find(c => c.work === w.id);
  const compMd = comp ? compositionMarkdown(plan, comp, planHref) : [];
  const data = po.dataNeeds.filter(d => d.works?.includes(w.id));
  if (!data.length) return compMd;
  const { byId, typeText, workName } = lookup(plan);
  const out = [...compMd, '#### model 規格', '', ...mdTable(['資料', '取得時機', '更新與失效', '取不到時', '用到的 model'],
    data.map(d => [d.name + '：' + d.meaning, d.timing.map(t => FETCH_LABEL[t]).join('、'), d.refresh, d.onError, d.entities.map(id => byId.get(id)?.code ?? id).join('、')]))];
  for (const e of workModels(plan, data)) {
    out.push('**`' + e.code + '` ' + e.name + '**　' + e.description, '', '```ts', tsInterface(plan, e), '```', '');
    if (e.kind !== 'entity') continue;
    const row = (f: PoField, cond = '') => {
      const rows = fieldSources(plan, f, e.id + '.' + f.code);
      const mine = rows.filter(r => r.works.includes(w.id));
      const src = (mine.length ? mine : rows).map(r => (mine.length || !r.works.length ? '' : r.works.map(id => id + ' ' + workName(id)).join('、') + ' · ') +
        (r.kind === 'mapped' ? `[API ${r.api}](${planHref}#api-${r.api.slice(1)}) \`${r.path}\`` : r.kind === 'candidate' ? `候選 API ${r.api} · 待確認` :
          r.kind === 'local' ? r.evidence.label : '待確認')).join('<br>');
      return ['`' + f.code + '` ' + f.name + (cond ? '（只有 ' + cond + ' 時）' : ''), '`' + typeText(f.type) + '`', f.required ? '必填' : '選填', f.missing ?? '—', src];
    };
    out.push(...mdTable(['欄位', '型別', '必填', '缺值處理', '本卡來源'],
      [...(e.fields ?? []).map(f => row(f)), ...(e.variants ?? []).flatMap(v => v.fields.map(f => row(f, v.when)))]));
  }
  return out;
}

/** Stage membership can prove a card association. A screen match alone is shared context. */
export function projectWorkPo(plan: Plan, work: Work) {
  const scope = workPoScope(plan, work);
  if (reviewVersion(plan)) {
    const scenarios = plan.po!.scenarios.filter(c => scenarioWorks(plan, c.id).includes(work.id));
    return { ...scope, scenarios, owned: scenarios, shared: [] };
  }
  const cases = plan.po!.scenarios.map(scenario => {
    const stages = plan.po!.stages.filter(stage => stage.scenarios.includes(scenario.id));
    const owners = new Set(stages.flatMap(stage => stage.works));
    const coverage = stages.map(stage => stageCoverage(stage, scenario, plan.works).state);
    const exclusive = owners.size === 1 && coverage.every(state => state === 'covered');
    return { scenario, owners, exclusive, conflict: coverage.includes('conflict') };
  });
  const owned = cases.filter(c => c.exclusive && c.owners.has(work.id)).map(c => c.scenario);
  const shared = cases.filter(c => !c.exclusive && !c.conflict &&
    (!c.owners.size || c.owners.has(work.id)) &&
    (scope.scenarios.includes(c.scenario) || (c.owners.has(work.id) && (!work.screens?.length || !c.scenario.screens.length)))
  ).map(c => c.scenario);
  return { ...scope, scenarios: [...owned, ...shared], owned, shared };
}

export function workPoSections(plan: Plan, work: Work, scope: ReturnType<typeof projectWorkPo>, opts: { inline: Inline; print: boolean }) {
  const ctx = htmlCtx(plan, opts);
  const modern = workCardPresentation(plan);
  const { screenName } = lookup(plan);
  const flows = scope.flows.map(f => {
    // Also provides a readable, printable equivalent for long labels and interactive SVG actions.
    const steps = f.steps.map(step => '<li><b>'+ACTOR_LABEL[step.from]+' → '+ACTOR_LABEL[step.to]+'</b> '+
      ctx.p(step.text)+' '+(step.apis ?? []).map(id => ctx.chip(id)).join(' ')+'</li>').join('');
    return '<article data-card-flow="'+esc(f.id)+'">'+ctx.flow(f,false,'h5',work.id)+
      (modern ? reportFold('流程步驟','<ol>'+steps+'</ol>',{kind:'flow-steps',meta:'（'+f.steps.length+' 筆）',open:opts.print}) :
        foldGroup('流程步驟（'+f.steps.length+' 筆）','<ol>'+steps+'</ol>',opts.print))+'</article>';
  }).join('');
  const logic = scope.logic.map(l => '<div data-card-logic="'+esc(l.id)+'">'+ctx.logic(l,false,'h5',work.id)+'</div>').join('');
  const group = (label: string, count: number, body: string) => count ? '<h4>'+label+' <small>'+count+' 筆</small></h4>'+body : '';
  const notes = scope.notes.map(n => '<div class="card-port-note">'+(modern ? reportStatus(PORT_LABEL[n.port]+' · '+NOTE_KIND_LABEL[n.kind],'neutral') : '<span>'+PORT_LABEL[n.port]+' · '+NOTE_KIND_LABEL[n.kind]+'</span>')+'<div><b>'+
    (n.works?.length ? '適用本卡' : n.screens?.length ? esc(n.screens.map(screenName).join('、'))+'（畫面共用）' : '此端共用')+'</b><div>'+ctx.p(n.text)+'</div></div></div>').join('');
  const cases = scope.owned.map(c => '<tr data-card-case="'+esc(c.id)+'"><td>'+link('#po-'+c.id,esc(c.name))+
    ' · '+SCENARIO_KIND_LABEL[c.kind]+'</td><td>'+ctx.p(c.data)+'</td><td>'+ctx.p(c.expect)+'</td></tr>').join('');
  const caseTable = modern && scope.owned.length ? reportFold('測試情境',workTable('工作卡測試情境',['情境','準備的資料','預期看到'],scope.owned.map(c=>[
      link('#po-'+c.id,esc(c.name))+'<div>'+reportStatus(SCENARIO_KIND_LABEL[c.kind],'neutral')+'</div>',ctx.p(c.data),ctx.p(c.expect),
    ]),{rowAttrs:i=>({'data-card-case':scope.owned[i].id,id:'card-'+work.id+'-'+scope.owned[i].id})}),{kind:'test-cases',meta:'（'+scope.owned.length+' 筆）',open:opts.print}) :
    group('測試情境',scope.owned.length,cases ? '<table><thead><tr><th>情境</th><th>準備的資料</th><th>預期看到</th></tr></thead><tbody>'+cases+'</tbody></table>' : '');
  const rules = scope.rules.map(r => reportReference({kind:'plan',id:r.id,title:r.title},'title')).join('、');
  return {
    process: (reviewVersion(plan) && rules ? '<h4>共用規則</h4><p>' + rules + '</p>' : '') + group('關鍵流程',scope.flows.length,flows)+group('邏輯',scope.logic.length,logic),
    notes: group('各端注意事項',scope.notes.length,notes ? '<div id="' + work.id + '-port-notes">' + notes + '</div>' : ''),
    tests: caseTable+
      (scope.shared.length ? '<h4>共用測試情境</h4><p>'+scope.shared.map(c => link('#po-'+c.id,esc(c.name))).join('、')+'</p>' : ''),
  };
}

/** 工作卡頁要加的 PO 資訊：做在哪一端、哪些畫面，以及這張卡要用的規格（摺疊；副本不帶 id，點「原處」回共用頁） */
export function poWorkHtml(plan: Plan, w: Work, opts: { inline: Inline; print: boolean }): string {
  if (!plan.po) return '';
  const { screenName } = lookup(plan);
  const { p, chip, entRef, rule, flow, logic, copyTable, note, open } = htmlCtx(plan, opts);
  const x = workPoScope(plan, w);
  const copies = partitionCopy(x.copy, w.ports ?? []);
  const box = (title: string, n: number, inner: string) => (n ? `${foldGroup(title+'（'+n+'）',inner,opts.print,{class:'pw'})}` : '');
  const dataRows = x.data
    .map((d) => `<tr><td>${link(`#po-${d.id}`, `<b>${esc(d.name)}</b>`)}<div class="sub">${p(d.meaning)}</div><div class="models">${d.entities.map(entRef).join('')}</div></td><td>${p(d.refresh)}</td><td>${p(d.onError)}</td></tr>`)
    .join('');
  const noteBlock = x.notes
    .map((n) => `<div class="pw-note"><span class="port ${n.port}">${PORT_LABEL[n.port]}</span><span class="sub">${n.screens?.length ? n.screens.map((id) => esc(screenName(id))).join('、') : '整頁通用'}</span>${note(n)}</div>`)
    .join('');
  const scenarioRows = x.scenarios
    .map((c) => `<tr><td>${link(`#po-${c.id}`, `<b>${esc(c.name)}</b>`)}<div><span class="tag k">${SCENARIO_KIND_LABEL[c.kind]}</span></div></td><td>${p(c.data)}</td><td>${p(c.expect)}</td></tr>`)
    .join('');
  return `<div class="po po-work"><p><b>做在：</b>${(w.ports ?? []).map((pt) => `<span class="port ${pt}">${PORT_LABEL[pt]}</span>`).join('')}${
    x.screens.length ? `　<b>畫面：</b>${x.screens.map((sc) => `${link(`#po-${sc.id}`, esc(sc.name), {'class': 'chip'})}`).join('')}` : ''
  }</p>
${box('規則與負責端', x.rules.length, x.rules.map((r) => rule(r, false)).join(''))}
${box('關鍵流程', x.flows.length, x.flows.map((f) => flow(f, false, 'h4')).join(''))}
${box('邏輯', x.logic.length, x.logic.map((l) => logic(l, false, 'h4')).join(''))}
${box(R.workCopy, copies.main.length, copyTable(copies.main, w))}
${copies.reused.length ? foldGroup(copyReferenceTitle(copies.reused.length, !copies.main.length), copyTable(copies.reused, w, 'reuse'), opts.print, {class:'copy-reference'}) : ''}
${box('資料與 API', x.data.length + x.apis.length, `${x.apis.length ? `<p><b>會用到的 API：</b>${x.apis.map((id) => chip(id)).join('')}</p>` : ''}${dataRows ? `<table><thead><tr><th>資料</th><th>更新與失效</th><th>取不到時</th></tr></thead><tbody>${dataRows}</tbody></table>` : ''}`)}
${box('各端注意事項', x.notes.length, noteBlock)}
${box('測試情境', x.scenarios.length, `<table class="cases"><thead><tr><th>情境</th><th>準備的資料</th><th>預期看到</th></tr></thead><tbody>${scenarioRows}</tbody></table>`)}</div>`;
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
  const tools = dialogTool('po-api-body','全部展開',{'data-fold':'open'})+dialogTool('po-api-body','全部收合',{'data-fold':'close'});
  const title = '<b id="po-api-title"></b><div class="sub"><code id="po-api-path"></code></div>';
  const body = '<div class="acts">'+tools+'<a id="po-api-open" hidden target="_blank" rel="noopener noreferrer">開啟原文件</a></div><div class="hint" id="po-api-meta"></div><div id="po-api-body" class="snap"></div><div id="po-api-none" class="none"></div>';
  const toolbar = dialogTool('TREE','展開',{'data-jt':'open'})+dialogTool('TREE','收合',{'data-jt':'close'})+dialogTool('TREE','看原文',{'data-jt':'raw','aria-pressed':'false'});
  return dialog('po-api-dlg',title,body,{'aria-labelledby':'po-api-title'},{id:'po-api-close'})+
    `<script>(${apiDialogScript.toString()})(${data}, ${parseLooseJson.toString()}, ${jsonTreeHtml.toString()}, ${JSON.stringify(toolbar)});</script>`;
}

/** 寬鬆解析文件裡的 JSON 範例：容許 // 與 /* *\/ 註解、結尾多的逗號；不是 JSON 回 undefined。在瀏覽器也會執行，不能用外部變數。 */
export function parseLooseJson(text: string): unknown {
  const t = text.trim();
  if (!/^[[{]/.test(t)) return undefined;
  const tries = [t];
  let out = '';
  let inStr = false;
  for (let i = 0; i < t.length; i += 1) {
    const c = t[i];
    if (inStr) {
      out += c;
      if (c === '\\') {
        out += t[i + 1] ?? '';
        i += 1;
      } else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
    } else if (c === '/' && t[i + 1] === '/') {
      while (i < t.length && t[i] !== '\n') i += 1;
      out += '\n';
    } else if (c === '/' && t[i + 1] === '*') {
      i += 2;
      while (i < t.length && !(t[i] === '*' && t[i + 1] === '/')) i += 1;
      i += 1;
    } else out += c;
  }
  tries.push(out.replace(/,(\s*[}\]])/g, '$1'));
  for (const x of tries) {
    try {
      return JSON.parse(x) as unknown;
    } catch {
      /* 換下一種 */
    }
  }
  return undefined;
}

/** JSON 值畫成可展開收合的樹（HTML）。前兩層預設展開。在瀏覽器也會執行，不能用外部變數。 */
export function jsonTreeHtml(value: unknown, key?: string | number, depth = 0): string {
  const e = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const k = key === undefined ? '' : typeof key === 'number' ? `<span class="ji">${key}</span>: ` : `<span class="jk">"${e(key)}"</span>: `;
  if (value !== null && typeof value === 'object') {
    const arr = Array.isArray(value);
    const entries: [string | number, unknown][] = arr ? (value as unknown[]).map((v, i) => [i, v]) : Object.entries(value as Record<string, unknown>);
    const [o, c] = arr ? ['[', ']'] : ['{', '}'];
    if (!entries.length) return `<div class="jl">${k}<span class="jb">${o}${c}</span></div>`;
    const count = `<span class="jc">${entries.length} ${arr ? '項' : '個欄位'}</span>`;
    return `<details class="jn"${depth < 2 ? ' open' : ''}><summary>${k}<span class="jb">${o}</span>${count}</summary><div class="jch">${entries.map(([ck, cv]) => jsonTreeHtml(cv, ck, depth + 1)).join('')}</div><span class="jb">${c}</span></details>`;
  }
  const type = value === null ? 'null' : typeof value;
  const text = typeof value === 'string' ? `"${e(value)}"` : e(String(value));
  return `<div class="jl">${k}<span class="jv ${type}">${text}</span></div>`;
}

/** 在瀏覽器執行：點 [data-api] 開彈窗；各端注意事項的分類篩選 */
function apiDialogScript(
  APIS: Record<string, { id: string; name: string; path: string; spec: string | null; snap: { html: string; capturedAt: string; sourceVersion: string } | null; stale: boolean }>,
  looseJson: (text: string) => unknown,
  jsonTree: (value: unknown) => string,
  toolbar: string,
): void {
  const dlg = document.getElementById('po-api-dlg') as HTMLDialogElement | null;
  if (!dlg) return;
  /** 標題分段：每個標題和它下面的內容收進一個可摺疊的區塊；JSON 範例換成可展開的樹 */
  const foldSource = (source: string) => {
    // A balanced multiline example may still be invalid JSON. Fold original lines;
    // never infer values, fix syntax, or feed display-only groups into contract checks.
    if (!/^\s*[[{]/.test(source)) return null;
    const tree = document.createElement('div');
    const stack: { parent: HTMLElement; close: string }[] = [];
    let parent: HTMLElement = tree;
    for (const line of source.trim().split(/\r?\n/)) {
      const start = line.match(/^\s*(?:"[^"]+"\s*:\s*)?([[{])\s*(?:\/\/.*)?$/);
      if (start) {
        const group = document.createElement('details');
        group.className = 'jn';
        group.open = stack.length < 2;
        const summary = document.createElement('summary');
        summary.textContent = line.trimStart();
        const inside = document.createElement('div');
        inside.className = 'jch';
        parent.append(group);
        group.append(summary,inside);
        stack.push({parent, close:start[1]==='{'?'}':']'});
        parent = inside;
        continue;
      }
      const value = document.createElement('div');
      value.textContent = line.trimStart();
      parent.append(value);
      const end = line.match(/^\s*([}\]])\s*,?\s*(?:\/\/.*)?$/);
      if (end) {
        const group = stack.pop();
        if (!group || group.close !== end[1]) return null;
        parent = group.parent;
      }
    }
    return stack.length || !tree.querySelector('details') ? null : tree;
  };
  const enhance = (root: HTMLElement) => {
    root.querySelectorAll('pre').forEach((pre,index) => {
      const value = looseJson(pre.textContent ?? '');
      const original = value === undefined ? foldSource(pre.textContent ?? '') : null;
      if (!original && (value === null || typeof value !== 'object')) return;
      const box = document.createElement('div');
      box.className = 'jtree';
      const id = 'api-tree-'+index;
      box.innerHTML = '<div class="jbar">'+toolbar.replaceAll('TREE',id)+'</div><div id="'+id+'"><div class="jt">'+(original ? '' : jsonTree(value))+'</div></div>';
      if (original) box.querySelector('.jt')!.append(original);
      pre.replaceWith(box);
      box.lastElementChild!.appendChild(pre);
      pre.hidden = true;
    });
    // Some documents use key/value rows instead of section headings.
    // Move the original nodes so examples and annotations survive even when JSON parsing fails.
    const payload = /^(?:request|response|請求|回應|请求|响应)(?:\s*(?:body|params|parameters|headers?|example|範例|示例|參數|參數說明))?\s*[:：]?$/i;
    for (const row of root.querySelectorAll('tr')) {
      const [label, value] = Array.from(row.cells);
      if (row.cells.length !== 2 || label.rowSpan !== 1 || value.rowSpan !== 1 ||
          !payload.test(label.textContent?.trim() ?? '')) continue;
      const fold = document.createElement('details');
      fold.className = 'sec api-payload';
      fold.open = true;
      const summary = document.createElement('summary');
      summary.append(...label.childNodes);
      const content = document.createElement('div');
      content.className = 'sec-body';
      content.append(...value.childNodes);
      fold.append(summary, content);
      value.colSpan += label.colSpan;
      label.remove();
      value.append(fold);
    }
    const kids = [...root.childNodes];
    let current: HTMLElement | null = null;
    for (const node of kids) {
      const el = node as HTMLElement;
      const m = el.tagName ? /^H([1-6])$/.exec(el.tagName) : null;
      if (m || (el?.tagName === 'P' && payload.test(el.textContent?.trim() ?? ''))) {
        const det = document.createElement('details');
        det.className = m ? 'sec lv' + m[1] : 'sec api-payload';
        det.open = true;
        const sum = document.createElement('summary');
        sum.appendChild(el.cloneNode(true));
        det.appendChild(sum);
        root.insertBefore(det, el);
        el.remove();
        current = document.createElement('div');
        current.className = 'sec-body';
        det.appendChild(current);
      } else if (current) current.appendChild(node);
    }
  };
  dlg.addEventListener('click', (ev) => {
    const b = (ev.target as Element | null)?.closest?.('button[data-fold],button[data-jt]');
    if (!b) return;
    const fold = b.getAttribute('data-fold');
    if (fold) dlg.querySelectorAll<HTMLDetailsElement>('#po-api-body details').forEach((d) => (d.open = fold === 'open'));
    const jt = b.getAttribute('data-jt');
    const box = b.closest('.jtree');
    if (jt && box) {
      if (jt === 'raw') {
        const pre = box.querySelector('pre') as HTMLElement;
        const tree = box.querySelector('.jt') as HTMLElement;
        pre.hidden = !pre.hidden;
        tree.hidden = !pre.hidden;
        b.setAttribute('aria-pressed',String(!pre.hidden));
        b.textContent = pre.hidden ? '看原文' : '看樹狀';
      } else box.querySelectorAll<HTMLDetailsElement>('details.jn').forEach((d) => (d.open = jt === 'open'));
    }
  });
  const body = document.getElementById('po-api-body') as HTMLElement;
  const meta = document.getElementById('po-api-meta') as HTMLElement;
  const none = document.getElementById('po-api-none') as HTMLElement;
  const link = document.getElementById('po-api-open') as HTMLAnchorElement;
  for (const graphic of document.querySelectorAll<SVGElement>('svg [data-api]')) {
    graphic.setAttribute('tabindex','0');
    graphic.setAttribute('role','button');
    graphic.setAttribute('aria-haspopup','dialog');
    graphic.setAttribute('aria-controls',dlg.id);
    graphic.addEventListener('keydown',event=>{
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      graphic.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
    });
  }
  document.addEventListener('click', (ev) => {
    const target = ev.target as Element | null;
    const t = target?.closest?.('[data-api]');
    if (t) {
      const a = APIS[t.getAttribute('data-api') ?? ''];
      if (!a) return;
      ev.preventDefault();
      (document.getElementById('po-api-title') as HTMLElement).textContent = `${a.id} ${a.name}`;
      (document.getElementById('po-api-path') as HTMLElement).textContent = a.path;
      link.hidden = !a.spec;
      if (a.spec) link.href = a.spec;
      if (a.snap) {
        body.innerHTML = a.snap.html;
        enhance(body);
        body.hidden = false;
        none.hidden = true;
        meta.hidden = false;
        const days = Math.floor((Date.now() - Date.parse(a.snap.capturedAt)) / 86_400_000);
        meta.textContent = `快照：擷取於 ${a.snap.capturedAt.slice(0, 16).replace('T', ' ')}｜原文件第 ${a.snap.sourceVersion} 版。${days >= 7 ? `已經 ${days} 天沒更新，後端可能改過；` : ''}最新內容以原文件為準。`;
        meta.classList.toggle('old', days >= 7);
      } else {
        body.hidden = true;
        body.innerHTML = '';
        meta.hidden = true;
        none.hidden = false;
        none.textContent = !a.spec ? '這支 API 還沒有後端文件連結。' : a.stale ? '後端文件連結換了，舊快照已不適用，要重新擷取；可以先用右上角開啟原文件。' : '還沒擷取快照；可以先用右上角開啟原文件。';
      }
      t.setAttribute('aria-expanded','true');
      dlg.addEventListener('close',()=>{t.setAttribute('aria-expanded','false');(t as HTMLElement).focus({preventScroll:true});},{once:true});
      for (const tool of dlg.querySelectorAll<HTMLButtonElement>('[data-fold]')) {
        tool.hidden = !body.querySelector('details');
      }
      dlg.showModal();
      body.scrollTop = 0;
      return;
    }
    const f = target?.closest?.('.po .filter button');
    if (f) {
      const box = f.parentElement as HTMLElement;
      box.querySelectorAll('button').forEach(b=>{b.classList.toggle('on',b===f); b.setAttribute('aria-pressed',String(b===f));});
      const k = f.getAttribute('data-kind');
      box.parentElement?.querySelectorAll<HTMLElement>('.note').forEach((n) => {
        n.hidden = k !== 'all' && n.getAttribute('data-kind') !== k;
      });
      const rows = box.parentElement?.querySelectorAll<HTMLTableRowElement>('.notes tbody tr') ?? [];
      for (const row of rows) row.hidden = !row.querySelector('.note:not([hidden])');
      const empty = box.parentElement?.querySelector<HTMLElement>('.filter-empty');
      if(empty) empty.hidden = [...rows].some(row=>!row.hidden);
    }
  });
  (document.getElementById('po-api-close') as HTMLElement).addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (ev) => {
    if (ev.target === dlg) dlg.close();
  });
}

/** ER 圖與時序圖的樣式：HTML 和單獨輸出的 SVG 共用 */
const DIAGRAM_CSS = `svg .rel{fill:none;stroke:var(--muted);stroke-width:1.5}svg .mk{fill:none;stroke:var(--ink);stroke-width:1.6}
svg.po-er .box{fill:var(--paper);stroke:var(--line)}svg.po-er .head{fill:var(--soft)}
svg.po-er .nm{font-weight:var(--bold);font-size:14.5px;fill:var(--ink)}svg.po-er .cd{font:var(--small) ui-monospace,Menlo,monospace;fill:var(--muted)}
svg.po-er .f{font:var(--small) ui-monospace,Menlo,monospace;fill:var(--ink)}svg.po-er .t{font:var(--small) ui-monospace,Menlo,monospace;fill:var(--muted)}
svg.po-er .sep{stroke:var(--soft)}svg.po-er .req{fill:var(--ink)}svg.po-er .opt{fill:var(--paper);stroke:var(--muted);stroke-width:1.5}
svg.po-er .band{fill:var(--line)}svg.po-er .bandt{font-size:var(--small);fill:var(--act)}
svg.po-er .src{font-size:var(--small);fill:var(--muted);cursor:pointer;text-decoration:underline}
svg.po-er .pill{fill:var(--paper);stroke:var(--line)}svg.po-er .rl{font-size:var(--small);fill:var(--muted)}
svg.po-seq .actor{fill:var(--soft);stroke:var(--line)}svg.po-seq .an{font-size:var(--small);font-weight:var(--bold)}svg.po-seq .life{stroke:var(--line);stroke-dasharray:4 4}
svg.po-seq .msg{stroke:var(--muted);stroke-width:1.4}svg.po-seq .msg.back{stroke-dasharray:5 3}svg.po-seq .mt{font-size:var(--small);fill:var(--ink)}
svg .apichip{cursor:pointer}svg .apichip rect{fill:var(--soft);stroke:var(--line)}svg .apichip text{font:var(--small) ui-monospace,Menlo,monospace;fill:var(--muted)}`;

export const PO_CSS = `
.po-work details.pw{border:1px solid var(--line,var(--line));border-radius:8px;margin:var(--s2) 0;padding:0 var(--s3)}.po-work details.pw>summary{cursor:pointer;padding:var(--s2) 0;font-weight:var(--medium)}.po-work .pw-body{padding:0 0 var(--s2)}.po-work a.chip{text-decoration:none}.po .home{font-size:var(--small);font-weight:var(--normal);margin-left:var(--s1)}.po-work .pw-note{display:grid;grid-template-columns:auto auto 1fr;gap:var(--s1);align-items:start;margin:var(--s1) 0}.po-work .pw-note .note{margin:0}
.po{--blue:var(--muted);--err:var(--act)}
.cmp{margin:var(--s2) 0 var(--s4)}.cmp-grid{display:grid;grid-template-columns:minmax(0,1.25fr) auto minmax(0,1fr) auto minmax(0,.85fr);gap:var(--s2);align-items:stretch}.cmp-col{min-width:0}.cmp-col>ol,.cmp-col>ul{list-style:none;margin:0;padding:0;display:grid;gap:var(--s2)}.cmp-title{margin:0 0 var(--s2);font-size:var(--small);color:var(--muted)}.cmp-arrow{align-self:center;color:var(--muted);font-size:1.25em}
.cmp-src,.cmp-out{border:1px solid var(--line);border-radius:8px;padding:var(--s2) var(--s3);overflow-wrap:anywhere}.cmp-src.k-api{border-left:4px solid var(--accent)}.cmp-src.k-passed{border-style:dashed;border-left:4px dashed var(--muted)}.cmp-src.k-local,.cmp-src.k-platform{background:var(--soft)}
.cmp-head{display:flex;gap:var(--s1);align-items:baseline;flex-wrap:wrap}.cmp-no{color:var(--muted)}.cmp-w{font-size:var(--small);color:var(--act);border:1px solid var(--line);border-radius:6px;padding:0 var(--s1)}.cmp-meta{font-size:var(--small);color:var(--muted);margin-top:var(--s1)}.cmp-meta .api-chip{white-space:nowrap}
.cmp details.cmp-fields{margin:var(--s1) 0 0;padding:0;border:0;background:none}.cmp details.cmp-fields>summary{padding:0;font-size:var(--small);font-weight:var(--normal);border:0;margin:0}.cmp .cmp-fields code{display:inline-block;font-size:var(--small);margin:var(--s1) var(--s1) 0 0}
.cmp-model{border:1px solid var(--ink);border-radius:10px;padding:var(--s2) var(--s3)}.cmp-model .cmp-title{color:var(--ink);font-weight:var(--medium);font-size:inherit}.cmp-model .cmp-lab{margin:var(--s2) 0 var(--s1);font-size:var(--small);color:var(--muted)}.cmp-model ul{margin:0;padding-left:var(--s4)}
.cmp figcaption{display:flex;flex-wrap:wrap;gap:var(--s2) var(--s3);margin-top:var(--s2)}.cmp-key::before{content:'';display:inline-block;width:1.4em;height:.8em;margin-right:var(--s1);border:1px solid var(--line);border-radius:3px;vertical-align:middle}.cmp-key.k-api::before{border-left:4px solid var(--accent)}.cmp-key.k-passed::before{border-style:dashed;border-left:4px dashed var(--muted)}.cmp-key.k-local::before,.cmp-key.k-platform::before{background:var(--soft)}.cmp-note{flex-basis:100%}
@media (max-width:760px){.cmp-grid{grid-template-columns:minmax(0,1fr)}.cmp-arrow{transform:rotate(90deg);justify-self:center}}
.po .sub{color:var(--muted);font-size:var(--small)}.po .warn{color:var(--warn)}
.po .lbl{font-size:var(--small);color:var(--muted);font-weight:var(--medium);margin:var(--s2) 0 var(--s1)}
.po .zh{color:var(--muted);font-size:var(--small);margin-left:var(--s1)}
.po code.big{font-size:var(--small);font-weight:var(--medium)}
.po .chip{display:inline-block;font-size:var(--small);background:var(--soft);border:1px solid var(--line);border-radius:999px;padding:0 var(--s2);margin:var(--s1) var(--s1) var(--s1) 0;white-space:nowrap}
.po .pmark{font-size:var(--small);border-radius:4px;padding:var(--s1) var(--s1);margin-right:var(--s1);background:var(--soft)}.po .pmark.done{background:var(--line);color:var(--ok)}.po .pmark.open{background:var(--soft);color:var(--act)}.po .pmark.suggest{background:var(--soft);color:var(--blue)}
.po .tag{display:inline-block;font-size:var(--small);border-radius:4px;padding:0 var(--s1);margin-right:var(--s1);background:var(--soft);color:var(--blue);white-space:nowrap}
.po .tag.special{background:var(--soft);color:var(--act)}.po .tag.diff{background:var(--soft);color:var(--ask)}.po .tag.reuse{background:var(--line);color:var(--ok)}.po .tag.risk{background:var(--soft);color:var(--act)}.po .tag.k{background:var(--soft);color:var(--muted)}.po .tag.gap{background:var(--soft);color:var(--err);border:1px solid var(--line)}
.po .owner{font-size:var(--small);border-radius:999px;padding:var(--s1) var(--s2);font-weight:var(--medium)}.po .owner.fe{background:var(--line);color:var(--ok)}.po .owner.be{background:var(--soft);color:var(--blue)}.po .owner.both{background:var(--soft);color:var(--ask)}
.po .own{display:inline-block;font-size:var(--small);font-weight:var(--normal);color:var(--ask);background:var(--soft);border-radius:10px;padding:var(--s1) var(--s2);margin-left:var(--s1)}
.po .work{font-size:var(--small);font-weight:var(--medium)}.po .work.build{color:var(--accent)}.po .work.verify{color:var(--blue)}.po .work.none{color:var(--muted)}
.po .port{display:inline-block;font-size:var(--small);border-radius:4px;padding:0 var(--s1);margin:var(--s1) var(--s1) var(--s1) 0}.po .port.web{background:var(--line);color:var(--ok)}.po .port.app{background:var(--soft);color:var(--blue)}
.po .cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:var(--s3)}.po .pcard{border:1px solid var(--line);border-radius:8px;padding:var(--s3) var(--s3)}.po .pcard .ch{margin-bottom:var(--s1)}
.po table.narrow{width:auto;min-width:min(560px,100%)}
.po tr.v td{background:var(--soft)}.po tr.vh td{background:var(--line);font-size:var(--small);color:var(--act)}
.po .scroll{overflow:auto;border:1px solid var(--line);border-radius:8px;padding:var(--s2);background:var(--soft)}
.po .howto{background:var(--soft);border:1px solid var(--line);border-radius:8px;padding:var(--s1) var(--s4) var(--s2);margin-bottom:var(--s3)}.po .howto summary{font-weight:var(--medium)}.po .howto li{margin:var(--s1) 0}
.po .dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin:0 var(--s1) 0 var(--s1);vertical-align:1px}.po .dot.req{background:var(--ink)}.po .dot.opt{border:1.5px solid var(--muted)}
.po .models{margin-top:var(--s1)}.po .models .zh{margin-right:var(--s2)}
.po .rules{display:grid;gap:var(--s4)}.po .rule{border:1px solid var(--line);border-radius:10px;padding:var(--s3) var(--s4)}
.po .rule header{display:flex;justify-content:space-between;align-items:center;gap:var(--s2);flex-wrap:wrap;font-size:var(--body);margin-bottom:var(--s2)}
.po .stmt{background:var(--soft);border-left:3px solid var(--accent);padding:var(--s2) var(--s3);border-radius:0 6px 6px 0}
.po table.decision,.po table.extable{width:auto;min-width:min(480px,100%);margin-top:var(--s2)}.po table.decision th{background:var(--soft)}
.po .field-basis{margin-top:var(--s2)}.po .field-basis .lbl{display:inline;margin-right:var(--s2)}.po .fref{display:inline-block;margin:var(--s1) var(--s3) var(--s1) 0}
.po .logic{border:1px solid var(--line);border-radius:10px;padding:var(--s1) var(--s4) var(--s3);margin-bottom:var(--s4)}
.po .io{display:grid;grid-template-columns:1fr 1fr;gap:var(--s4);background:var(--soft);border-radius:8px;padding:var(--s1) var(--s3) var(--s2)}.po .io .fref{display:block}
.po ol.steps{padding-left:var(--s6);margin-top:0}.po ol.steps li{margin:var(--s1) 0}
.po pre{background:var(--ink);color:var(--soft);border-radius:8px;padding:var(--s3) var(--s4);font-size:var(--small);line-height:1.6;overflow:auto}
.po .filter{margin:var(--s1) 0 var(--s2)}.po .filter button{font:inherit;font-size:var(--small);border:1px solid var(--line);background:var(--paper);border-radius:999px;padding:var(--s1) var(--s3);margin-right:var(--s1);cursor:pointer}.po .filter button.on{background:var(--ink);color:var(--paper);border-color:var(--ink)}
.po table.notes td{width:45%}.po table.notes td:first-child{width:10%;white-space:nowrap}.po .note{display:flex;align-items:flex-start;gap:var(--s1);margin:0 0 var(--s2)}.po .note .tag{margin-top:var(--s1);flex:none;line-height:20px}.po .note[hidden]{display:none}
@media(min-width:801px){
  .po table.copy th:first-child{width:20%}
  .po table.copy th:nth-child(2){width:22%}
  .po table.copy th:nth-child(3){width:26%}
  .po table.copy th:first-child:nth-last-child(5){width:16%}
  .po table.copy th:nth-child(3):nth-last-child(3){width:22%}
}
.po table.copy .old{color:var(--muted);text-decoration:line-through}.po table.copy .to{color:var(--muted);font-size:var(--small)}.po table.copy .new{font-weight:var(--medium)}.po .chg{font-size:var(--small);border-radius:4px;padding:var(--s1) var(--s1);background:var(--soft)}.po .chg.change{background:var(--soft);color:var(--act)}.po .chg.new{background:var(--soft);color:var(--ok)}.po .pend{color:var(--err);font-size:var(--small)}
.po table.cases .no{width:28px;color:var(--muted);text-align:center}.po table.cases .ev{display:inline-block;margin:0 var(--s1) var(--s1) 0}
.po .gapline{font-size:var(--small)}
.po .stepper{display:flex;align-items:stretch;gap:var(--s2);overflow:auto}.po .step-arrow{align-self:center;font-size:var(--page);color:var(--muted)}
.po .stage-card{flex:1;min-width:260px;border:1px solid var(--line);border-radius:10px;padding:var(--s3) var(--s4)}.po .stage-card .sn{font-size:var(--small);color:var(--muted)}.po .stage-card .st{font-size:var(--body);font-weight:var(--bold);margin-bottom:var(--s1)}
.po .ev{font-size:var(--small);border-radius:999px;padding:var(--s1) var(--s2);font-weight:var(--medium);background:var(--soft)}.po .ev.mock{background:var(--soft);color:var(--act)}.po .ev.real{background:var(--line);color:var(--ok)}.po .ev.ui{background:var(--soft);color:var(--blue)}
.po .nc{color:var(--warn)}
.po .gaps li{display:flex;align-items:flex-start;gap:var(--s1);margin:var(--s2) 0}.po .gaps li .tag{flex:none;margin-top:var(--s1)}
.po-work{border:1px dashed var(--line);border-radius:8px;padding:var(--s1) var(--s3);margin:var(--s2) 0 var(--s3)}
button.api-chip{font-family:inherit;font-size:var(--small);line-height:1.4;color:var(--muted);background:var(--soft);border:1px solid var(--line);border-radius:999px;padding:var(--s1) var(--s2);margin:var(--s1) var(--s1) var(--s1) 0;cursor:pointer;white-space:nowrap}button.api-chip:hover{background:var(--soft)}button.api-chip .ext{margin-left:var(--s1);font-size:var(--small)}
.js a.api-chip[data-api]::after{content:none}
${DIAGRAM_CSS}
dialog#po-api-dlg{width:min(var(--dialog),calc(100vw - var(--s8)));max-height:85vh;padding:0;flex-direction:column;overflow:hidden}
dialog#po-api-dlg[open]{display:flex}
dialog#po-api-dlg>header{align-items:flex-start;margin:0;padding:var(--s4) var(--s6);border-bottom:var(--hairline) solid var(--line)}
dialog#po-api-dlg header .sub{margin-block-start:var(--s1);font-weight:var(--normal)}
dialog#po-api-dlg .acts{display:flex;flex-wrap:wrap;gap:var(--s1) var(--s3);align-items:center;padding:var(--s2) var(--s6)}
dialog#po-api-dlg .acts a{font-size:var(--small)}dialog#po-api-dlg .acts a[hidden]{display:none}
dialog#po-api-dlg .acts [hidden]{display:none}
dialog#po-api-dlg .api-payload>summary p{display:inline;margin:0}
dialog#po-api-dlg .snap table{table-layout:fixed}
dialog#po-api-dlg .snap td{overflow-wrap:anywhere}
dialog#po-api-dlg .api-payload pre{white-space:pre-wrap;overflow-wrap:anywhere}
svg [data-api]:focus-visible{outline:2px solid var(--link)}
dialog#po-api-dlg .acts button{font-size:var(--small)}
dialog#po-api-dlg .hint{font-size:var(--small);color:var(--muted);padding:0 var(--s6) var(--s2)}
dialog#po-api-dlg .snap{min-height:0;overflow:auto;padding:0 var(--s6) var(--s6)}dialog#po-api-dlg .hint.old{color:var(--act)}
dialog#po-api-dlg details.sec{margin:0;padding:0;border:0;border-bottom:var(--hairline) solid var(--line);border-radius:0;background:transparent}
dialog#po-api-dlg details.sec>summary,dialog#po-api-dlg details.sec[open]>summary{padding:var(--s3) 0;margin:0;border:0;color:var(--ink);cursor:pointer;list-style:none}
dialog#po-api-dlg details.sec>summary::before{content:'▸';color:var(--muted);margin-right:var(--s2);display:inline-block}dialog#po-api-dlg details.sec[open]>summary::before{content:'▾'}dialog#po-api-dlg details.sec>summary>*{display:inline;margin:0}
dialog#po-api-dlg .sec-body{padding:0 0 var(--s4) var(--s4)}
dialog#po-api-dlg .jtree{border:1px solid var(--line);border-radius:8px;margin:var(--s2) 0;background:var(--soft)}dialog#po-api-dlg .jbar{display:flex;gap:var(--s2);padding:var(--s1) var(--s2);border-bottom:1px solid var(--line)}dialog#po-api-dlg .jbar button{font-size:var(--small);border:0;background:none;color:var(--muted);cursor:pointer}dialog#po-api-dlg .jt{font:12.5px/1.6 ui-monospace,Menlo,monospace;padding:var(--s1) var(--s2)}dialog#po-api-dlg .jtree pre{margin:0;padding:var(--s2) var(--s2)}
dialog#po-api-dlg details.jn{border:0;padding:0;margin:0;background:none;border-radius:0}dialog#po-api-dlg .jn>summary{cursor:pointer;padding:0;font-weight:var(--normal);list-style:revert}dialog#po-api-dlg .jch{padding-left:var(--s4);border-left:1px dashed var(--line);margin-left:var(--s1)}dialog#po-api-dlg .jk{color:var(--ask)}dialog#po-api-dlg .ji{color:var(--muted)}dialog#po-api-dlg .jc{color:var(--muted);font-size:var(--small);margin-left:var(--s1)}dialog#po-api-dlg details.jn[open]>summary .jc{display:none}dialog#po-api-dlg .jv.string{color:var(--ok)}dialog#po-api-dlg .jv.number{color:var(--muted)}dialog#po-api-dlg .jv.boolean,dialog#po-api-dlg .jv.null{color:var(--act)}dialog#po-api-dlg [hidden]{display:none}
dialog#po-api-dlg .snap .img{color:var(--muted);font-size:var(--small)}dialog#po-api-dlg .none{padding:var(--s8);text-align:center;color:var(--muted)}
.po .rule,.po .cards>*{min-width:0}
@media(max-width:760px){
.page .po .io,.page .po .rules{grid-template-columns:minmax(0,1fr)}
.page .po .stepper{max-width:100%}
.page .po .fref{max-width:100%;white-space:normal}
}
@media (max-width:720px){.po .io{grid-template-columns:1fr}.po table.notes td,.po table.notes td:first-child{width:auto}.po table.notes td:not(:first-child){min-inline-size:14em}.po table.notes .note{flex-direction:column}}
`;

export function poSubtasks(plan:Plan):[string,string[]][] {
  const po=plan.po!;
  const byWork = (w?: string) => [
    ...po.rules.filter((x) => x.work === w).map((x) => `規則：${x.title}`),
    ...po.flows.filter((x) => x.work === w).map((x) => `流程：${x.name}（時序圖）`),
    ...po.logic.filter((x) => x.work === w).map((x) => `邏輯：${x.name}`),
    ...(w ? po.copy.filter((x) => x.work === w).map((x) => `文案：${x.name}${reviewVersion(plan) ? '「' + (x.after ?? '文案待確認') + '」' : ''}`) : []),
    // 主責在別張卡、但本卡要照著做的共用規格也列出，各端讀這張子任務就知道要遵守哪些規格。
    ...(w ? sharedFor(w) : []),
  ];
  const owner = (id?: string) => (id ? '（主責 ' + id + '）' : '');
  const applies = (x: {work?: string; use?: {works?: {id: string}[]}}, w: string) => x.work !== w && !!x.use?.works?.some((u) => u.id === w);
  const sharedFor = (w: string) => [
    ...po.rules.filter((x) => applies(x, w)).map((x) => `適用規則：${x.title}${owner(x.work)}`),
    ...po.flows.filter((x) => applies(x, w)).map((x) => `適用流程：${x.name}${owner(x.work)}`),
    ...po.logic.filter((x) => applies(x, w)).map((x) => `適用邏輯：${x.name}${owner(x.work)}`),
  ];
  if (reviewVersion(plan)) {
    return [
      ...(po.development ? [['開發計劃', ['開發計畫、里程碑與 Demo 安排', '範圍、決策頁、工作總覽']] as [string, string[]]] : []),
      ...(po.scenarios.length ? [['內部驗收重點', ['驗收重點、測試情境與聯測安排']] as [string, string[]]] : []),
      ...(po.entities.length || po.dataNeeds.length || po.viewContracts?.length ? [['model／interface', ['資料模型與介面、取得與更新', ...(backendPage(plan) ? ['後端對照'] : []), ...byWork(undefined)]] as [string, string[]]] : []),
      ...plan.works.map((w): [string, string[]] => [w.id + ' ' + w.name, ['卡片內容', ...byWork(w.id)]]),
      ...(po.development?.demos.length ? [['Demo 議程與會議紀錄', ['展示順序、會前準備、驗證情境', '會後由 PO 補紀錄']] as [string, string[]]] : []),
      ...(plan.questions.length ? [['確認管理', ['待確認題目與狀態']] as [string, string[]]] : []),
    ];
  }
  return [
    ['開發計劃', [...(po.development ? ['開發計畫、里程碑與 Demo 安排'] : []),'範圍、決策頁、工作總覽', '核心前提與端口', '各端注意事項']],
    ['內部驗收重點', ['共用測試情境', '階段與驗收證據']],
    ['model／interface', ['資料模型（ER 圖、關係一覽、欄位表、列舉）', '畫面需要的資料、API', ...(po.backend ? ['後端對照'] : []), ...byWork(undefined)]],
    ...plan.works.map((w): [string, string[]] => [`${w.id} ${w.name}`, ['卡片內容', ...byWork(w.id)]]),
    ...(po.demo ? [['Demo 議程與會議紀錄', ['展示順序、會前準備、資料標示', '會後紀錄由人寫在自動區塊外']] as [string, string[]]] : []),
    ['確認管理', ['待確認題目與狀態']],
  ];
}
