import {trackings,arrange,trackingCss,bindTracking,trackingMarkdown} from './plan-tracking.ts';
import { reportReferences, reportReference, reportFold, REPORT_FOLD_CSS } from './plan-report-ui.ts';
import { designImages } from './plan-images.ts';
import { reviewVersion, workCardPresentation } from './plan-po-review.ts';
import { copyCsvName, PO_REVIEW_CSS } from './plan-po-review-render.ts';
import { PO_MODEL_CSS } from './plan-po-model.ts';
import {updateLines} from './plan-update-summary.ts';
import { readFileSync } from 'node:fs';
import { bindEmbeds, embedDocument, EMBED_CSS } from './plan-embed.ts';
import {workLocalBehavior,workResourceTables,workTableCss} from './plan-work-tables.ts';
import { ruleAnnotations } from './plan-copy-render.ts';
import {developmentHtml,developmentMarkdown,DEVELOPMENT_CSS} from './plan-development-render.ts';
import type {PlanIssue, RuleUpdate, ReviewSnapshot} from './plan-schema.ts';
import { READER_LABELS as R, tokenCss, uiCss, bindUi, diagramHelp, updateCount, updateMark, type ChangeKind, statusMark, deadLink, highlightPseudo, secondaryAction, expandPanel, foldGroup, groupHeader, link, dialog, dialogTool, helpButton, thumbnail, filterButton, continueButton, ruleColumnHead, ruleRow, changeLine, blockerList } from './plan-ui.ts';
/**
 * 把通過檢查的 plan.json 套成固定版型：Markdown 與分頁 HTML（print 模式給 PDF 用）。
 * 代號換名稱、連結、固定說明文字都由這裡產生；同一份輸入永遠產出同樣的文字。
 */
/// <reference lib="dom" />
import { circled, compressCodes, computeFinishStages, computeStages, isHard, stageClass } from './plan-graph.ts';
import { batchFlowCss, bindBatchFlows, FLOW_TIPS, renderBatchFlow } from './plan-batch-flow.ts';
export { compressCodes };
import type { ImageEntry } from './plan-images.ts';
import { figureVersionNote } from './plan-images.ts';
import type { Block, DocIndex, Evidence, Figure, Item, LedgerEntry, Mark, Plan, Question, ReadingOmit, ScopeRow, Section, Source, SpecRule, Trace, Work } from './plan-schema.ts';
import { DEVICE_LABEL, IMPACTS, IMPACT_LABEL, apiPath, isPlanRelativeFile, isRuleImage, resolveDesignNode } from './plan-schema.ts';
import { PORT_LABEL, STATE_LABEL, type ApiSnapshots, type ScreenState } from './plan-po.ts';
import type { DiagramSrc, SharedPart } from './plan-po-render.ts';
import { SECTION_SPECIAL_REFS, collectTraces, extractHeadings, linkTarget, normQuote, resolveLedger, sectionViews, selectReviewRules, traceAnchor, type TraceUse } from './plan-coverage.ts';
import { PO_CSS, SHARED_PARTS, crossPortNotes, embeddedPoHtml, apiChip, apiDialog, fieldHelp, poDiagrams, poMarkdown, poPages, poPartMarkdown, poPlanPartMarkdown, poWorkMarkdown, workPoScope, projectWorkPo, workPoSections, workModelHtml, workModelMarkdown } from './plan-po-render.ts';
export { SHARED_PARTS, poDiagrams };
export type { DiagramSrc };
export type { PoDiagram } from './plan-po-render.ts';
export type { SharedPart };

/** 產出檔的標記。plan.ts 只覆寫帶這個標記的檔案，不會蓋掉人寫的計畫。 */
export const GENERATED_MARK = 'generated-by: plan-change/plan.ts';

/** 完整規則與共通區段支援的區塊類型清單，供編輯器讀取，不寫死在呼叫端。 */
export const BLOCK_KINDS: readonly { kind: Block['kind']; label: string }[] = [
  { kind: 'heading', label: '標題' },
  { kind: 'paragraph', label: '段落' },
  { kind: 'list', label: '清單' },
  { kind: 'table', label: '表格' },
  { kind: 'diagram', label: '圖文字' },
] as const;

const MARK_EMOJI: Record<Mark, string> = { done: '✅', suggest: '💡', open: '❓' };
const MARK_LABEL: Record<Mark, string> = { done: '定案', suggest: '建議', open: '待確認' };


const HOW_TO_READ = [
  '**PM、主管：**看「決策頁」。',
  '**負責某項工作的 RD：**在「工作總覽」找到自己的工作，再讀那張工作卡；規則、驗收、卡住的問題都在卡裡。',
  '**整合與驗收：**看整合相關的工作卡，以及「共通規則與契約」。',
];
function readingGuide(plan: Plan): string[] {
  if (!plan.ledger) return HOW_TO_READ;
  const verify = plan.po ? '看「共用測試情境」與「階段與驗收證據」。' : '從相關工作卡的驗收條件開始。';
  return [HOW_TO_READ[0], HOW_TO_READ[1], '**整合與驗收：**' + verify, LEDGER_HOW_TO];
}
const MARK_LEGEND_MD = '標記：✅ 定案、💡 建議、❓ 待確認。';
const MARK_LEGEND_HTML = `標記：${(['done', 'suggest', 'open'] as const).map((m) => `<span class="mark ${m}">${MARK_LABEL[m]}</span>`).join('')}。`;
/** 星級說明：腳本固定附在工作總覽，撰寫者不用寫。 */
const STAR_TABLE: [string, string][] = [
  ['★', '接法與驗收都明確，局部改動'],
  ['★★', '同一套明確接法套用到多處'],
  ['★★★', '架構已定，要處理局部狀態或例外'],
  ['★★★★', '要跨多條流程、狀態或模組推理'],
  ['★★★★★', '跨流程，而且協調或回歸成本高'],
];
const STAGE_TIP = '第 ① 批不用等其他工作，可以馬上開工；之後每一批，要等前面批次交付它需要的東西。';
const WAIT_TIP = '開工前要等的工作。標「部分」的只等對方先交出一部分，之後可以同時做；括號裡標「串接」的，可以先開工，接上真實資料或元件時才需要對方完成。';
const OWNER_TIP = '「負責」是建議的單一修改責任，還沒指派人員。';
const FINISH_TIP = '最早可以完成的批次：要等的工作（包括串接時才要的）都完成後，這項才算完成。';
const IMPACT_TIPS = [
  '擋開工：受影響的工作不能開始。',
  '擋局部：可以先做其他部分，受影響的區塊、欄位或路徑要等；實作規則還沒定（例如缺值怎麼處理、資料怎麼接）屬於這級。',
  '擋驗收：規則已定、可以做完，只有正式聯測或驗收要等真實資料或環境。',
  '不擋本版：只影響日後。',
];

/** 圖片清單；由 plan.ts 讀 images.json 後傳進來，用來在圖說後面加版本。 */
const workCardCss = readFileSync(new URL('./plan-work-card.css', import.meta.url), 'utf8');
let manifest: ImageEntry[] = [];

export { circled };
const questionAppendixIntro = (plan: Plan) => reviewVersion(plan)
  ? '先看問題、回覆窗口和卡點，再依需要展開背景與回覆條件。'
  : '每題固定四欄：影響、背景、解除、可先做。';
const APPENDIX_CODES_INTRO = '給追蹤與跟 AI 溝通用；正文不使用這些代號。HTML 版可以直接用「#代號」開到對應的卡片或題目。';

const stars = (n: number) => '★'.repeat(n);
const workName = (plan: Plan, id: string) => plan.works.find((w) => w.id === id)?.name ?? id;
const questionTitle = (plan: Plan, id: string) => plan.questions.find((q) => q.id === id)?.title ?? id;
/** 題目照代號順序排；不擋開工的另外加標籤。 */
const ordered = (plan: Plan) => [...plan.questions].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
const resolvedQuestionId = 'resolved-questions';
function resolvedQuestions(plan: Plan) {
  return plan.settled.items.flatMap(item => item.closedQuestion
    ? [{ id: item.closedQuestion, result: item.text, details: item.closedQuestionDetails }] : [])
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
}
function resolvedQuestionLabel(count: number) {
  return `已解決（${count} 題）`;
}

interface Pages {
  appendix: { key: string; letter: string; title: string }[];
}

const REFERENCE_APPENDIX_ID = 'appendix-references';
const REFERENCE_APPENDIX_LABEL = '引用規格';

function referenceDocument(plan: Plan, doc: string, appendixByDefault = false): boolean {
  return (appendixByDefault || plan.coverage?.referenceAppendix === true) &&
    !plan.coverage?.sources.includes(doc) && !!plan.coverage?.linked?.includes(doc);
}

function referenceTarget(rules: readonly SpecRule[], doc: string, heading?: string): SpecRule | undefined {
  return rules.find(rule => rule.doc === doc && (!heading || rule.heading === heading)) ??
    (heading ? rules.find(rule => rule.doc === doc && rule.heading.startsWith(heading + ' › ')) : undefined);
}

function appendixPages(plan: Plan): Pages['appendix'] {
  const list = [
    { key: 'baseline', title: '查核基準與來源' },
    ...(plan.questions.length || resolvedQuestions(plan).length ? [{ key: 'questions', title: '待確認追蹤' }] : []),
    ...(plan.commands ? [{ key: 'commands', title: plan.commands.title }] : []),
    { key: 'requirements', title: '需求對照' },
    { key: 'codes', title: '代號對照' },
  ];
  return list.map((p, i) => ({ ...p, letter: String.fromCharCode(65 + i) }));
}

function questionIntro(plan: Plan, pointer = reviewVersion(plan)
  ? '卡點與回覆條件見附錄「待確認追蹤」。'
  : '每題的背景與可先做的工作見附錄「待確認追蹤」。'): string {
  if (!plan.questions.length) return '目前沒有待確認問題。';
  const counts = IMPACTS.map((k) => [k, plan.questions.filter((q) => q.impact === k).length] as const).filter(([, n]) => n > 0);
  return `共 ${plan.questions.length} 題：${counts.map(([k, n]) => `${IMPACT_LABEL[k]} ${n} 題`).join('、')}。${pointer}`;
}


const impactOf = (plan: Plan, id: string) => IMPACT_LABEL[plan.questions.find((q) => q.id === id)?.impact ?? 'start'];
const impactTag = (impact: keyof typeof IMPACT_LABEL) => `<span class="tag imp-${impact}">${IMPACT_LABEL[impact]}</span>`;

/* ───────────── Markdown ───────────── */

function mdItems(list: Item[], indent = ''): string[] {
  return list.flatMap((item) => [
    `${indent}- ${item.mark ? `${MARK_EMOJI[item.mark]} ` : ''}${item.text}`,
    ...(item.children ? mdItems(item.children, `${indent}  `) : []),
  ]);
}

/** 範圍表：區域、現在、改成、依據（只列章節名；原句在 HTML 的規格對照） */
function mdScopeRows(rows: ScopeRow[]): string[] {
  const basis = (r: ScopeRow) => (r.trace?.length ? [...new Set(r.trace.map((t) => traceLabel(t)))].join('、') : `推論：${r.inferred ?? ''}`);
  return [
    '| 區域 | 現在 | 改成 | 依據 |',
    '|---|---|---|---|',
    ...rows.map((r) => `| ${mdCell(r.area)} | ${mdCell(r.now)} | ${mdCell(r.skip ? `不做：${r.change}` : r.change)} | ${mdCell(basis(r))} |`),
    '',
  ];
}

/** 依據鏈的短標籤：第一步的章節名，多步時接上最後一步的章節名 */
function traceLabel(t: Trace): string {
  const leaf = (h: string) => h.split(' › ').pop() ?? h;
  return t.length > 1 ? `${leaf(t[0].heading)} → ${leaf(t[t.length - 1].heading)}` : leaf(t[0].heading);
}

function mdCell(text: string): string {
  return text.replace(/\|/g, '｜');
}

function mdBlocks(blocks: Block[]): string[] {
  return blocks.flatMap((b) => {
    switch (b.kind) {
      case 'heading':
        return [`**${b.text}**`, ''];
      case 'paragraph':
        return [b.text, ''];
      case 'list':
        return [...mdItems(b.items), ''];
      case 'table':
        return [`| ${b.head.map(mdCell).join(' | ')} |`, `|${b.head.map(() => '---').join('|')}|`, ...b.rows.map((r) => `| ${r.map(mdCell).join(' | ')} |`), ''];
      case 'diagram':
        return ['```text', b.text, '```', ''];
    }
  });
}

function mdSources(sources: Source[] | undefined, hrefFor = (href: string) => href): string[] {
  if (!sources?.length) return [];
  const parts = sources.map((s) => (s.href ? `[${s.label}](${hrefFor(s.href)})` : `${s.label} \`${s.code}\``));
  return [`來源：${parts.join(' · ')}`, ''];
}

function mdFigure(f: Figure | undefined): string[] {
  if (!f) return [];
  const imgs = f.images.map((img) => `<img src="${img.src}" width="${img.width ?? 320}" alt="${DEVICE_LABEL[img.device]}：${img.alt}">`).join(' ');
  const missing = (f.missing ?? []).map((m) => `${DEVICE_LABEL[m.device]}沒有設計稿：${m.reason}`);
  const devices = f.images.map((img) => DEVICE_LABEL[img.device]).join('、');
  const version = figureVersionNote(f, manifest);
  return [imgs, '', `${devices}。${f.caption}`, ...(version ? [`\n版本：${version}`] : []), ...missing.map((m) => `\n${m}`), ''];
}

function sentenceBreak(text: string): string {
  return /[。，、；：！？…][」』）]*$/u.test(text.trimEnd()) ? '' : '。';
}
function sentences(...parts: (string | undefined)[]): string {
  return parts.filter((part): part is string => !!part).reduce((out, part) => out ? out + sentenceBreak(out) + part : part, '');
}

/** 可同時做：「名稱 (代號)」；withNote 時接上補充。 */
/** 表格裡列工作卡：放得下就列名稱，卡太多時改列代號區間，維持欄寬上限。 */
function workCell(plan: Plan, ids: string[]): string {
  const names = ids.map((id) => workName(plan, id)).join('、');
  return [...names].length <= 60 ? names : compressCodes(ids).join('、');
}

function parallelText(plan: Plan, w: Work, withNote: boolean, name = (id: string) => `${workName(plan, id)} (${id})`): string {
  const list = w.parallelWith.map(name).join('、');
  if (!list) return w.parallelNote ?? '—';
  return withNote && w.parallelNote ? `${list}。${w.parallelNote}` : list;
}

function mdQuestionImpact(plan: Plan, q: Question): string {
  const names = q.blocks.map((id) => workName(plan, id));
  return sentences(names.join('、') || q.blocksNote, q.impactNote);
}

function renderPlanMarkdown(plan: Plan, opts: { resourceWarnings?: PlanIssue[]; manifest?: ImageEntry[]; rules?: SpecRule[]; planHref?: string; includeWorks?: boolean; po?: 'all' | 'plan' | 'none'; lint?: boolean; diagrams?: DiagramSrc; referenceAppendix?: boolean; copyCsv?: string } = {}): string {
  manifest = opts.manifest ?? [];
  const includeWorks = opts.includeWorks ?? true;
  const poMode = opts.po ?? 'all';
  const out: string[] = [];
  const push = (...lines: string[]) => out.push(...lines);
  const pages = appendixPages(plan);
  const letter = (key: string) => pages.find((p) => p.key === key)!.letter;

  push(`# ${plan.ticket}｜${plan.title}`, '');
  push(`> **狀態：**${plan.status}`);
  if (opts.rules && plan.coverage?.reviewHeadings) push('> ' + reviewCount(plan, opts.rules));
  if (plan.ruleUpdates?.changes.length) push('> **'+R.revision+'** '+updateSummary(plan).replaceAll('<br>',' · '));
  else if (!plan.ruleUpdates && plan.revision) push(`> **本版變更（${plan.revision.label}）：**${plan.revision.changes}`);
  if (plan.updateSummary && !opts.lint) push('', '## 本次更新', '', ...updateLines(plan.updateSummary).map(s => '- ' + esc(s).replace(/[\\\[\]*_`|]/g, c => '\\'+c)));
  if (plan.guide) push(`> **導讀：**[${plan.guide.label}](${plan.guide.href})`);
  push('');

  push('## 0. 怎麼讀這份', '');
  if (plan.readingGuide?.length) {
    for (const row of plan.readingGuide) {
      const links = row.links.map(({label, target}) => opts.planHref
        ? '[' + mdLiteral(label) + '](' + opts.planHref + '#' + target + ')' : mdLiteral(label));
      push('### ' + mdLiteral(row.title), '', mdLiteral(row.text), '', links.join(' · '), '');
    }
  } else {
    push(...readingGuide(plan).map(t => '- ' + t));
  }
  push('- ' + MARK_LEGEND_MD, '');

  push('## 1. 決策頁', '', questionIntro(plan), '');
  if (plan.crossTeamDraft) push(`可直接轉貼給各團隊的版本：[${plan.crossTeamDraft.label}](${plan.crossTeamDraft.href})`, '');
  push(...mdQuestionTable(plan));
  push('### 範圍', '');
  if (plan.scope.rows?.length) push(...mdScopeRows(plan.scope.rows));
  if (plan.scope.doing.length) push('✅ **這張單要做**', '', ...mdItems(plan.scope.doing), '');
  if (plan.scope.notDoing.length) push('**不在這張單**', '', ...mdItems(plan.scope.notDoing), '');
  const scopeNotes = plan.scope.rationale.length + (plan.scope.sources?.length ?? 0);
  if (scopeNotes) push('<details>', '<summary>範圍依據（' + scopeNotes + ' 筆）</summary>', '');
  if (plan.scope.rationale.length) push('**取捨依據**', '', ...mdItems(plan.scope.rationale), '');
  push(...mdSources(plan.scope.sources));
  if (scopeNotes) push('</details>', '');
  if (plan.settled.items.length) push('### 已定案的重點', '', ...plan.settled.items.flatMap(item =>
    mdItems([item.closedQuestion ? { ...item, text: item.text + ` [查看 ${item.closedQuestion} 結案紀錄](#${item.closedQuestion})` } : item])),
    '', ...mdSources(plan.settled.sources));
  push('### 會卡上線的路徑與外部等待', '', ...mdItems(plan.criticalPath), '');

  if(plan.po?.development && poMode!=='none')push(...developmentMarkdown(plan, opts.manifest, sharedPlanHref(opts.planHref)));
  push('## 2. 工作總覽', '');
  if (plan.overviewMode === 'flow' && opts.planHref) {
    push('[開啟分批流程圖](' + opts.planHref + '#overview)。點圖旁的說明按鈕可查看批次、依賴與星級判讀方式。', '');
  } else {
    const stages = computeStages(plan.works);
    const finishes = computeFinishStages(plan.works);
    push('| 代號 | 工作 | 難度 | 批次 | 完成 | 要等 | 可同時做 |', '|---|---|---|---|---|---|---|');
    for (const w of plan.works) push(`| ${w.id} | ${mdCell(w.name)} ${cardUpdate(plan,w.id)}| ${stars(w.stars)} | ${circled(stages.get(w.id) ?? 1)} | ${circled(finishes.get(w.id) ?? 1)} | ${depCodes(w)} | ${mdCell(parallelText(plan, w, false))} |`);
    push('', `- **批次：**${STAGE_TIP}`, `- **完成：**${FINISH_TIP}`, `- **要等：**${WAIT_TIP}`, `- **負責：**${OWNER_TIP}`, '- 分批流程圖只在 HTML 版。', '');
    push('<details>', `<summary>星級怎麼算${plan.ledger ? '（' + STAR_TABLE.length + ' 級）' : ''}</summary>`, '', '| 星級 | 意思 |', '|---|---|', ...STAR_TABLE.map(([k, v]) => `| ${k} | ${v} |`), '', '</details>', '');
  }

  const rows = includeWorks && plan.ledger !== undefined ? cardRows(plan, opts.rules) : undefined;
  const isAppendix = (doc: string) => referenceDocument(plan, doc, opts.referenceAppendix);
  const appendixRows = (rows ?? []).filter(({ rule }) => isAppendix(rule.doc));
  const navigation = ruleNavigation((rows ?? []).map(({ rule }) => rule), isAppendix);
  if (includeWorks) {
    push('## 3. 工作卡', '');
    for (const w of plan.works) {
      if (rows && opts.lint) {
        // 原文、雜湊與虛擬碼不能截短；排版仍檢查作者填的卡片與變更短句。
        push(...mdWork(plan, w), ...rows.filter(({ entry }) => entry.works?.includes(w.id) && entry.change).map(({ entry }) => `- ${entry.change}`), '');
      } else if (rows) push(...mdLedgerWork(plan, w, rows, false, poMode === 'all', sharedPlanHref(opts.planHref),opts.resourceWarnings));
      else push(...mdWork(plan, w), ...(poMode==='all'?[workResourceTables(plan,w,true,sharedPlanHref(opts.planHref),false,opts.resourceWarnings)]:[]));
    }
    if (rows && !opts.lint) {
      const primary = rows.filter(({ rule }) => !isAppendix(rule.doc));
      const removed = (plan.ruleUpdates?.changes ?? []).filter(c => c.kind === 'removed' && !isAppendix(c.before!.rule.doc));
      push('## 規格對照', '', fullRuleList(plan, primary, true, true, false, sharedPlanHref(opts.planHref), navigation), removedList(plan, removed), '');
      if (appendixRows.length) push('主規格共 ' + primary.length + ' 條。另有 [引用規格 ' + appendixRows.length + ' 條](#' + REFERENCE_APPENDIX_ID + ')。', '');
    }
  }

  if (plan.shared.length) {
    push('## 4. 共通規則與契約', '');
    for (const s of plan.shared) push(`### ${s.title}`, '', ...mdSection(s));
  }
  if (plan.deploy) push(`## 5. ${plan.deploy.title}`, '', ...mdSection(plan.deploy));
  if (poMode === 'all') push(...poMarkdown(plan, '6. 共用規格', opts.diagrams, opts.resourceWarnings, opts.copyCsv, opts.manifest, sharedPlanHref(opts.planHref)));
  if (poMode === 'plan') push(...poPlanPartMarkdown(plan));

  push(`## 附錄 ${letter('baseline')}　查核基準與來源`, '', ...mdItems(plan.baseline.items), '', ...mdSources(plan.baseline.sources));

  if (plan.questions.length || resolvedQuestions(plan).length) push(`## 附錄 ${letter('questions')}　待確認追蹤`, '',
    plan.questions.length ? `${questionAppendixIntro(plan)}${plan.crossTeamDraft ? `解除條件就是[${plan.crossTeamDraft.label}](${plan.crossTeamDraft.href})對應的一列回覆。` : ''}` : '目前沒有待確認問題。', '');
  push(...mdQuestionDetails(plan, Boolean(opts.lint)));

  if (plan.commands) push(`## 附錄 ${letter('commands')}　${plan.commands.title}`, '', ...mdSection(plan.commands));

  push(`## 附錄 ${letter('requirements')}　需求對照`, '', '| 代號 | 需求 | 預期結果 | 負責的工作 |', '|---|---|---|---|');
  for (const r of plan.requirements) {
    const works = r.worksNote ?? workCell(plan, r.works);
    push(`| ${r.id} | ${mdCell(r.name)} | ${mdCell(r.expected)} | ${mdCell(works)} |`);
  }
  push('');

  push(`## 附錄 ${letter('codes')}　代號對照`, '', APPENDIX_CODES_INTRO, '', '| 代號 | 名稱 |', '|---|---|');
  for (const w of plan.works) push(`| ${w.id} | ${mdCell(w.name)} |`);
  for (const q of plan.questions) push(`| ${q.id} | ${mdCell(q.title)} |`);
  for (const r of plan.requirements) push(`| ${r.id} | ${mdCell(r.name)} |`);
  // 排版檢查用的版本不放 API 路徑：路徑是後端定的、撰寫者縮不短
  for (const a of plan.apis) push(opts.lint ? `| ${a.id} | ${mdCell(a.name)} |` : `| ${a.id} | ${mdCell(a.name)} \`${apiPath(a)}\` |`);
  if (appendixRows.length && !opts.lint) {
    const removed = (plan.ruleUpdates?.changes ?? []).filter(c => c.kind === 'removed' && isAppendix(c.before!.rule.doc));
    push('', '<a id="' + REFERENCE_APPENDIX_ID + '"></a>', '', '## 附錄 ' + String.fromCharCode(65 + pages.length) + '　' + REFERENCE_APPENDIX_LABEL, '',
      fullRuleList(plan, appendixRows, true, true, false, sharedPlanHref(opts.planHref), navigation), removedList(plan, removed), '');
  }
  push('', `<!-- ${GENERATED_MARK}；要修改請改 plan.json 後重跑 -->`);
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

/** 決策頁的問題表 */
function mdQuestionTable(plan: Plan): string[] {
  if (!plan.questions.length) return [];
  return [
    plan.ledger ? '| 問題 | 問誰 | 卡住哪些工作 | 追蹤 |' : '| 問題 | 問誰 | 卡住哪些工作 |',
    plan.ledger ? '|---|---|---|---|' : '|---|---|---|',
    ...ordered(plan).map((q) => {
      const blocks = q.review?.blockedStep ?? (workCell(plan, q.blocks) || q.blocksNote || '');
      const contact = q.review?.contacts?.map(c => c.who + (c.when ? '（' + c.when + '）' : '')).join(' → ') ?? q.who;
      return `| ${q.id}：${mdCell(q.ask)}（${IMPACT_LABEL[q.impact]}） | ${mdCell(contact)} | ${mdCell(blocks)} |${plan.ledger ? ` [看附錄](#${q.id}) |` : ''}`;
    }),
    '',
  ];
}

/** Keep original item paths and evidence when removing a repeated parent sentence. */
function questionReplies(q: Question) {
  return q.resolve.flatMap((original, index) => {
    if (original.text.trim() !== q.ask.trim()) return [{ item: original, index }];
    if (!original.children?.length && !original.trace?.length && !original.rules?.length) return [];
    return [{ item: { ...original, text: '' }, index }];
  });
}

function mdReplyItem(item: Item, indent: string, forLint: boolean, hrefFor: (href: string) => string): string[] {
  const references = forLint ? [] : [
    ...(item.trace ?? []).map(chain => chain.map(step => '[' + step.doc + '](' + encodeURI(step.doc) + ') · ' +
      step.heading + '「' + step.quote + '」').join(' → ')),
    ...(item.rules ?? []).map(id => '[' + id + '](' + hrefFor('#rule-' + id) + ')'),
  ];
  const body = item.text ? [indent + '- ' + (item.mark ? MARK_EMOJI[item.mark] + ' ' : '') + item.text] : [];
  const nested = body.length ? indent + '  ' : indent;
  return [...body, ...references.map(ref => nested + '- 依據 ' + ref),
    ...(item.children ?? []).flatMap(child => mdReplyItem(child, nested, forLint, hrefFor))];
}

/** 待確認追蹤：每題的影響、背景、解除、可先做 */
function questionRuleIds(plan: Plan, q: Question): string[] {
  return q.review?.rules ?? (plan.ledger ?? []).filter(entry => entry.question === q.id).map(entry => entry.rule);
}

function mdQuestionDetails(plan: Plan, forLint = false, planHref = ''): string[] {
  const resolved = resolvedQuestions(plan);
  const out: string[] = [];
  const localAnchors = new Set([...plan.questions, ...resolved].map(q => '#' + q.id));
  localAnchors.add('#確認管理');
  localAnchors.add('#' + resolvedQuestionId);
  const hrefFor = (href: string) => planHref && href.length > 1 && href.startsWith('#') && !localAnchors.has(href) ? planHref + href : href;
  if (resolved.length) out.push(`[${resolvedQuestionLabel(resolved.length)}](#${resolvedQuestionId})`, '');
  for (const q of ordered(plan)) {
    out.push(`<a id="${q.id}"></a>`, '');
    out.push(`**${q.id} ${q.title}：${q.ask}**（${IMPACT_LABEL[q.impact]}）`, '');
    if (q.review) {
      const r = q.review;
      out.push('- 問誰：' + (r.contacts?.map(c => c.who + (c.when ? '（' + c.when + '）' : '')).join(' → ') ?? q.who));
      out.push('- 卡在哪：' + r.blockedStep);
      for (const c of r.cases ?? []) out.push('- ' + c.label + ' · ' + [c.situation && ((c.example ? '示例　' : '') + c.situation), c.observed, c.ask].filter(Boolean).join(' '));
      const refs = [...q.blocks.map(id => '[' + id + '](' + hrefFor('#' + id) + ')'), ...questionRuleIds(plan, q).map(id => '[' + id + '](' + hrefFor('#rule-' + id) + ')'), ...(r.apis ?? [])];
      if (refs.length) out.push('- 相關：' + refs.join('、'));
      if (q.background) out.push('- 背景：' + q.background);
      const details = questionReplies(q);
      if (details.length) out.push('- 回覆需要提供：', ...details.flatMap(({item}) => mdReplyItem(item, '  ', forLint, hrefFor)));
      if (q.canDoNow?.trim()) out.push('- 可先做：' + q.canDoNow);
      out.push(...mdSources(r.evidence, hrefFor), '');
      continue;
    }
    out.push(`- 影響：${mdQuestionImpact(plan, q)}`);
    const ruleLinks = questionRuleIds(plan, q).map(id => '[' + id + '](' + hrefFor('#rule-' + id) + ')');
    if (ruleLinks.length) out.push('- 對應規格：' + ruleLinks.join('、'));
    if (q.background) out.push(`- 背景：${q.background}`);
    if (q.resolve.length === 1 && !q.resolve[0].children) out.push(`- 解除：${q.resolve[0].text}`);
    else out.push('- 解除：', ...mdItems(q.resolve, '  '));
    if (!reviewVersion(plan) || q.canDoNow?.trim()) out.push(`- 可先做：${q.canDoNow ?? ''}`);
    out.push('');
  }
  if (resolved.length) out.push(`<a id="${resolvedQuestionId}"></a>`, '', `### ${resolvedQuestionLabel(resolved.length)}`, '');
  for (const q of resolved) {
    const details = q.details;
    out.push(`<a id="${q.id}"></a>`, '', `**${q.id}${details?.title ? ' ' + details.title : ''} · 已解決**`, '');
    if (details?.ask) out.push(`- 原問題：${details.ask}`);
    out.push(`- 最終決議：${q.result}`);
    const refs = [
      ...(details?.works ?? []).map(id => `[${workName(plan, id)}（${id}）](${hrefFor('#' + id)})`),
      ...(details?.rules ?? []).map(id => `[${id}](${hrefFor('#rule-' + id)})`),
    ];
    if (refs.length) out.push('- 相關連結：' + refs.join('、'));
    out.push(...mdSources(details?.evidence, hrefFor), '');
  }
  return out;
}

const tidy = (lines: string[]) => `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;

/**
 * includePo：false 時不含 PO 篇幅。
 * forLint：給排版檢查用，不含 PO 篇幅（PO 欄位由 plan-po.ts 檢查），代號對照也不放 API 路徑。
 */
/** Presentation only. Keep the literal text, hashes, source identities and links. */
function readableSources(sources: SpecRule[]): SpecRule[] {
  const named = new Map<string,string>();
  const idPattern = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;
  for (const r of sources) {
    const id = r.text.split('**')[0];
    const group = r.groups?.find(g=>g.key===r.id);
    if (group && idPattern.exec(id)?.[0]===id) named.set(r.doc + '/' + id, group.title);
  }
  const removeStrong = (s:string) => s.replace(/(\*{2,4})([^*]+?)\1/gu,'$2');
  return sources.map(r=>{
    const shown = r.display?.map(x=>'text' in x ? x.text : 'LINK').join('') ?? '';
    const wrapped = shown.startsWith('**') && shown.endsWith('**') && shown.split('**').length===3;
    return {...r,
      groups:r.groups?.map(g=>({...g,title:removeStrong(g.title)})),
      display:r.display?.map(part=>{
        if ('text' in part) return wrapped ? {...part,text:part.text.replace(/^\*\*|\*\*$/gu,'')} : part;
        const l=part.link;
        const label=l.label.replace(idPattern,id=>named.get((l.doc ?? r.doc) + '/' + id) || '原文段落');
        return {...part,link:{...l,label}};
      })
    };
  });
}


export function renderMarkdown(plan: Plan, opts: { resourceWarnings?: PlanIssue[]; manifest?: ImageEntry[]; rules?: SpecRule[]; planHref?: string; includePo?: boolean; forLint?: boolean; diagrams?: DiagramSrc; referenceAppendix?: boolean; copyCsv?: string } = {}): string {
  if (opts.rules) opts={...opts,rules:readableSources(opts.rules)};
  const po = opts.includePo === false || opts.forLint ? 'none' : 'all';
  const result = renderPlanMarkdown(plan, { manifest: opts.manifest, rules: opts.rules, includeWorks: true, po, lint: opts.forLint, diagrams: opts.diagrams, planHref: opts.planHref, referenceAppendix: opts.referenceAppendix, resourceWarnings: opts.resourceWarnings, copyCsv: opts.copyCsv });
  return opts.forLint || !opts.planHref ? result : trackingMarkdown(plan,result);
}

/** 渲染單張工作卡的 Markdown（與 renderMarkdown 內的單張卡格式一致）。 */
/** diagrams：要嵌進 Markdown 的圖（poDiagrams 的 name → 圖片網址），例如上傳成 Jira 附件後的位置；沒給就只有表格 */
export function renderWorkMarkdown(plan: Plan, workId: string, opts: { resourceWarnings?: PlanIssue[]; manifest?: ImageEntry[]; rules?: SpecRule[]; planHref?: string; diagrams?: DiagramSrc } = {}): string {
  const work = plan.works.find((w) => w.id === workId);
  if (!work) throw new Error(`Unknown work id: ${workId}`);
  manifest = opts.manifest ?? [];
  if (plan.ledger !== undefined) return tidy(mdLedgerWork(plan, work, cardRows(plan, opts.rules), true, true, sharedPlanHref(opts.planHref),opts.resourceWarnings));
  return tidy([...mdWork(plan, work, sharedPlanHref(opts.planHref)), ...poWorkMarkdown(plan, work, opts.diagrams),workResourceTables(plan,work,true,sharedPlanHref(opts.planHref),false,opts.resourceWarnings)]);
}

/**
 * 渲染 Jira 共用子任務的 Markdown。
 * - plan：協調層（renderMarkdown 去掉「3. 工作卡」）；有 PO 篇幅時只附前提、端口與各端注意事項。
 * - questions：確認管理（決策頁問題表與待確認追蹤）。
 * - acceptance、model、demo：PO 篇幅切出來的內部驗收重點、model／interface、Demo 議程；沒有 po 時報錯。
 */
export function renderSharedMarkdown(plan: Plan, part: string = 'plan', opts: { manifest?: ImageEntry[]; diagrams?: DiagramSrc; planHref?: string } = {}): string {
  if (!SHARED_PARTS.includes(part as SharedPart)) throw new Error(`Unknown shared markdown part: ${part}`);
  if (part === 'plan') return renderPlanMarkdown(plan, { manifest: opts.manifest, includeWorks: false, po: 'plan' });
  manifest = opts.manifest ?? [];
  if (part === 'questions') return tidy(['## 確認管理', '', questionIntro(plan, reviewVersion(plan) ? '卡點與回覆條件列在表格下方。' : '每題的背景與可先做的工作列在表格下方。'), '', ...mdQuestionTable(plan), ...mdQuestionDetails(plan, false, sharedPlanHref(opts.planHref))]);
  return tidy(poPartMarkdown(plan, part as 'acceptance' | 'model' | 'demo', opts.diagrams, opts.manifest, sharedPlanHref(opts.planHref)));
}

/** 總表的「要等」：開工前要等的列代號，只等一部分的標「部分」，串接時才要的放括號。 */
function depCodes(w: Work): string {
  // 等 4 張以上時連號合併成區間，避免總表欄位過長
  const codes = (ids: string[]) => (ids.length >= 4 ? compressCodes(ids) : ids);
  const hard = codes(w.dependsOn.filter(isHard).map((d) => d.id));
  const part = codes(w.dependsOn.filter((d) => d.part).map((d) => d.id)).map((id) => `${id}（部分）`);
  const later = codes(w.dependsOn.filter((d) => d.later).map((d) => d.id));
  return [[...hard, ...part].join('、') || '—', later.length ? `（串接：${later.join('、')}）` : ''].join('');
}

/** 卡片的「要等」：代號、名稱與等的東西。同一件事等 4 項以上時只列代號區間。 */
function depNames(plan: Plan, w: Work, link = (id: string) => `${id} ${workName(plan, id)}`): string {
  const fmt = (list: typeof w.dependsOn) => {
    const groups = new Map<string, string[]>();
    for (const d of list) groups.set(d.note, [...(groups.get(d.note) ?? []), d.id]);
    return [...groups]
      // 說明已包含在卡名裡（例如卡名「接口型別…」、說明「型別」）就不再加括號，避免重複
      .map(([note, ids]) => (ids.length >= 4 ? `${compressCodes(ids).join('、')}（${note}）` : ids.map((id) => workName(plan, id).includes(note) ? link(id) : `${link(id)}（${note}）`).join('、')))
      .join('、');
  };
  const hard = w.dependsOn.filter(isHard);
  const part = w.dependsOn.filter((d) => d.part);
  const later = w.dependsOn.filter((d) => d.later);
  return [
    hard.length ? fmt(hard) : part.length ? '' : '不用等其他工作',
    part.length ? `只等一部分，之後可同時做：${fmt(part)}` : '',
    later.length ? `串接時才要：${fmt(later)}` : '',
  ]
    .filter(Boolean)
    .join('；');
}

function mdSection(s: Section): string[] {
  return [...mdFigure(s.figure), ...mdBlocks(s.blocks), ...mdSources(s.sources)];
}

type CardRule = { rule: SpecRule; entry: LedgerEntry; citations?: SpecRule[] };
const statusLabel = (status: LedgerEntry['status']) => R.status[status][0];
const DESIGN_INSTRUCTION = '實作前讀完節點所有細節：顏色與 DSM token、間距、字級與字重、圓角、陰影、各狀態差異；不要用估計值';

function reviewCount(plan: Plan, all: SpecRule[]): string {
  const primary = new Set(plan.coverage?.sources);
  const selected = selectReviewRules(plan, all);
  const main = all.filter(r => primary.has(r.doc));
  if (!main.length || main.length === all.length) return '本批 ' + selected.length + '／全部 ' + all.length + ' 條';
  const count = selected.filter(r => primary.has(r.doc)).length;
  return '主規格本批 ' + count + '／' + main.length + ' 條 · 引用 ' + (all.length-main.length) + ' 條' +
    (selected.length > count ? '（本批 ' + (selected.length-count) + ' 條）' : '');
}

function readerConclusions(plan: Plan): LedgerEntry[] {
  return (plan.ledger ?? []).map(entry => {
    const logic = entry.decision && plan.po?.logic.find(l => l.id === entry.decision);
    const exceptions = entry.referenceExceptions?.map(x => (x.question ? '待確認 '+x.question : '不適用')+' · '+x.reason) ?? [];
    if (!logic && !exceptions.length) return entry;
    return {...entry, ...(logic ? {change:logic.purpose,pseudo:logic.id} : {}),
      note:[entry.note,...exceptions].filter(Boolean).join('。') || undefined};
  });
}

function decisionExamples(plan: Plan, work: Work): string[] {
  const decisions = new Set(plan.ledger?.filter(e => e.works?.includes(work.id)).map(e => e.decision));
  return (plan.po?.logic ?? []).filter(l => decisions.has(l.id)).flatMap(l =>
    l.examples.map(ex => ex.input + ' → ' + ex.output));
}

function cardRows(plan: Plan, all?: SpecRule[]): CardRule[] {
  if (!all) throw new Error('有規則帳的工作卡需要傳入規則檔的 rules');
  const rules = selectReviewRules(plan, all);
  const { entries } = resolveLedger(rules, readerConclusions(plan));
  const byId = new Map(all.map(rule => [rule.id,rule]));
  return rules.flatMap((rule) => {
    const entry = entries.get(rule.id);
    const citations = entry?.references?.flatMap(ref => ref.rules.flatMap(id => {
      const cited = byId.get(id);
      return cited && inReference(cited, ref) ? [cited] : [];
    }));
    return entry ? [{ rule, entry, citations }] : [];
  });
}

function grouped<T>(rows: readonly T[], keyOf: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}


function sharedPlanHref(href?: string): string {
  if (!href) return 'plan.html';
  if (isPlanRelativeFile(href)) return href;
  const url = new URL(href);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('共用規格連結要使用計畫旁的檔名或 HTTP(S) 網址');
  url.hash = '';
  return url.href;
}
/** 規格作者劃掉的字以 ~~…~~ 保留在原文；連結可能落在刪除線中間，所以組完整句才轉換。 */
const strikeHtml = (html: string) => html.replace(/(?<!~)~~(?!~)([\s\S]+?)(?<!~)~~(?!~)/g, '<del>$1</del>');
function ruleTextHtml(rule: SpecRule, appendix?: RuleNavigation): string {
  if (rule.display) return strikeHtml(rule.display.map(part => {
    if ('text' in part) return literal(part.text);
    const { label, href, status, doc, heading } = part.link;
    const target = doc && !status && appendix?.isAppendix(doc) ? referenceTarget(appendix.rules, doc, heading) : undefined;
    return status ? deadLink(label, href ?? '', status) : link(target ? '#' + ledgerSectionId(target) : href ?? '', esc(label));
  }).join(''));
  const value = rule.displayText ?? rule.text;
  // A strong marker around a source heading is typography. Other source and code stay literal.
  const heading = rule.groups?.at(-1)?.title;
  const match = heading && /^(\*\*|__)(.+?)\1([：:]?)$/u.exec(value);
  return match && match[2].replace(/[：:]$/, '') === heading
    ? '<strong>' + esc(match[2]) + '</strong>' + esc(match[3])
    : strikeHtml(literal(value));
}
const changeText = (entry: LedgerEntry) => entry.change || (entry.status === 'remove' ? '移除：' + (entry.now?.text ?? '') : '');
const currentBehavior = (entry: LedgerEntry) => entry.status === 'add' ? '沒有' : entry.now?.text || '無法確定';
const targetBehavior = (entry: LedgerEntry) => entry.change || (entry.status === 'remove' ? '移除此行為' : '無法確定');
const ruleChip = (id: string) => link('#rule-'+id,esc(id),{class:'chip'});
const nodeLink = (ref: string) => {
  const node = resolveDesignNode(ref, manifest);
  return node ? link(node.url,'Figma '+esc(node.nodeId)) : esc(ref);
};
const literal = (s: string) => esc(s).replace(/\r?\n/g, '<br>');
const mdLiteral = (s: string) => literal(s).replace(/([\\*_~!#\x60\[\]()|])/g, '\\$1');

function affectedWorks(change:RuleUpdate):string[] {
  return [...new Set([...(change.before?.conclusion?.works ?? []),...(change.after?.conclusion?.works ?? [])])];
}
function cardUpdate(plan:Plan,id:string):string {
  const count=plan.ruleUpdates?.changes.filter(c=>affectedWorks(c).includes(id)).length;
  return count ? updateCount(count) : '';
}
function updateSummary(plan:Plan):string {
  const record=plan.ruleUpdates;
  if (!record?.changes.length) return '';
  const count=(kind:RuleUpdate['kind'])=>record.changes.filter(c=>c.kind===kind).length;
  const versions=record.versions.map(v=>esc(v.title)+' · '+(v.before===undefined?'':('v'+v.before+' → '))+(v.after===undefined?'已移除':'v'+v.after)).join('、');
  const works=[...new Set(record.changes.flatMap(affectedWorks))];
  return [versions,'<span data-update-totals>新增 '+count('added')+'、修改 '+count('changed')+'、刪除 '+count('removed')+'</span>',
    works.length?'影響工作卡：'+works.map(id=>updateWorkLink(plan,id)).join('、'):''].filter(Boolean).join('<br>');
}
function updateWorkLink(plan:Plan,id:string, chip = false):string {
  const work=plan.works.find(w=>w.id===id);
  if(work) return link('#'+id,esc(work.name),chip ? {class:'chip'} : {});
  const old=plan.ruleUpdates?.changes.map(c=>c.before?.workNames?.[id]).find(Boolean);
  return esc(old ?? id)+'（原工作卡）';
}
function updateFor(plan:Plan,id:string):RuleUpdate|undefined {
  return plan.ruleUpdates?.changes.find(c=>c.id===id);
}
function changeKind(change: RuleUpdate): ChangeKind {
  if (change.kind !== 'changed') return change.kind;
  const before = change.before!.rule, after = change.after!.rule;
  const sameRule = before.id === after.id && before.doc === after.doc && before.heading === after.heading &&
    before.parent === after.parent && before.text === after.text;
  const images = (rule: SpecRule) => (rule.media ?? []).map(image => image.src);
  const sameImages = JSON.stringify(images(before)) === JSON.stringify(images(after));
  return sameRule && !sameImages ? 'media' : 'changed';
}
function compareSource(change:RuleUpdate,print:boolean):string {
  const old=change.before!, now=change.after!;
  const showMedia=JSON.stringify(old.rule.media??[])!==JSON.stringify(now.rule.media??[]);
  let imageIndex = 0;
  const side=(label:string,snap:ReviewSnapshot)=>{
    const files=showMedia?(snap.rule.media??[]).map(m=>{
      const src=isRuleImage(m.src) && resolveImage(m.src,true);
      if(!src) return '';
      const img='<img src="'+esc(src)+'" alt="'+esc(label+'附圖')+'">';
      return print?img:thumbnail(imageIndex++,img,label+'附圖');
    }).join(''):'';
    return '<div><b>'+label+'</b><p>'+ruleTextHtml(snap.rule)+'</p>'+files+'</div>';
  };
  return '<div class="review-media gallery">'+side('先前',old)+side('目前',now)+'</div>';
}
function ruleGroupStats(rows: readonly CardRule[]): string {
  const counts = grouped(rows, (r) => r.entry.status);
  return Object.entries(R.status).flatMap(([status, [label]]) => {
    const count = counts.get(status)?.length;
    return count ? [label + ' ' + count] : [];
  }).join('、');
}

interface RuleGroupNode<T> {
  group: { key: string; title: string };
  rows: T[];
  items: (T | RuleGroupNode<T>)[];
}

/** 同一文件章節的小標依原文順序建立。同一小標的統計包含它的全部子題。 */
function groupRules<T>(rows: readonly T[], ruleOf: (row: T) => SpecRule): (T | RuleGroupNode<T>)[] {
  const result: (T | RuleGroupNode<T>)[] = [];
  const byPath = new Map<string, RuleGroupNode<T>>();
  for (const row of rows) {
    let items = result;
    const path: string[] = [];
    for (const group of ruleOf(row).groups ?? []) {
      path.push(group.key);
      const key = JSON.stringify(path);
      let branch = byPath.get(key);
      if (!branch) {
        branch = { group, items: [], rows: [] };
        byPath.set(key, branch);
        items.push(branch);
      }
      branch.rows.push(row);
      items = branch.items;
    }
    items.push(row);
  }
  return result;
}

function fullRuleSections(rows: CardRule[]) {
  return [...grouped(rows, ({ rule }) => JSON.stringify([rule.doc, rule.heading])).values()].flatMap((section) => {
    const sections: RuleGroupNode<CardRule>[] = [];
    let ungrouped: RuleGroupNode<CardRule> | undefined;
    for (const item of groupRules(section, (row) => row.rule)) {
      if ('group' in item) {
        sections.push(item);
        ungrouped = undefined;
      } else {
        if (!ungrouped) {
          ungrouped = { group: { key: '', title: item.rule.heading }, rows: [], items: [] };
          sections.push(ungrouped);
        }
        ungrouped.rows.push(item);
        ungrouped.items.push(item);
      }
    }
    return sections;
  });
}

function fullRuleList(plan: Plan, rows: CardRule[], anchors: boolean, includeEvidence = false, print = false, href = '', navigation?: RuleNavigation, referencePrefix = ''): string {
  const sectionStarts = new Set(ledgerSectionIds(rows.map(({ rule }) => rule)).values());
  function renderRule({ rule, entry, citations }: CardRule): string {
    const fields = [
      entry.status === 'remove' ? changeText(entry) : entry.change,
      entry.now && '現況：' + entry.now.text, entry.keep && '要保留',
      entry.port && PORT_LABEL[entry.port], entry.question && entry.question + ' ' + questionTitle(plan, entry.question), entry.note,
    ].filter((s): s is string => typeof s === 'string' && !!s).map(literal);
    for (const ref of entry.references ?? []) {
      if (navigation) fields.push(referenceLinks(ref, navigation, referencePrefix) + (ref.why ? ' · ' + literal(ref.why) : ''));
      else fields.push(literal('引用：' + ref.heading + ' · ' + ref.why));
    }
    for (const cited of citations ?? []) {
      if (!navigation?.isAppendix(cited.doc)) fields.push(esc(cited.id) + ' ' + ruleTextHtml(cited));
    }
    fields.push(...(entry.design ?? []).map(nodeLink));
    if (anchors) fields.push(...ruleReviewRelated(plan, rule.id));
    if (entry.works?.length) fields.push('工作卡：' + entry.works.map((id) => literal(workName(plan, id))).join('、'));
    const update = updateFor(plan,rule.id);
    const compare = anchors && update?.kind === 'changed' ? cardDetails(R.compare+'（2 版）',compareSource(update,true)) : '';
    const anchor = anchors ? ' id="rule-' + esc(rule.id) + '"' : '';
    const evidence = includeEvidence && entry.now?.evidence.length ? evidenceList(entry.now.evidence) : '';
    return '<li data-rule-status="' + esc(entry.status) + '"' + anchor + '>' + statusMark(entry.status) + (update ? updateMark(changeKind(update)) : '') + ' <span class="code-ref">' + esc(rule.id) + '</span> ' + ruleTextHtml(rule, referencePrefix ? undefined : navigation) +
      (anchors && sectionStarts.has(ledgerSectionId(rule)) ? '<span id="' + esc(ledgerSectionId(rule)) + '"></span>' : '') +
      '<br>' + fields.join(' · ') + ruleAnnotations(plan, entry, href) + evidence + compare + '</li>';
  }
  const label = (group: RuleGroupNode<CardRule>) => group.group.title + '（' + ruleGroupStats(group.rows) + '）';
  const list = (items: (CardRule | RuleGroupNode<CardRule>)[]): string => '<ul>' + items.map((item) =>
    'group' in item ? '<li><h5>' + literal(label(item)) + '</h5>' + list(item.items) + '</li>' : renderRule(item),
  ).join('') + '</ul>';
  return fullRuleSections(rows).map(s => cardDetails(label(s), list(s.items),
    print || (anchors && s.rows.some(row => row.entry.annotations?.length)))).join('\n');
}

function evidenceList(evidence: Evidence[]): string {
  const groups = grouped(evidence, (e) => JSON.stringify([e.repo, e.commit, e.file, e.port]));
  return [...groups.values()].map((group) => {
    const first = group[0];
    const symbols = new Set(group.map((e) => '<code>' + esc(e.symbol) + '</code>' + (e.lines ? '（' + e.lines.join('–') + ' 行）' : '')));
    return '<p>' + PORT_LABEL[first.port] + ' · ' + esc(first.repo) + ' · <code>' + esc(first.file) +
      '</code> · <code>' + esc(first.commit) + '</code></p><ul><li>' + [...symbols].join('</li><li>') + '</li></ul>';
  }).join('');
}

function cardProjection(work: Work, all: CardRule[]) {
  const rows = all.filter(({ entry }) => entry.works?.includes(work.id));
  // covers 的子孫仍各有一筆原文；工作卡的短句與證據按實際的規則帳結論各列一次。
  const conclusions = [...grouped(rows, (row) => row.entry.rule).values()];
  const shared = new Map<string, Set<string>>();
  for (const [first] of conclusions) for (const other of first.entry.works ?? []) {
    if (other === work.id) continue;
    const names = shared.get(other) ?? new Set<string>();
    names.add(first.rule.groups?.at(-1)?.title ?? first.rule.heading.split(' › ').at(-1)!);
    shared.set(other, names);
  }
  const designRules = new Map<string, Set<string>>();
  for (const [first] of conclusions) for (const node of first.entry.design ?? []) {
    const ids = designRules.get(node) ?? new Set<string>();
    ids.add(first.entry.rule);
    designRules.set(node, ids);
  }
  const boundNodes = new Set((work.designs ?? []).map(d => d.node));
  const groups = [...grouped(all, row => ledgerSectionKey(row.rule.doc,row.rule.heading)).values()]
    .flatMap(section => reviewGroups(section.map(row => row.rule)));
  return {rows, conclusions, shared, workId: work.id, groups, designRules, boundNodes,
    entries:new Map(all.map(row => [row.rule.id,row.entry]))};
}

function designNodes(plan: Plan, work: Work, view: ReturnType<typeof cardProjection>, print = false, unavailable?: Set<string>, interactive = true) {
  const {designRules, boundNodes} = view;
  const modern = Boolean(interactive && workCardPresentation(plan));
  const refs = (ids: Iterable<string>) => modern ? reportReferences([...ids].map(id=>({kind:'spec',id}))) : [...ids].map(ruleChip).join(' ');
  const node = (ref: string) => nodeLink(ref) + (unavailable?.has(ref) ? ' <small>未附可預覽圖片</small>' : '');
  const design = (work.designs ?? []).map((d) => {
    const name = plan.po?.screens.find((s) => s.id === d.screen)?.name ?? d.screen;
    return (modern ? '<li class="work-design-node-row">' : '<li>') + esc(name) + ' · ' + esc(STATE_LABEL[d.state as ScreenState] ?? d.state) + ' ' + node(d.node) + ' ' + refs(designRules.get(d.node) ?? []) + '</li>';
  });
  for (const [ref, ids] of designRules) if (!boundNodes.has(ref)) {
    design.push((modern ? '<li class="work-design-node-row">' : '<li>') + node(ref) + ' ' + refs(ids) + '</li>');
  }
  if (!design.length) return '';
  if (modern) return reportFold('畫面狀態與設計節點', '<ul data-block="design">'+design.join('')+'</ul><p>'+DESIGN_INSTRUCTION+'</p>',
    {kind:'design-nodes',meta:'（'+design.length+' 筆）',open:print});
  const title = unavailable ? '<h4>畫面狀態與設計節點</h4>' : '<h3>設計稿</h3>';
  return title + '<ul data-block="design">' + design.join('') + '</ul>' +
    cardDetails('設計節點實作要求（1 則）', '<p>' + DESIGN_INSTRUCTION + '</p>', print);
}

function workSection(number: string, title: string, body: string, id?:string, foldMeta?:string, print=false): string {
  if (body && foldMeta) return '<section class="work-section"'+(id?' id="'+esc(id)+'" tabindex="-1" data-card-section':'')+'>'+
    reportFold(title,body,{kind:'section',meta:foldMeta,number,open:print})+'</section>';
  return body ? '<section class="work-section"' + (id ? ' id="'+esc(id)+'" tabindex="-1" data-card-section' : '') +
    '><h3><small>'+number+'</small>'+title+'</h3>'+body+'</section>' : '';
}

function workDesigns(plan: Plan, work: Work, view: ReturnType<typeof cardProjection>, path: string, print: boolean): string {
  const seen = new Set(work.figure?.images.map(image => image.src));
  const shots: string[] = [];
  const unavailable = new Set<string>();
  for (const ref of new Set([...view.boundNodes,...view.designRules.keys()])) {
    const matches = designImages(ref, manifest);
    let available = false;
    for (const image of matches) {
      if (seen.has(image.file)) { available = true; continue; }
      const src = resolveImage(image.file,true);
      if (!src) continue;
      seen.add(image.file);
      available = true;
      shots.push(thumbnail(shots.length,'<img src="'+esc(src)+'" alt="'+esc(image.screen)+'"'+(plan.imageMode==='local' && !print ? ' loading="lazy"' : '')+'>',
        DEVICE_LABEL[image.device]+' · '+image.screen+' · '+image.version));
    }
    if (!available) unavailable.add(ref);
  }
  const names=[...new Set((work.designs ?? []).flatMap(d=>plan.po?.screens.find(s=>s.id===d.screen)?.name ?? []))];
  const description=names.slice(0,2).join('、')+(names.length>2?' 等 '+names.length+' 個畫面':'');
  return {description,body:htmlFigure(work.figure,path+'.figure')+(shots.length ? '<figure class="gallery">'+shots.join('')+'</figure>' : '')+
    designNodes(plan, work, view, print, unavailable), count:(work.figure?.images.length ?? 0)+shots.length, missing:unavailable.size};
}

function cardDetails(title: string, body: string, print = false): string {
  return body ? foldGroup(title, body, print) : '';
}

function cardChanges(plan: Plan, card: ReturnType<typeof cardProjection>, keep: boolean, print = false, markdown = false): string {
  const selected = card.conclusions.filter(([{ entry }]) => keep ? entry.status === 'same' && entry.keep : ['add', 'change', 'remove'].includes(entry.status));
  const byRule = new Map(selected.map(conclusion => [conclusion[0].rule.id, conclusion]));
  const visible = new Set<string>();
  for (const group of card.groups) if (group.rows.some(r => byRule.has(r.id))) {
    for (const id of [...group.parents, group.id]) visible.add(id);
  }
  const ordered = card.groups.filter(g => visible.has(g.id));
  if (!ordered.length) return '';
  const groups = new Map(ordered.map(g => [g.id,g]));
  const modern = Boolean(workCardPresentation(plan) && !markdown);
  const branch = new Map<string,ReviewGroup[]>();
  for (const g of ordered) {
    const parent=g.parents.at(-1) ?? '';
    branch.set(parent,[...(branch.get(parent) ?? []),g]);
  }
  // inScope：外層已用來源標題包起來，分組不再重複寫出這個標題
  const renderGroup = (group:ReviewGroup, inScope=false):string => {
    const section = group.rows.flatMap(r => byRule.has(r.id) ? [byRule.get(r.id)!] : []);

    const compare = !markdown || (!keep && !!plan.works.find(w=>w.id===card.workId)?.resourceReview);
    const columns = keep ? 2 : 3;
    const items = section.map(conclusion => {
      const [{ entry }] = conclusion;
      const text = keep ? '<span>' + literal(entry.now!.text) + '</span>'
        : changeLine(literal(currentBehavior(entry)), literal(targetBehavior(entry)));
      const code = entry.pseudo && (plan.po?.logic.find((l) => l.id === entry.pseudo)?.code ?? entry.pseudo);
      const sources = entry.now?.evidence ?? [];
      const prefix = card.workId + '-' + entry.rule;
      const panels = [
        {id: prefix+'-logic', label: R.pseudo+'（1 段）', body: code ? '<pre><code>'+(markdown ? esc(code) : highlightPseudo(code))+'</code></pre>' : ''},
        {id: prefix+'-evidence', label: R.evidence+'（'+sources.length+' 筆）', body: sources.length ? evidenceList(sources) : ''},
      ].filter(p => p.body);
      const actions = print || markdown ? '' : panels.map(p => secondaryAction(p.id,p.label)).join('');
      const kinds = new Set(conclusion.flatMap(row => {
        const update = updateFor(plan, row.rule.id);
        return update ? [changeKind(update)] : [];
      }));
      const ref = modern ? reportReference({kind:'spec',id:entry.rule},'compact') : ruleChip(entry.rule);
      if (compare) {
        const mark=statusMark(entry.status)+[...kinds].map(updateMark).join('');
        const extra=panels.map(p=>markdown ? cardDetails(p.label,p.body) : expandPanel(p.id,'<strong class="panel-title">'+esc(p.label)+'</strong>'+p.body,print)).join('');
        return '<tbody class="card-rule-line" data-ui-row'+(modern?' id="card-'+esc(prefix)+'" tabindex="-1"':'')+'><tr><th scope="row">'+mark+ref+'</th>'+
          (keep ? '<td data-label="保留的行為">'+text+'</td>' : '<td data-change="now" data-label="'+R.now+'">'+literal(currentBehavior(entry))+'</td>'+
          '<td data-change="target" data-label="'+R.target+'">'+literal(targetBehavior(entry))+'</td>')+'</tr>'+
          (actions||extra?'<tr><td class="tools-cell" colspan="'+columns+'" data-ui-row><div class="ui-row-tools">'+actions+'</div>'+ (markdown ? extra : '<div class="card-panels">'+extra+'</div>')+'</td></tr>':'')+'</tbody>';
      }
      return '<li class="card-rule-line" data-ui-row>'+statusMark(entry.status)+[...kinds].map(updateMark).join('')+' '+text+'<div class="ui-row-tools">'+ruleChip(entry.rule)+actions+'</div>'+
        panels.map(p => markdown ? cardDetails(p.label,p.body) : expandPanel(p.id,p.body,print)).join('')+'</li>';
    }).join('');
    const first = group.descendants[0];
    const title = first.groups?.length ? group.title : first.heading;
    const context = group.parents.length ? '' : first.heading !== title ? ' <small>（' + literal(first.heading) + '）</small>' : '';
    const media = markdown ? '' : reviewMedia(group, groups, card.entries,print,true);
    const table = items ? (compare ? '<table class="work-changes-table"'+(keep ? ' data-keep-table' : '')+' aria-label="'+esc(title)+'"><thead><tr><th scope="col">規則</th>'+ (keep ? '<th scope="col">保留的行為</th>' : '<th scope="col">'+R.now+'</th><th scope="col">'+R.target+'</th>')+'</tr></thead>'+items+'</table>' : '<ul>' + items + '</ul>') : '';
    if (modern) {
      const desc = new Set(group.descendants.filter(r=>byRule.has(r.id)).map(r=>r.id));
      const children = branch.get(group.id) ?? [];
      // 外層已寫出來源標題時，直接屬於該節的規則改稱「本節規則」
      return reportFold(inScope && title===first.heading ? '本節規則' : title,media+table+
        (children.length ? '<div data-card-rule-children>'+children.map(g=>renderGroup(g)).join('')+'</div>' : ''),
        {kind:'rule-group',meta:'（'+desc.size+' 條）'+(!inScope && !group.parents.length && title!==first.heading?' '+first.heading:''),open:print,
          id:'card-'+card.workId+'-'+(keep?'keep-':'change-')+group.id,
          source:{id:group.id,parent:group.parents.at(-1) ?? ''}});
    }
    return '<section class="card-source-group" style="--source-depth:' + group.parents.length + '" ' + sourceGroupAttrs(group) +
      '><h4>' + literal(title) + context + '</h4>' + media + table + '</section>';
  };
  const roots=branch.get('') ?? [];
  // Use actual source headings; consecutive runs preserve the existing source order.
  const runs:{doc:string; heading:string; groups:ReviewGroup[]}[]=[];
  for(const group of roots) {
    const {doc,heading}=group.descendants[0];
    const previous=runs.at(-1);
    if(previous?.doc===doc && previous.heading===heading) previous.groups.push(group);
    else runs.push({doc,heading,groups:[group]});
  }
  const scoped = modern && roots.length>=12 &&
    new Set(runs.map(({doc,heading})=>JSON.stringify([doc,heading]))).size>=2;
  // 只有一個分組的來源章節不另包外層，否則外層與分組會是同一個標題
  const tree = scoped ? runs.map(({heading,groups})=>{
    if (groups.length===1) return renderGroup(groups[0]);
    const count=new Set(groups.flatMap(g=>g.descendants.filter(r=>byRule.has(r.id)).map(r=>r.id))).size;
    return reportFold(heading,groups.map(g=>renderGroup(g,true)).join(''),
      {kind:'rule-scope',meta:'（'+count+' 條）',open:print});
  }).join('') : modern ? roots.map(g=>renderGroup(g)).join('') : '';
  return modern ? '<div data-card-rule-tree data-source-order="'+ordered.map(g=>esc(g.id)).join(' ')+'">'+tree+'</div>'
    : sourceList(ordered,ordered.map(g=>renderGroup(g)).join(''));

}

function workSpecLinks(plan: Plan, work: Work, href: string, markdown: boolean, scope = plan.po ? workPoScope(plan, work) : undefined, casesInCard = false): string {
  if (!scope) return '';
  const categories: [string, string[]][] = [
    ['畫面', scope.screens.map((x) => x.id)], ['資料', scope.data.map((x) => x.id)],
    ['規則', scope.rules.map((x) => x.id)], ['流程', scope.flows.map((x) => x.id)],
    ['邏輯', scope.logic.map((x) => x.id)], ['文案', work.resourceReview ? [] : scope.copy.map((x) => x.id)],
    ['測試情境', casesInCard ? [] : scope.scenarios.map((x) => x.id)],
  ];
  const lines = categories.flatMap(([label, ids]) => ids.length ? ['<li>' + label + '：' +
    ids.map((id) => link(href+'#po-'+id,esc(poItemName(plan,id)||id))).join('、') + '</li>'] : []);
  if (scope.notes.length) {
    const target = reviewVersion(plan) && !crossPortNotes(plan).length ? work.id + '-port-notes' : 'po-ports';
    if (!markdown || target === 'po-ports') lines.push('<li>' + link(href + '#' + target, '各端注意事項') + '</li>');
  }
  if (!work.resourceReview && scope.apis.length) lines.push('<li>API：' + scope.apis.map((id) => {
    const api = plan.apis.find((a) => a.id === id)!;
    return markdown ? '<a href="' + esc(href) + '#api-' + esc(id.slice(1)) + '">' + esc(api.name) + '</a>' : apiChip(api, id);
  }).join('、') + '</li>');
  return lines.length ? '<nav aria-label="共用規格"><h3>共用規格</h3><ul>' + lines.join('') + '</ul></nav>' : '';
}

function mdBlockers(plan: Plan, work: Work, format: (text: string) => string, planHref = ''): string[] {
  const items = work.blockedBy.map(id => link(planHref + '#' + id, literal(questionTitle(plan, id))) + '（' + impactOf(plan, id) + '）');
  if (work.blockedNote) items.push(format(work.blockedNote));
  return items.length ? ['- 卡住的問題', ...items.map(item => '  - ' + item)] : ['- 卡住的問題：無'];
}

/** 完整 Markdown 的規則保留一份可跳轉的原文。單卡匯出則帶該卡各小標的原文與結論。 */
function mdLedgerWork(plan: Plan, w: Work, rows: CardRule[], standalone: boolean, includePo: boolean, planHref: string, resourceWarnings?: PlanIssue[]): string[] {
  const card = cardProjection(w, rows);
  const lines = ['<a id="' + esc(w.id) + '"></a>', '', '### ' + w.id + ' ' + mdLiteral(w.name) + ' ' + stars(w.stars) + cardUpdate(plan,w.id), '',
    mdLiteral(w.summary), '', '**負責與開工**', '', '- 負責：' + mdLiteral(w.owner),
    '- 開工條件：' + mdLiteral(sentences(w.start, w.startNote)), '- 要等：' + mdLiteral(depNames(plan, w)),
    '- 可同時做：' + mdLiteral(parallelText(plan, w, true)),
    ...mdBlockers(plan, w, mdLiteral, standalone ? planHref : ''), ''];
  const basis = [...w.dependsOn.filter((d) => d.basis).map((d) => literal(d.basis!)), ...(w.parallelBasis ? [literal(w.parallelBasis)] : [])];
  if (basis.length) lines.push(cardDetails('分工依據（' + basis.length + ' 筆）', '<ul><li>' + basis.join('</li><li>') + '</li></ul>'));
  const changes = cardChanges(plan, card, false, false, true), keep = cardChanges(plan, card, true, false, true);
  if (changes) lines.push('**要改什麼**', '', changes, '');
  if (keep) lines.push('**要保留的行為**', '', keep, '');
  for (const [peer, names] of card.shared) lines.push(mdLiteral([...names].join('、')) + '的共用規則見 <a href="' +
    esc((standalone ? planHref : '') + '#' + peer) + '">' + literal(workName(plan, peer)) + '</a>。', '');
  lines.push(designNodes(plan,w,card,false,undefined,false));
  if (includePo) lines.push(workLocalBehavior(plan,w,standalone ? planHref : '',true).html,...workModelMarkdown(plan,w,planHref),workResourceTables(plan,w,true,planHref,false,resourceWarnings));
  if (w.keyPoints.length) {
    const point = (i: Item): string => '<li>' + literal(i.text) + ' ' + (i.rules ?? []).map(ruleChip).join(' ') +
      (i.children?.length ? '<ul>' + i.children.map(point).join('') + '</ul>' : '') + '</li>';
    lines.push('**重點**', '', '<ul>' + w.keyPoints.map(point).join('') + '</ul>');
  }
  lines.push('**驗收**', '', ...[...w.acceptance,...decisionExamples(plan,w)].map((a) => '- [ ] ' + mdLiteral(a)), '', '**風險**', '', mdLiteral(w.risk), '');
  if (w.figure) lines.push(cardDetails('工作卡附圖（' + w.figure.images.length + ' 張）', mdFigure(w.figure).join('\n')));
  if (w.sources.length) lines.push(cardDetails('工作卡來源（' + w.sources.length + ' 筆）', mdSources(w.sources).join('\n')));
  if (includePo) lines.push(workSpecLinks(plan, w, planHref, true));
  if (card.rows.length) {
    const index = fullRuleSections(card.rows).map((group) => '<li><a href="#rule-' + esc(group.rows[0].rule.id) + '">' +
      literal(group.group.title) + '</a>（' + ruleGroupStats(group.rows) + '）</li>').join('');
    lines.push(cardDetails('完整規則清單（' + card.rows.length + '）', '<ul>' + index + '</ul>'));
    if (standalone) {
      const navigation = ruleNavigation(rows.map(({ rule }) => rule), doc => referenceDocument(plan, doc));
      lines.push('#### 規則原文', '', fullRuleList(plan, card.rows, true, true, false, planHref, navigation, planHref));
    }
  }
  return [...lines, ''];
}

function mdWork(plan: Plan, w: Work, planHref = ''): string[] {
  const lines: string[] = [`### ${w.id} ${w.name} ${stars(w.stars)}`, ''];
  lines.push(...mdFigure(w.figure));
  lines.push('**這項在做什麼**', '', w.summary, '');
  const depBasis = w.dependsOn.filter((d) => d.basis).map((d) => `  - 依據（${d.id} ${workName(plan, d.id)}）：${d.basis}`);
  const parBasis = w.parallelBasis ? [`  - 依據：${w.parallelBasis}`] : [];
  lines.push(
    '**負責與開工**',
    '',
    `- 負責：${w.owner}`,
    `- 開工條件：${sentences(w.start, w.startNote)}`,
    `- 要等：${depNames(plan, w)}`,
    ...depBasis,
    `- 可同時做：${parallelText(plan, w, true)}`,
    ...parBasis,
    ...mdBlockers(plan, w, text => text, planHref),
    '',
  );
  lines.push('**重點**', '', ...mdItems(w.keyPoints), '');
  if (w.details) lines.push('<details>', `<summary>${w.details.title}</summary>`, '', ...mdBlocks(w.details.blocks), '</details>', '');
  lines.push('**驗收**', '', ...w.acceptance.map((a) => `- [ ] ${a}`), '', '**風險**', '', w.risk, '', ...mdSources(w.sources));
  return lines;
}

/* ───────────── HTML ───────────── */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 正文的行內標記：`code`、**粗體**、[文字](連結)。其餘一律跳脫。 */
export function inline(text: string): string {
  const re = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let out = '';
  let last = 0;
  for (const m of text.matchAll(re)) {
    out += esc(text.slice(last, m.index));
    if (m[1] !== undefined) out += `<code>${esc(m[1])}</code>`;
    else if (m[2] !== undefined) {
      out += link(m[3],esc(m[2]));
    } else out += `<strong>${esc(m[4])}</strong>`;
    last = (m.index ?? 0) + m[0].length;
  }
  return out + esc(text.slice(last));
}

const markBadge = (m: Mark | undefined) => (m ? `<span class="mark ${m}">${MARK_LABEL[m]}</span>` : '');

/** 編輯標記開關；只在 renderHtml({ editable: true }) 且非列印版時開啟。 */
let editableMode = false;

function attrPath(path?: string, drawer = false): string {
  if (!editableMode || !path) return '';
  return ` data-path="${esc(path)}"${drawer ? ' data-edit="drawer"' : ''}`;
}

function attrListPath(path?: string): string {
  if (!editableMode || !path) return '';
  return ` data-list-path="${esc(path)}"`;
}

function wrapText(html: string, path?: string, drawer = false): string {
  if (!editableMode || !path) return html;
  return `<span${attrPath(path, drawer)}>${html}</span>`;
}

/** 規格對照頁的章節錨點與文件名稱；只在產生規格對照頁時設定 */
let traceCtx: { section: (doc: string, heading: string) => string | undefined; title: (doc: string) => string } | undefined;

/** 依據標籤：點了跳到規格對照那一節；滑過看整條鏈 */
function traceChips(traces: Trace[] | undefined): string {
  if (!traces?.length) return '';
  return traces
    .map((t) => {
      const chain = t.map((st) => `${traceCtx?.title(st.doc) ?? st.doc} › ${st.heading}：「${st.quote}」`).join('\n→ ');
      const id = traceCtx?.section(t[0].doc, t[0].heading);
      const label = `依據：${esc(traceLabel(t))}`;
      return id ? `${link(`#${id}`, label, {'class': 'basis', 'title': chain})}` : `<span class="basis" title="${esc(chain)}">${label}</span>`;
    })
    .join('');
}

function htmlItem(item: Item, path?: string, withRules = false): string {
  const closed = path?.startsWith('settled.items[') ? item.closedQuestion : undefined;
  const body = (item.text ? markBadge(item.mark) + wrapText(inline(item.text), path ? path + '.text' : undefined) : '') +
    traceChips(item.trace) + (withRules && item.rules ? item.rules.map(ruleChip).join(' ') : '') +
    (closed ? ' ' + link('#' + closed, `查看 ${esc(closed)} 結案紀錄`) : '');
  const anchor = item.trace?.length && path ? traceAnchor(path) : '';
  return '<li' + (anchor ? ' id="' + esc(anchor) + '"' : '') + '>' + body +
    (item.children ? htmlItems(item.children, path ? path + '.children' : undefined, withRules) : '') + '</li>';
}

function htmlItems(list: Item[], basePath?: string, withRules = false): string {
  return `<ul${attrListPath(basePath)}>${list.map((item, index) =>
    htmlItem(item, basePath ? `${basePath}[${index}]` : undefined, withRules)).join('')}</ul>`;
}

function htmlBlocks(blocks: Block[], basePath?: string): string {
  return blocks
    .map((b, idx) => {
      const p = basePath ? `${basePath}[${idx}]` : undefined;
      switch (b.kind) {
        case 'heading':
          return `<h4${attrPath(p ? `${p}.text` : undefined)}>${inline(b.text)}</h4>`;
        case 'paragraph':
          return `<p${attrPath(p ? `${p}.text` : undefined)}>${inline(b.text)}</p>`;
        case 'list':
          return htmlItems(b.items, p ? `${p}.items` : undefined);
        case 'table':
          return `<table${attrListPath(p ? `${p}.rows` : undefined)}><thead><tr>${b.head
            .map((h, ci) => `<th${attrPath(p ? `${p}.head[${ci}]` : undefined)}>${inline(h)}</th>`)
            .join('')}</tr></thead><tbody>${b.rows
            .map(
              (r, ri) =>
                `<tr>${r
                  .map((c, ci) => `<td${attrPath(p ? `${p}.rows[${ri}][${ci}]` : undefined)}>${inline(c)}</td>`)
                  .join('')}</tr>`,
            )
            .join('')}</tbody></table>`;
        case 'diagram':
          return `<pre class="diagram"${attrPath(p ? `${p}.text` : undefined)}>${esc(b.text)}</pre>`;
        default:
          return '';
      }
    })
    .join('\n');
}

function htmlSources(sources: Source[] | undefined): string {
  if (!sources?.length) return '';
  const parts = sources.map((s) =>
    s.href ? link(s.href,esc(s.label)) : `${esc(s.label)} <code>${esc(s.code ?? '')}</code>`,
  );
  return `<p class="sources">來源：${parts.join(' · ')}</p>`;
}

function htmlResolvedQuestions(plan: Plan, questions: ReturnType<typeof resolvedQuestions>, specMap: boolean): string {
  if (!questions.length) return '';
  return `<h3 id="${resolvedQuestionId}">${resolvedQuestionLabel(questions.length)}</h3>` + questions.map(q => {
    const details = q.details;
    const refs = reportReferences([
      ...(details?.works ?? []).map(id => ({ kind: 'work' as const, id, title: workName(plan, id) })),
      ...(specMap ? details?.rules ?? [] : []).map(id => ({ kind: 'spec' as const, id })),
    ]);
    return `<article class="question resolved-question" id="${esc(q.id)}"><h3><span class="code">${esc(q.id)}</span>${esc(details?.title ?? '')} <span class="mark done">已解決</span></h3><dl class="facts">` +
      (details?.ask ? `<dt>原問題</dt><dd>${inline(details.ask)}</dd>` : '') +
      `<dt>最終決議</dt><dd>${inline(q.result)}</dd>` +
      (refs ? `<dt>相關連結</dt><dd>${refs}</dd>` : '') +
      `</dl>${htmlSources(details?.evidence)}</article>`;
  }).join('');
}

/** 圖片的實際 src。plan.ts 會換成內嵌的 data URI，讓 HTML 單檔也能看到圖。 */
type ImageResolver = (src: string, rasterOnly?: boolean) => string;
let resolveImage: ImageResolver = (src) => src;
/** 原樣嵌入的 HTML（檔名 → 內容）：分組頁與閱讀層；沒給內容的就不嵌入 */
let embedDocs: Record<string, string> = {};
export const ORIGINAL_CARD_TITLE = '原卡：完整欄位與程式證據';

/** 說明小圖示：點一下展開，不用程式也能用（details）。列印時直接展開。 */
let helpIndex = 0;
function tip(content: string, print: boolean): string {
  return helpButton('reader-help-'+(++helpIndex), R.status.info[0], content, print);
}

/** 圖庫：每張圖標裝置；點圖開燈箱，可左右切換同一組的圖。缺的裝置寫原因。 */
function htmlFigure(f: Figure | undefined, basePath?: string): string {
  if (!f) return '';
  const shots = f.images
    .map((img, i) => thumbnail(i,'<img src="'+esc(resolveImage(img.src))+'" alt="'+esc(img.alt)+'" style="max-width:'+(img.width ?? 320)+'px">',DEVICE_LABEL[img.device]))
    .join('');
  const missing = (f.missing ?? [])
    .map(
      (m, i) =>
        `<div class="shot missing"><span class="dev">${DEVICE_LABEL[m.device]}</span>沒有設計稿：${wrapText(
          esc(m.reason),
          basePath ? `${basePath}.missing[${i}].reason` : undefined,
        )}</div>`,
    )
    .join('');
  const version = figureVersionNote(f, manifest);
  return `<figure class="gallery">${shots}${missing}<figcaption>${wrapText(
    inline(f.caption),
    basePath ? `${basePath}.caption` : undefined,
  )}${version ? `<br><span class="ver">版本：${esc(version)}</span>` : ''}</figcaption></figure>`;
}

/** 有 PO 篇幅或任何 API 有後端文件時，才加 API 彈窗與 PO 樣式；其他計畫的輸出不變。 */
const apiPopup = (plan: Plan) => Boolean(plan.po) || plan.apis.some((a) => a.spec);

const workLink = (plan: Plan, id: string) => `${link(`#${id}`, esc(workName(plan, id)))}`;
const questionLink = (plan: Plan, id: string) => `${link(`#${id}`, esc(questionTitle(plan, id)))}`;

interface PageDef {
  id: string;
  nav: string;
  group: string;
  /** 目錄小標題（同一 group 內） */
  sub?: string;
  /** 分組頁：目錄裡直接用分組標題當連結 */
  groupPage?: boolean;
  /** 工作卡有閱讀層，原卡收合在下方 */
  reading?: boolean;
  code?: string;
  /** 只顯示在目錄名稱後的標記 */
  navTag?: string;
  workIndex?: number;
  body: string;
}

/** 範圍表：一列一件事。不做的列灰字；沒有原文依據的標「推論」。 */
function htmlScopeRows(rows: ScopeRow[]): string {
  const body = rows
    .map((r, i) => {
      const basis = r.trace?.length ? traceChips(r.trace) : `<span class="badge infer">推論</span>${wrapText(inline(r.inferred ?? ''), `scope.rows[${i}].inferred`)}`;
      const change = `${r.skip ? '<span class="badge skip">不做</span>' : ''}${wrapText(inline(r.change), `scope.rows[${i}].change`)}`;
      return `<tr id="${traceAnchor(`scope.rows[${i}]`)}"${r.skip ? ' class="skip"' : ''}><td${attrPath(`scope.rows[${i}].area`)}>${inline(r.area)}</td><td${attrPath(`scope.rows[${i}].now`)}>${inline(r.now)}</td><td>${change}</td><td class="basis-col">${basis}</td></tr>`;
    })
    .join('');
  return `<table class="scope-rows" data-block="scope"><colgroup><col style="width:14%"><col style="width:22%"><col style="width:38%"><col style="width:26%"></colgroup><thead><tr><th>區域</th><th>現在</th><th>改成</th><th>依據</th></tr></thead><tbody>${body}</tbody></table>`;
}

function buildPages(plan: Plan, print: boolean, coverage?: CoverageInput, rules?: SpecRule[], resourceWarnings?: PlanIssue[], appendixByDefault = false, copyCsv?: string): PageDef[] {
  const apx = appendixPages(plan);
  const pages: PageDef[] = [];
  const header = `<header class="doc-head"><p class="ticket">${esc(plan.ticket)}</p><h1${attrPath('title')}>${esc(plan.title)}</h1><dl>
<dt>狀態</dt><dd${attrPath('status')}>${inline(plan.status)}</dd>
${
  plan.ruleUpdates ? (plan.ruleUpdates.changes.length ? '<dt>'+R.revision+'</dt><dd>'+updateSummary(plan)+'</dd>' : '') : plan.revision
    ? `<dt>本版變更</dt><dd>${wrapText(esc(plan.revision.label), 'revision.label')}：${wrapText(
        inline(plan.revision.changes),
        'revision.changes',
      )}</dd>`
    : ''
}
${plan.guide ? `<dt>導讀</dt><dd>${link(plan.guide.href ?? '', esc(plan.guide.label))}</dd>` : ''}
</dl>${plan.updateSummary ? '<h2>本次更新</h2><ul>'+updateLines(plan.updateSummary).map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul>' : ''}</header>`;
  const specMap = rules && plan.ledger ? ledgerSpecPage(plan, rules, coverage, print, appendixByDefault)
    : coverage && plan.coverage?.sections ? specMapPage(plan, coverage, print) : '';
  const howTo = specMap && !plan.ledger ? [...HOW_TO_READ, SPEC_MAP_HOW_TO] : readingGuide(plan);
  const legend = plan.ledger ? '<p>' + Object.keys(R.status).map(k => statusMark(k as LedgerEntry['status'])).join(' ') + '</p>' : '';
  const instructions = plan.readingGuide?.length
    ? '<ol class="reading-paths">' + plan.readingGuide.map((row, i) =>
        '<li><div><span aria-hidden="true">' + String(i + 1).padStart(2, '0') + '</span> ' + esc(row.title) + '</div>' +
        '<div>' + esc(row.text) + '<div class="reading-links">' +
        row.links.map(item => link('#' + item.target, esc(item.label))).join('') + '</div></div></li>'
      ).join('') + '</ol><p>' + MARK_LEGEND_HTML + '</p>'
    : (plan.ledger ? '<p>' + [link('#decisions','查看待決事項'),link('#spec-map','逐條審閱規格'),link('#overview','瀏覽工作卡')].join(' · ') + '</p>' : '') +
      '<ul>' + howTo.map(t => '<li>' + inline(t) + '</li>').join('') + '<li>' + MARK_LEGEND_HTML + '</li></ul>';
  pages.push({ id: 'home', nav: '怎麼讀這份', group: '開始', body: header + '<h2>怎麼讀這份</h2>' + instructions + legend });

  const scopeNotes = plan.scope.rationale.length + (plan.scope.sources?.length ?? 0);
  const qRows = ordered(plan)
    .map((q) => {
      const qi = plan.questions.indexOf(q);
      const blocks =
        q.blocks.map((id) => workLink(plan, id)).join('、') ||
        (q.blocksNote ? wrapText(esc(q.blocksNote), `questions[${qi}].blocksNote`) : '');
      const review = q.review;
      const contact = review?.contacts?.map(c => c.who + (c.when ? '（' + c.when + '）' : '')).join(' → ') ?? q.who;
      return `<tr><td><a href="#${q.id}"><span class="qid">${q.id}：</span>${wrapText(
        inline(q.ask),
        `questions[${qi}].ask`,
      )}</a> ${impactTag(q.impact)}</td><td${attrPath(`questions[${qi}].who`)}>${inline(contact)}</td><td>${review ? inline(review.blockedStep) : blocks}</td><td>${link('#'+q.id, '看附錄', {'aria-label': q.id+' 的背景、解除條件與可先做的工作'})}</td></tr>`;
    })
    .join('');
  pages.push({
    id: 'decisions',
    nav: '決策頁',
    group: '開始',
    body: `<h2>決策頁</h2>
<p data-block="counts">${inline(questionIntro(plan))}${plan.crossTeamDraft ? ` 可直接轉貼的版本：${link(plan.crossTeamDraft.href ?? '', esc(plan.crossTeamDraft.label))}` : ''}</p>
${qRows ? `<table class="questions" data-block="questions"><thead><tr><th>問題${fieldHelp('impact-definitions', '影響等級（4 級）', `<ul>${IMPACT_TIPS.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`, print)}</th><th>問誰</th><th>卡住哪些工作</th><th>追蹤</th></tr></thead><tbody>${qRows}</tbody></table>` : ''}
<h3 data-block="scope">範圍</h3>${plan.scope.rows?.length ? htmlScopeRows(plan.scope.rows) : ''}${plan.scope.doing.length ? `<h4><span class="mark done">定案</span>這張單要做</h4>${htmlItems(plan.scope.doing, 'scope.doing')}` : ''}
${plan.scope.notDoing.length ? `<h4>不在這張單</h4>${htmlItems(plan.scope.notDoing, 'scope.notDoing')}` : ''}
${scopeNotes ? '<details'+(print ? ' open' : '')+'><summary>範圍依據（'+scopeNotes+' 筆）</summary>' : ''}${plan.scope.rationale.length ? `<h4>取捨依據</h4>${htmlItems(plan.scope.rationale, 'scope.rationale')}` : ''}${htmlSources(plan.scope.sources)}${scopeNotes ? '</details>' : ''}
${plan.settled.items.length ? `<h3 data-block="settled">已定案的重點</h3>${htmlItems(plan.settled.items, 'settled.items')}${htmlSources(plan.settled.sources)}` : ''}
<h3 data-block="critical">會卡上線的路徑與外部等待</h3>${htmlItems(plan.criticalPath, 'criticalPath')}`,
  });

  const graphGuide = `<ul>${FLOW_TIPS.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;
  const graph = renderBatchFlow(plan.works, { id: 'overview-flow', stars: true, print });
  const starRows = STAR_TABLE.map(([k, v]) => `<tr><td class="stars">${k}</td><td>${esc(v)}</td></tr>`).join('');
  const starTable = `<table class="star-table"><thead><tr><th>星級</th><th>意思</th></tr></thead><tbody>${starRows}</tbody></table>`;
  const starGuide = `<h4>星級怎麼算（${STAR_TABLE.length} 級）</h4>${starTable}`;
  const flowOnly = plan.overviewMode === 'flow';
  const flowHelp = diagramHelp('overview-flow-help', graphGuide + (flowOnly ? starGuide : ''));
  let overview: string;
  if (flowOnly) {
    overview = `<div data-block="overview"><h3>分批流程圖（${plan.works.length} 項工作）${print ? '' : flowHelp.trigger}</h3>
<div data-block="batches">${graph}</div>${print ? starGuide : flowHelp.content}</div>`;
  } else {
    const stages = computeStages(plan.works);
    const finishes = computeFinishStages(plan.works);
    const depLinks = (w: Work) => {
      const a = (id: string) => `${link(`#${id}`, id, {'title': esc(workName(plan, id))})}`;
      const now = w.dependsOn.filter((d) => !d.later).map((d) => (d.part ? `${a(d.id)}<span class="later">（部分）</span>` : a(d.id)));
      const later = w.dependsOn.filter((d) => d.later).map((d) => a(d.id));
      return `${now.join('、') || '—'}${later.length ? ` <span class="later">（串接：${later.join('、')}）</span>` : ''}`;
    };
    const parCell = (w: Work) =>
      w.parallelWith.length ? w.parallelWith.map((id) => `${esc(workName(plan, id))} ${link(`#${id}`, `(${id})`, {'class': 'ref'})}`).join('、') : inline(w.parallelNote ?? '—');
    const wRows = plan.works
      .map((w) => `<tr><td class="code-col">${link(`#${w.id}`, w.id)}</td><td>${link(`#${w.id}`, esc(w.name))}${cardUpdate(plan,w.id)}</td><td class="stars">${stars(w.stars)}</td><td data-block="batches" class="batch ${stageClass(stages.get(w.id) ?? 1)}">${circled(stages.get(w.id) ?? 1)}</td><td class="batch ${stageClass(finishes.get(w.id) ?? 1)}">${circled(finishes.get(w.id) ?? 1)}</td><td>${depLinks(w)}</td><td>${parCell(w)}</td></tr>`)
      .join('');
    overview = `<table class="overview" data-block="overview"><thead><tr><th class="nowrap">代號</th><th>工作</th><th>難度</th><th class="nowrap">批次${tip(esc(STAGE_TIP), print)}</th><th class="nowrap">完成${tip(esc(FINISH_TIP), print)}</th><th class="nowrap">要等${tip(esc(WAIT_TIP), print)}</th><th>可同時做</th></tr></thead><tbody>${wRows}</tbody></table>
${!print ? `<details><summary>分批流程圖（${plan.works.length} 項工作）${flowHelp.trigger}</summary>${graph}</details>${flowHelp.content}` : `<h3>分批流程圖${tip(graphGuide, print)}</h3>${graph}`}
<details class="stars-box"${print ? ' open' : ''}><summary>星級怎麼算（${STAR_TABLE.length} 級）</summary>${starTable}</details>`;
  }
  if(plan.po?.development)pages.push({id:'development-plan',nav:'開發計畫',group:'開始',body:developmentHtml(plan,resolveImage,reviewVersion(plan) ? embeddedPoHtml(plan, inline, print, { manifest, image: resolveImage }) : undefined, print)});
  pages.push({
    id: 'overview',
    nav: '工作總覽',
    group: '開始',
    body: `${reviewVersion(plan) ? '<span id="po-premise"></span>' + (!crossPortNotes(plan).length ? '<span id="po-ports"></span>' : '') + (plan.po?.screens ?? []).map(s => '<span id="po-' + s.id + '"></span>').join('') : ''}<h2>工作總覽</h2>${overview}`,
  });
  if (specMap) pages.push({ id: 'spec-map', nav: '規格對照', group: '開始', body: specMap });

  const rows = plan.ledger === undefined ? undefined : cardRows(plan, rules);
  for (let wi = 0; wi < plan.works.length; wi += 1) {
    const w = plan.works[wi];
    const wp = `works[${wi}]`;
    const group = plan.workGroups?.find((g) => g.works.includes(w.id));
    if (group?.page && embedDocs[group.page.file] !== undefined && plan.works.findIndex((x) => group.works.includes(x.id)) === wi) {
      pages.push({ id: group.page.id, nav: group.name, group: '工作卡', sub: group.name, groupPage: true,
        body: `<h2>${esc(group.name)}</h2>${embedDocument(embedDocs[group.page.file], { print }).markup}` });
    }
    const blocked = blockerList(
      w.blockedBy.map(id => questionLink(plan, id) + ' ' + impactTag(plan.questions.find(q => q.id === id)?.impact ?? 'start')),
      w.blockedNote ? wrapText(inline(w.blockedNote), `${wp}.blockedNote`, true) : '',
    );
    const depTip = w.dependsOn.some((d) => d.basis)
      ? tip(`<ul>${w.dependsOn.filter((d) => d.basis).map((d) => `<li><b>${d.id} ${esc(workName(plan, d.id))}</b>：${inline(d.basis ?? '')}</li>`).join('')}</ul>`, print)
      : '';
    const parTip = w.parallelBasis ? tip(inline(w.parallelBasis), print) : '';
    const startHtml = editableMode
      ? `${wrapText(inline(w.start), `${wp}.start`, true)}${w.startNote ? `${sentenceBreak(w.start)}${wrapText(inline(w.startNote), `${wp}.startNote`, true)}` : ''}`
      : inline(sentences(w.start, w.startNote));
    // 閱讀層取代的原卡區塊只在 HTML 省略；Markdown 仍輸出完整原卡
    const omitted = (part: ReadingOmit) => Boolean(w.reading?.omit?.includes(part) && embedDocs[w.reading.file] !== undefined);
    const intro = `<p class="summary" data-block="summary"${attrPath(`${wp}.summary`)}>${inline(w.summary)}</p>`;
    const sharedPo = rows ? '' : workSpecLinks(plan,w,'',false);
    const coordination = `<h3>負責與開工</h3><dl class="facts" data-block="owner">
<dt>負責${tip(esc(OWNER_TIP), print)}</dt><dd${attrPath(`${wp}.owner`, true)}>${inline(w.owner)}</dd>
${rows && w.ports?.length ? '<dt>負責端</dt><dd>'+w.ports.map(port => PORT_LABEL[port]).join('、')+'</dd>' : ''}
<dt>開工條件</dt><dd data-block="start">${startHtml}</dd>
<dt>要等${depTip}</dt><dd data-block="dependencies"${attrPath(`${wp}.dependsOn`, true)}>${depNames(plan, w, (id) => `${link(`#${id}`, `${id} ${esc(workName(plan, id))}`)}`)}</dd>
<dt>可同時做${parTip}</dt><dd${attrPath(`${wp}.parallelWith`, true)}>${w.parallelWith.map((id) => `${link(`#${id}`, `${id} ${esc(workName(plan, id))}`)}`).join('、')}${w.parallelWith.length && w.parallelNote ? '。' : ''}${w.parallelNote ? wrapText(inline(w.parallelNote), `${wp}.parallelNote`, true) : ''}</dd>
<dt>卡住的問題</dt><dd data-block="blocked"${attrPath(`${wp}.blockedBy`, true)}>${blocked}</dd></dl>
${(!rows || w.keyPoints.length) && !omitted('keyPoints') ? `<h3>重點</h3>${htmlItems(w.keyPoints, `${wp}.keyPoints`, Boolean(rows))}` : ''}
${
  !rows && w.details
    ? `<details${print ? ' open' : ''}${attrListPath(`${wp}.details.blocks`)}><summary>${wrapText(esc(w.details.title),`${wp}.details.title`)}（${w.details.blocks.length} 項）</summary>${htmlBlocks(w.details.blocks, `${wp}.details.blocks`)}</details>`
    : ''
}`;
    const acceptance = `<h3>${rows ? '驗收條件' : '驗收'}</h3><ul class="checks" data-block="acceptance"${attrListPath(`${wp}.acceptance`)}>${w.acceptance
      .map((a, j) => `<li><input type="checkbox" disabled> ${wrapText(inline(a), `${wp}.acceptance[${j}]`)}</li>`)
      .join('')}${decisionExamples(plan,w).map(a => '<li><input type="checkbox" disabled> '+literal(a)+'</li>').join('')}</ul>
<h3>${rows ? '工作風險' : '風險'}</h3><p data-block="risk"${attrPath(`${wp}.risk`)}>${inline(w.risk)}</p>`;
    const sources = htmlSources(w.sources);
    let card: string;
    const reading = w.reading ? embedDocs[w.reading.file] : undefined;
    if (rows) {
      const view = cardProjection(w, rows);
      const projected = plan.po ? projectWorkPo(plan,w) : undefined;
      const scope = projected && omitted('logic') ? {...projected, logic: []} : projected;
      const parts = scope ? workPoSections(plan,w,scope,{inline,print}) : {process:'',notes:'',tests:''};
      const changes = cardChanges(plan, view, false, print), keep = cardChanges(plan, view, true, print);
      const peers = [...view.shared].map(([peer, sections]) => '<p>'+literal([...sections].join('、'))+'的共用規則見 '+workLink(plan,peer)+'。</p>').join('');
      const modern = workCardPresentation(plan);
      const designs = workDesigns(plan,w,view,wp,print);
      const localBehavior = workLocalBehavior(plan,w);
      const countRules = (keep:boolean) => view.conclusions.filter(([{entry}])=>keep ? entry.status==='same' && entry.keep : ['add','change','remove'].includes(entry.status)).length;
      const bucket = (title:string,body:string,keep:boolean) => body ? modern ?
        reportFold(title,body,{kind:'rule-bucket',meta:'（'+countRules(keep)+' 條）',open:print || !keep,block:keep?'keep':'changes'}) :
        '<div data-block="'+(keep?'keep':'changes')+'"><h4>'+title+'</h4>'+body+'</div>' : '';
      const sections = [
        {number:'01',key:'design',title:'設計稿',body:designs.body,foldMeta:modern?'（'+designs.count+' 張圖'+(designs.missing?'，'+designs.missing+' 個節點缺圖':'')+'）'+(designs.description?' '+designs.description:''):undefined},
        {number:'02',key:'flow',title:'關鍵流程與邏輯',body:localBehavior.html+parts.process,foldMeta:modern && scope?'（'+scope.flows.length+' 張流程圖・'+scope.logic.length+' 段邏輯'+(scope.rules.length?'・'+scope.rules.length+' 條共用規則':'')+(localBehavior.count?'・'+localBehavior.count+' 條前端判斷':'')+'）':undefined},
        {number:'03',key:'rules',title:'規則變更',body:bucket('新增與調整',changes,false)+bucket('必須保留',keep,true)+peers},
        {number:'04',key:'resources',title:'實作資料',body:workModelHtml(plan,w,{inline,print})+workResourceTables(plan,w,false,'',print,resourceWarnings)+parts.notes},
        {number:'05',key:'checks',title:'驗收與測試',body:acceptance+parts.tests},
      ].filter(s=>s.body);
      const idFor = (key:string) => w.id + '-section-' + key;
      const toc = !print && modern && sections.length >= 3 ? '<nav class="po-card-toc" aria-label="本工作卡目錄"><b>本卡目錄</b><ul>' +
        [{key:'start',title:'負責與開工'},...sections].map(s=>'<li>'+
          link('#'+idFor(s.key),esc(s.title),{'data-card-jump':''})+'</li>').join('')+'</ul></nav>' : '';
      const components = [intro,toc,(toc ? '<span id="'+idFor('start')+'" tabindex="-1" class="po-card-target"></span>' : '')+coordination,
        ...sections.map(s=>workSection(s.number,s.title,s.body,toc?idFor(s.key):undefined,s.foldMeta,print))];
      if (sources) components.push(cardDetails('工作卡來源（' + w.sources.length + ' 筆）', sources, print));
      components.push(workSpecLinks(plan, w, '', false, scope, true));
      if (view.rows.length) {
        const title = '完整規則清單（' + view.rows.length + '）';
        const content = fullRuleList(plan, view.rows, false, false, print);
        const id = 'card-list-' + w.id;
        components.push(print ? '<h3>' + title + '</h3>' + content :
          '<div data-ui-row>'+secondaryAction(id,title,{'aria-haspopup':'dialog'})+dialog(id,'<h3>'+title+'</h3>',content)+'</div>');
      }
      card = '<div class="work-card-v6">'+components.join('\n')+'</div>';
    } else {
      const parts = reviewVersion(plan) && plan.po ? workPoSections(plan, w, projectWorkPo(plan, w), {inline, print}) : undefined;
      const main = intro + coordination + (parts?.process ?? '') + (plan.po ? workModelHtml(plan,w,{inline,print}) : '') + workResourceTables(plan,w,false,'',print,resourceWarnings) +
        (parts?.notes ?? '') + acceptance + (parts?.tests ?? '') + sources + sharedPo;
      card = w.figure ? `<div class="card"><div>${main}</div>${htmlFigure(w.figure, `${wp}.figure`)}</div>` : main;
    }
    pages.push({
      id: w.id,
      nav: `${w.id} ${w.name}`,
      group: '工作卡',
      sub: plan.workGroups?.find((g) => g.works.includes(w.id))?.name,
      code: w.id,
      workIndex: wi,
      reading: reading !== undefined,
      body: `<h2 data-block="name"${w.resourceReview ? ' data-review-resources' : ''}><span class="code">${w.id}</span>${wrapText(esc(w.name), `${wp}.name`)} <span class="stars" data-block="stars"${attrPath(`${wp}.stars`, true)}>${stars(w.stars)}</span>${cardUpdate(plan,w.id)}</h2>${
        reading === undefined ? card : '<div class="work-reading">' + embedDocument(reading, { print }).markup + '</div>' +
          '<details class="original-card" data-original-card' + (print ? ' open' : '') + '><summary>' + ORIGINAL_CARD_TITLE + '</summary>' + card + '</details>'}`,
    });
  }

  for (const p of poPages(plan, { inline, print, resourceWarnings, modelMedia: {manifest,image:resolveImage}, copyCsv: reviewVersion(plan) ? copyCsv ?? copyCsvName(plan) : undefined })) pages.push({ ...p, group: '共用規格' });

  if (plan.shared.length) {
    const sharedInner = plan.shared
      .map((s, si) => `<h3${attrPath(`shared[${si}].title`)}>${esc(s.title)}</h3>${htmlSection(s, `shared[${si}]`)}`)
      .join('');
    pages.push({
      id: 'shared',
      nav: '共通規則與契約',
      group: '共通',
      body: `<h2>共通規則與契約</h2>${editableMode ? `<div data-list-path="shared">${sharedInner}</div>` : sharedInner}`,
    });
  }
  if (plan.deploy) {
    pages.push({
      id: 'deploy',
      nav: plan.deploy.title,
      group: '共通',
      body: `<h2${attrPath('deploy.title')}>${esc(plan.deploy.title)}</h2>${htmlSection(plan.deploy, 'deploy')}`,
    });
  }

  for (const p of apx) {
    const title = `附錄 ${p.letter}　${p.title}`;
    let body = '';
    if (p.key === 'baseline') {
      const content = plan.baseline.items.map(item => {
        const matches = item.text.match(/\b[a-f0-9]{40}(?:[a-f0-9]{24})?\b/gi);
        if (!matches || editableMode) return htmlItems([item]);
        const label = item.text.replace(/(?:commit\s*)?\b[a-f0-9]{40}(?:[a-f0-9]{24})?\b/gi,'程式版本');
        return htmlItems([{...item,text:label}]) + cardDetails('程式版本（' + matches.length + ' 筆）', '<code>' + matches.map(esc).join('</code>、<code>') + '</code>',print);
      }).join('');
      body = (editableMode ? htmlItems(plan.baseline.items,'baseline.items') : content) + htmlSources(plan.baseline.sources);
    }
    if (p.key === 'questions') {
      const resolved = resolvedQuestions(plan);
      body = `<p>${plan.questions.length ? questionAppendixIntro(plan) : '目前沒有待確認問題。'}${plan.crossTeamDraft && plan.questions.length ? `解除條件就是${link(plan.crossTeamDraft.href ?? '', esc(plan.crossTeamDraft.label))}對應的一列回覆。` : ''}</p>` +
        (resolved.length ? `<p>${link('#' + resolvedQuestionId, resolvedQuestionLabel(resolved.length))}</p>` : '') + ordered(plan)
        .map((q) => {
          const qi = plan.questions.indexOf(q);
          const qp = `questions[${qi}]`;
          const impact = [
            q.blocks.map((id) => workLink(plan, id)).join('、') ||
              (q.blocksNote ? wrapText(esc(q.blocksNote), `${qp}.blocksNote`) : ''),
            q.impactNote ? wrapText(inline(q.impactNote), `${qp}.impactNote`) : '',
          ]
            .filter(Boolean)
            .join(q.blocks.length ? '。' : sentenceBreak(q.blocksNote ?? ''));
          const questionSpecNav = specMap ? '<p class="question-spec-nav" data-structured-rules="' +
            esc(questionRuleIds(plan, q).join(' ')) + '">' +
            '<a data-return-spec hidden>回原規格</a><span data-spec-choices hidden></span>' +
            '<span data-no-spec hidden>目前沒有可定位的規格條目。</span></p>' : '';
          if (q.review && !editableMode) {
            const r = q.review;
            const contacts = r.contacts?.length ? r.contacts.map(c => inline(c.who) + (c.when ? '（' + inline(c.when) + '）' : '')).join(' → ') : inline(q.who);
            const cases = r.cases?.length ? '<ul>' + r.cases.map(c => '<li><b>' + esc(c.label) + '</b> ' + esc([
              c.situation && ((c.example ? '示例　' : '') + c.situation), c.observed, c.ask,
            ].filter(Boolean).join(' ')) + '</li>').join('') + '</ul>' : '';
            const resolves = questionReplies(q);
            const detail = (q.background ? '<p>' + inline(q.background) + '</p>' : '') +
              (resolves.length ? '<h4>回覆需要提供</h4><ul>' + resolves.map(({item,index}) => htmlItem(item, `${qp}.resolve[${index}]`, true)).join('') + '</ul>' : '') + htmlSources(r.evidence);
            const refs = reportReferences([
              ...q.blocks.map(id=>({kind:'work' as const,id,title:plan.works.find(w=>w.id===id)?.name})),
              ...(r.rules ?? []).map(id=>({kind:'spec' as const,id})),
            ]) + ((r.apis ?? []).length ? '<div class="po-question-api">' +
              (r.apis ?? []).map(id=>apiChip(plan.apis.find(a=>a.id===id),id)).join(' ') + '</div>' : '');
            return '<div class="question po-question-review" id="' + q.id + '"><h3><span class="code">' + q.id + '</span>' + esc(q.title) + ' ' + impactTag(q.impact) +
              '</h3><div class="po-question-main"><p class="ask">' + inline(q.ask) + '</p>' + cases + '</div>' + '<dl class="facts"><dt>問誰</dt><dd>' + contacts +
              '</dd><dt>卡在哪</dt><dd>' + inline(r.blockedStep) + '</dd>' +
              (refs ? '<dt>相關連結</dt><dd>' + refs + '</dd>' : '') +
              (q.canDoNow?.trim() ? '<dt>可先做</dt><dd>' + inline(q.canDoNow) + '</dd>' : '') + '</dl>' +
              (detail ? '<details' + (print ? ' open' : '') + '><summary>背景、依據與回覆條件（' + (Number(Boolean(q.background)) + resolves.length + (r.evidence?.length ?? 0)) + ' 筆）</summary>' + detail + '</details>' : '') +
              questionSpecNav + '</div>';
          }
          const resolveHtml =
            q.resolve.length === 1 && !q.resolve[0].children
              ? `<dd${attrListPath(`${qp}.resolve`)}>${wrapText(inline(q.resolve[0].text), `${qp}.resolve[0].text`)}</dd>`
              : `<dd>${htmlItems(q.resolve, `${qp}.resolve`)}</dd>`;
          return `<div class="question" id="${q.id}"><h3><span class="code">${q.id}</span>${wrapText(esc(q.title), `${qp}.title`)} ${impactTag(q.impact)}</h3><p class="ask"${attrPath(`${qp}.ask`)}>${inline(q.ask)}</p><dl class="facts">
<dt>問誰</dt><dd${attrPath(`${qp}.who`)}>${inline(q.who)}</dd><dt>影響</dt><dd>${impact}</dd>${
            q.background ? `<dt>背景</dt><dd${attrPath(`${qp}.background`)}>${inline(q.background)}</dd>` : ''
          }
<dt>解除</dt>${resolveHtml}${!reviewVersion(plan) || q.canDoNow?.trim() ?
  `<dt>可先做</dt><dd${attrPath(`${qp}.canDoNow`)}>${inline(q.canDoNow ?? '')}</dd>` : ''}</dl>${questionSpecNav}</div>`;
        })
        .join('') + htmlResolvedQuestions(plan, resolved, Boolean(specMap));
    }
    if (p.key === 'commands' && plan.commands) body = htmlSection(plan.commands, 'commands');
    if (p.key === 'requirements') {
      body = `<table><thead><tr><th class="nowrap">代號</th><th>需求</th><th>預期結果</th><th>負責的工作</th></tr></thead><tbody>${plan.requirements
        .map(
          (r, ri) =>
            `<tr id="${r.id}"><td class="code-col">${r.id}</td><td${attrPath(`requirements[${ri}].name`)}>${esc(r.name)}</td><td${attrPath(`requirements[${ri}].expected`)}>${inline(r.expected)}</td>${
              r.worksNote
                ? `<td${attrPath(`requirements[${ri}].worksNote`)}>${inline(r.worksNote)}</td>`
                : `<td>${r.works.map((id) => workLink(plan, id)).join('、')}</td>`
            }</tr>`,
        )
        .join('')}</tbody></table>`;
    }
    if (p.key === 'codes') {
      const row = (code: string, name: string, href?: string) => `<tr><td><code>${esc(code)}</code></td><td>${href ? `${link(href, esc(name))}` : esc(name)}</td></tr>`;
      body = `<p>${APPENDIX_CODES_INTRO}</p><table><thead><tr><th class="nowrap">代號</th><th>名稱</th></tr></thead><tbody>${[
        ...plan.works.map((w) => row(w.id, w.name, `#${w.id}`)),
        ...plan.questions.map((q) => row(q.id, q.title, `#${q.id}`)),
        ...plan.requirements.map((r) => row(r.id, r.name, `#${r.id}`)),
        ...plan.apis.map((a) => (apiPopup(plan) ? `<tr id="api-${esc(a.id.slice(1))}"><td><code>${esc(a.id)}</code></td><td>${apiChip(a, a.id)} <code>${esc(apiPath(a))}</code></td></tr>` : row(a.id, `${a.name} ${apiPath(a)}`))),
      ].join('')}</tbody></table>`;
    }
    pages.push({ id: `appendix-${p.key}`, nav: title, group: '附錄', body: `<h2>${esc(title)}</h2>${body}` });
  }
  if (rules && plan.ledger && selectReviewRules(plan, rules).some(rule => referenceDocument(plan, rule.doc, appendixByDefault))) {
    const title = '附錄 ' + String.fromCharCode(65 + apx.length) + '　' + REFERENCE_APPENDIX_LABEL;
    pages.push({ id: REFERENCE_APPENDIX_ID, nav: title, group: '附錄',
      body: ledgerSpecPage(plan, rules, coverage, print, appendixByDefault, title) });
  }
  return arrange(plan,pages,print);
}

function htmlSection(s: Section, basePath?: string): string {
  const blocksHtml = htmlBlocks(s.blocks, basePath ? `${basePath}.blocks` : undefined);
  return `${htmlFigure(s.figure, basePath ? `${basePath}.figure` : undefined)}${
    editableMode && basePath ? `<div data-list-path="${esc(basePath)}.blocks">${blocksHtml}</div>` : blocksHtml
  }${htmlSources(s.sources)}`;
}

const READING_CSS = `
.reading-paths{list-style:none;padding:0;margin:0 0 var(--s4)}
.reading-paths>li{display:grid;grid-template-columns:12em minmax(0,1fr);gap:var(--s3);margin:0;padding:var(--s3) var(--s2);border-top:var(--hairline) solid var(--line);break-inside:avoid}
.reading-paths>li:last-child{border-bottom:var(--hairline) solid var(--line)}
.reading-paths>li>div:first-child{font-size:var(--group);font-weight:var(--medium)}
.reading-paths span{margin-right:var(--s2);font-variant-numeric:tabular-nums;color:var(--accent)}
.reading-links{display:flex;flex-wrap:wrap;gap:var(--s1) var(--s4);margin-top:var(--s1)}
.reading-links a{font-weight:var(--medium);max-width:100%}
.reading-links a::after{content:' →'}
@media(max-width:860px){.reading-paths>li{grid-template-columns:minmax(0,1fr);gap:var(--s1);padding-inline:0}.reading-links a{padding-block:var(--s1)}}
`;
const CSS = `.card-rule-line{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--s1) var(--s2);margin-block:var(--s2)}.card-rule-line>details{margin:0;min-width:0}.card-rule-line>details[open]{flex-basis:100%}.card-rule-list{max-width:min(52rem,94vw);max-height:85vh;overflow:auto;overflow-wrap:anywhere;border:1px solid var(--line);border-radius:10px;padding:var(--s4)}.card-rule-list>button{float:right}.card-rule-list::backdrop{background:color-mix(in srgb,var(--ink) 33%,transparent)}
.spec-map{margin-top:var(--s2)}.sm-sec{border:1px solid var(--line);border-radius:10px;margin:var(--s2) 0;overflow:hidden}.sm-sec.lv3{margin-left:var(--s4)}.sm-sec.lv4{margin-left:var(--s8)}.sm-sec.done{opacity:.6}.sm-head{display:flex;flex-wrap:wrap;align-items:center;gap:var(--s1) var(--s3);padding:var(--s2) var(--s3);background:var(--soft)}.sm-head label{display:flex;align-items:center;gap:var(--s2);font-weight:var(--medium)}.sm-parent{font-size:var(--small);color:var(--muted)}.sm-open{font-size:var(--small);margin-left:auto}.sm-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);border-top:1px solid var(--line)}.sm-pair>div{padding:var(--s2) var(--s3);min-width:0}.sm-spec{border-right:1px solid var(--line)}.sm-lab{margin:0 0 var(--s1);font-size:var(--small);color:var(--muted)}.sm-pair blockquote{margin:0;padding:0;border:0;overflow-wrap:anywhere}.sm-pair p{margin:0 0 var(--s1);overflow-wrap:anywhere}.sm-ref{margin-top:var(--s2);padding:var(--s2) var(--s2);border:1px dashed var(--line);border-radius:8px}.sm-rel,.sm-note{margin:0;padding:var(--s2) var(--s3);border-top:1px solid var(--line);font-size:var(--small)}.sm-ref .sm-note{border:0;padding:var(--s1) 0 0}.sm-progress{font-size:var(--small);color:var(--muted)}.chip{display:inline-block;font-size:var(--small);padding:var(--s1) var(--s2);margin:var(--s1) var(--s1) var(--s1) 0;border-radius:6px;background:var(--soft)}.basis{display:inline-block;font-size:var(--small);padding:0 var(--s1);margin-left:var(--s1);border-radius:6px;background:var(--soft);white-space:nowrap}.badge{display:inline-block;font-size:var(--small);padding:0 var(--s1);margin-right:var(--s1);border-radius:6px;background:var(--soft);color:var(--ink)}.badge.warn,.badge.infer{background:var(--soft);color:var(--act)}.badge.miss{background:var(--soft);color:var(--act)}.badge.skip{background:var(--soft);color:var(--muted)}.miss{color:var(--act)}.scope-rows{table-layout:fixed;width:100%}.scope-rows td{overflow-wrap:anywhere}.scope-rows tr.skip td{color:var(--muted)}.scope-rows td.basis-col .basis{margin:var(--s1) var(--s1) var(--s1) 0;white-space:normal}.sm-record{margin-top:var(--s6);font-size:var(--small);color:var(--muted)}.sm-record summary{cursor:pointer}.code-ref{font-family:ui-monospace,monospace;font-size:var(--small);color:var(--muted)}


*{box-sizing:border-box}
body{margin:0;color:var(--ink);font:var(--body)/var(--leading) -apple-system,BlinkMacSystemFont,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;background:var(--paper)}
a[href]{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
code{font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--soft);padding:var(--s1) var(--s1);border-radius:4px}
.toc{position:fixed;inset:0 auto 0 0;width:var(--nav);overflow:auto;border-right:1px solid var(--line);background:var(--soft);padding:var(--s4) var(--s4)}
.toc .t-ticket{font-size:var(--small);color:var(--muted);margin:0}.toc .t-title{font-weight:var(--bold);margin:var(--s1) 0 var(--s4);line-height:1.4}
.toc h5{margin:var(--s4) 0 var(--s1);font-size:var(--small);letter-spacing:.08em;color:var(--muted)}
.toc h6{margin:var(--s3) 0 var(--s1);padding:0 var(--s2);font-size:var(--small);font-weight:var(--medium);color:var(--ink)}
.toc a{display:flex;justify-content:space-between;gap:var(--s2);padding:var(--s1) var(--s2);border-radius:6px;color:var(--ink);font-size:var(--small);line-height:1.45}
.toc a:hover{background:var(--soft);text-decoration:none}.toc a .s{color:var(--act);font-size:var(--small);white-space:nowrap}.toc a small{font-size:inherit;color:var(--muted);white-space:nowrap}
main{margin-left:var(--nav);padding:var(--s8) var(--s8) var(--s8);max-width:calc(var(--nav) + 1120px)}
.js .page{display:none}.js .page.active{display:block}
.no-js .page{border-bottom:1px solid var(--line);padding-bottom:var(--s8);margin-bottom:var(--s8)}.no-js .pager{display:none}
.page,.question,tr[id]{scroll-margin-top:var(--s6)}
.toc a.current{background:var(--soft);color:var(--accent);font-weight:var(--medium)}
h1{font-size:var(--page);margin:0 0 var(--s3);line-height:1.35}h2{font-size:var(--page);margin:0 0 var(--s4);line-height:1.4}
h3{font-size:var(--section);margin:var(--s6) 0 var(--s2)}h4{font-size:var(--group);font-weight:var(--medium);margin:var(--s4) 0 var(--s1)}
.doc-head .ticket{margin:0;color:var(--muted)}.doc-head dl{display:grid;grid-template-columns:5em 1fr;gap:var(--s1) var(--s3);margin:0 0 var(--s8);padding:var(--s4) var(--s4);background:var(--soft);border-radius:10px}
.doc-head dt{color:var(--muted)}.doc-head dd{margin:0}
ul{padding-left:var(--s6);margin:var(--s1) 0}li{margin:var(--s1) 0}li>ul{margin:var(--s1) 0}
table{border-collapse:collapse;width:100%;margin:var(--s2) 0 var(--s4);font-size:var(--body)}
th,td{border-bottom:1px solid var(--line);padding:var(--s2) var(--s2);text-align:left;vertical-align:top}th{background:var(--soft);font-weight:var(--medium)}
.stars{color:var(--act);letter-spacing:1px;font-size:var(--small);white-space:nowrap}
.summary{font-size:var(--body);margin:0 0 var(--s2)}
dl.facts{display:grid;grid-template-columns:6.5em 1fr;gap:var(--s1) var(--s3);margin:var(--s2) 0}dl.facts dt{color:var(--muted)}dl.facts dd{margin:0}
.card{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:var(--s8);align-items:start}
.card figure{margin:0}
.card .shot{max-height:440px;overflow:hidden;border-radius:8px}
.card button.shot>.dev::after{content:'點擊看完整畫面';margin-inline-start:var(--s2);color:var(--muted)}
figure{margin:var(--s3) 0 var(--s4)}figure img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:8px;margin-bottom:var(--s2)}
figcaption{font-size:var(--small);color:var(--muted);line-height:1.6}
main>section>figure{display:flex;flex-wrap:wrap;gap:var(--s3);align-items:flex-start}main>section>figure figcaption{flex-basis:100%}
details{margin:var(--s4) 0;border:1px solid var(--line);border-radius:10px;padding:var(--s1) var(--s4);background:var(--soft)}
summary{cursor:pointer;padding:var(--s2) 0;font-weight:var(--medium);color:var(--muted)}details[open] summary{border-bottom:1px solid var(--line);margin-bottom:var(--s2)}
pre.diagram{font:13px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--soft);padding:var(--s3) var(--s4);border-radius:8px;overflow:auto}
ul.checks{list-style:none;padding-left:0}ul.checks li{display:flex;gap:var(--s2);align-items:flex-start}ul.checks input{margin-top:var(--s2)}
.mark{display:inline-block;font-size:var(--small);line-height:1.6;padding:0 var(--s2);margin-right:var(--s1);border-radius:10px;font-weight:var(--medium);vertical-align:1px}
.mark.done{background:var(--soft);color:var(--accent)}.mark.suggest{background:var(--soft);color:var(--warn)}.mark.open{background:var(--soft);color:var(--open)}
.tag{font-size:var(--small);color:var(--muted);border:1px solid var(--line);border-radius:10px;padding:0 var(--s1)}
.tag.imp-start{color:var(--act);background:var(--soft);border-color:var(--line)}.tag.imp-part{color:var(--act);background:var(--soft);border-color:var(--line)}
.tag.imp-finish{color:var(--muted);background:var(--soft);border-color:var(--line)}.tag.imp-later{color:var(--muted);background:var(--soft);border-color:var(--line)}
figcaption .ver{color:var(--muted)}
.question{padding:var(--s1) 0 var(--s3);border-bottom:1px solid var(--line)}.question .ask{margin:0 0 var(--s1)}
.sources{font-size:var(--small);color:var(--muted);margin-top:var(--s6)}
.note{font-size:var(--small);color:var(--muted)}
td.batch{font-size:var(--page);line-height:1;color:var(--sc,var(--ink));text-align:center}
.batch{--sc:var(--muted)}.qid{font-weight:var(--bold);margin-right:var(--s1)}a.ref{font:var(--small) ui-monospace,SFMono-Regular,Menlo,monospace}
details.tip{display:inline-block;position:relative;margin:0 0 0 var(--s1);padding:0;border:0;border-radius:0;background:none;vertical-align:1px;font-weight:var(--normal)}
details.tip>summary,details.tip[open]>summary{padding:0;margin:0;border:0}
details.tip>summary{list-style:none;display:inline-grid;place-items:center;width:17px;height:17px;border-radius:50%;background:var(--soft);color:var(--muted);font:700 11px/1 sans-serif;cursor:pointer;padding:0}
details.tip>summary::-webkit-details-marker{display:none}details.tip[open]>summary{background:var(--accent);color:var(--paper);border:0;margin:0}
.tip-body{position:absolute;z-index:20;top:24px;left:-12px;width:320px;padding:var(--s2) var(--s3);background:var(--paper);border:1px solid var(--line);border-radius:10px;box-shadow:0 8px 24px color-mix(in srgb,var(--ink) 12%,transparent);font-size:var(--small);line-height:1.7;color:var(--ink);text-align:left;white-space:normal}
.tip-body ul{margin:0;padding-left:var(--s4)}
details.stars-box{max-width:520px}
.gallery{display:flex;flex-direction:column;gap:var(--s3)}
.shot{position:relative;display:block;padding:0;border:0;background:none;cursor:zoom-in;text-align:left}
.shot img{display:block;margin-bottom:0}.shot .dev{display:block;color:var(--muted);font-size:var(--small);padding-block:var(--s1)}
.shot.missing{cursor:default;border:1px dashed var(--line);border-radius:8px;padding:var(--s8) var(--s3) var(--s3);font-size:var(--small);color:var(--muted)}
main>section>.gallery{flex-direction:row;flex-wrap:wrap;align-items:flex-start}main>section>.gallery figcaption{flex-basis:100%}
body.lb-open{overflow:hidden}
/* Bound the header, image viewport and thumbnail strip to separate rows of the dialog. */
.lightbox{position:fixed;inset:var(--s2);margin:auto;z-index:50}
.ui-dialog.lightbox{
  inline-size:min(calc(100% - 2 * var(--s2)),var(--content));
  block-size:calc(100% - 2 * var(--s2));
  max-inline-size:none;max-block-size:none;padding:0;overflow:hidden
}
.lightbox[open]{display:grid;grid-template-columns:auto minmax(0,1fr) auto;grid-template-rows:auto minmax(0,1fr) auto}
.lightbox:not([open]){display:none}
.ui-dialog.lightbox>header{
  grid-column:1/-1;grid-row:1;align-items:center;margin:0;
  padding:var(--s2) var(--s3);border-block-end:var(--hairline) solid var(--line)
}
.lb-main{
  grid-column:2;grid-row:2;min-inline-size:0;min-block-size:0;margin:0;
  display:grid;grid-template-rows:minmax(0,1fr);
  padding:var(--s2);text-align:center
}
.lb-image{display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);place-items:center;min-inline-size:0;min-block-size:0;overflow:hidden}
.lb-image img{display:block;max-inline-size:100%;max-block-size:100%;inline-size:auto;block-size:auto;object-fit:contain;margin:0;border:0}
.lb-image img{cursor:zoom-in}
.lightbox.zoomed .lb-image{display:block;overflow:auto;overscroll-behavior:contain}
.lightbox.zoomed .lb-image img{max-inline-size:none;max-block-size:none;margin-inline:auto;cursor:zoom-out}
.lightbox.tall .lb-image{display:block;overflow-y:auto;overscroll-behavior:contain}
.lightbox.tall .lb-image img{max-block-size:none;margin-inline:auto}
.lb-title{
  overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;
  -webkit-line-clamp:2;overflow:hidden
}
.lb-prev,.lb-next{
  grid-row:2;align-self:center;min-inline-size:var(--s8);min-block-size:var(--s8);
  padding:0;border:0;border-radius:var(--s2);background:var(--soft);
  color:var(--ink);font-size:var(--page);line-height:1;cursor:pointer
}
.lb-prev{grid-column:1;margin-inline-start:var(--s1)}
.lb-next{grid-column:3;margin-inline-end:var(--s1)}
.lightbox.single .lb-prev,.lightbox.single .lb-next,.lightbox.single .lb-thumbs{display:none}
.lightbox.single .lb-main{grid-column:1/-1}
.lb-thumbs{
  grid-column:1/-1;grid-row:3;min-inline-size:0;display:flex;justify-content:safe center;
  align-items:flex-start;gap:var(--s2);padding:var(--s2) var(--s3);overflow-x:auto;
  border-block-start:var(--hairline) solid var(--line);overscroll-behavior-inline:contain
}
.lb-thumbs button{
  flex:none;inline-size:calc(var(--s8) * 3);min-inline-size:0;display:flex;flex-direction:column;
  align-items:center;gap:var(--s1);padding:var(--s1);border:var(--hairline) solid transparent;
  background:var(--paper);color:var(--ink);border-radius:var(--s2);cursor:pointer
}
.lb-thumbs button[aria-current=true]{border-color:var(--link);background:var(--soft)}
.lb-thumbs button span{inline-size:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--small)}
.lightbox .lb-thumbs img{
  display:block;inline-size:100%;block-size:calc(var(--s8) * 2);object-fit:contain;
  object-position:center;border:0;margin:0
}
.nowrap{white-space:nowrap}.later{color:var(--muted)}
.code{display:inline-block;font:600 14px/1 ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--soft);color:var(--muted);border-radius:6px;padding:var(--s1) var(--s2);margin-right:var(--s2);vertical-align:3px}
h3 .code{font-size:var(--small);padding:var(--s1) var(--s2)}td.code-col{font:600 13px ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap}
.star-table{width:auto}.star-table td.stars{padding-right:var(--s6)}
.pager{display:flex;justify-content:space-between;margin-top:var(--s8);padding-top:var(--s4);border-top:1px solid var(--line);font-size:var(--small)}
button.field-help{display:inline-flex;align-items:center;justify-content:center;flex:none;margin-inline-start:var(--s1);padding:0;width:var(--section);height:var(--section);border:var(--hairline) solid var(--line);border-radius:50%;background:var(--soft);color:var(--muted);font-size:var(--small);font-weight:var(--medium);line-height:1;cursor:pointer;vertical-align:middle}
button.field-help:hover{color:var(--ink);border-color:var(--muted)}
dt:has(>.field-help){display:flex;align-items:center;gap:var(--s1)}dt>.field-help{margin-inline-start:0}
th:has(>.field-help){white-space:nowrap}
[data-page="work"] .summary{max-width:76ch;line-height:var(--leading)}
[data-page="work"] dl.facts{padding:var(--s4);gap:var(--s2) var(--s4);background:var(--soft);border-radius:var(--s2);grid-template-columns:6.5em minmax(0,1fr)}
[data-page="work"] dl.facts dt{color:var(--muted)}
.field-guide[popover]{box-sizing:border-box;max-width:min(32rem,92vw);max-height:80vh;overflow:auto;padding:var(--s4) var(--s6);border:1px solid var(--line);border-radius:12px;box-shadow:0 8px 30px color-mix(in srgb,var(--ink) 19%,transparent);color:var(--ink);background:var(--paper);text-align:left;font-size:var(--body);font-weight:var(--normal);line-height:1.6}
.field-guide[popover]::backdrop{background:color-mix(in srgb,var(--ink) 13%,transparent)}.field-guide li+li{margin-top:var(--s2)}.po-title{display:flex;align-items:center;gap:var(--s1);margin-block-end:var(--s4)}.po-title h2{margin:0}
.toc-menu{border:0;padding:0;margin:0}.toc-menu>summary{cursor:pointer;font-weight:var(--medium)}
@media (min-width:901px){.toc-menu>summary{display:none}}
@media (max-width:900px){.toc:has(.toc-menu){padding:var(--s2) var(--s4)}.toc:has(.toc-menu) .t-ticket,.toc:has(.toc-menu) .t-title{display:inline;margin-right:var(--s2)}.toc-menu{margin-top:var(--s1)}}
@media (max-width:1100px){.card{grid-template-columns:minmax(0,1fr)}.card figure{position:static;max-width:340px}}
/* 寬螢幕可收合目錄；窄螢幕沿用上方的目錄選單 */
.toc-toggle{position:fixed;z-index:30;top:var(--s3);left:calc(var(--nav) - 32px - var(--s3));display:grid;place-items:center;width:32px;height:32px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--muted);cursor:pointer}
.toc-toggle:hover{background:var(--line);color:var(--ink)}.toc-toggle svg{width:18px;height:18px;display:block}
.no-js .toc-toggle{display:none}
@media (min-width:901px){.toc:has(+.toc-toggle) .t-ticket{padding-inline-end:calc(var(--s8) + var(--s3))}
.toc-collapsed .toc{transform:translateX(-100%);visibility:hidden}.toc-collapsed .toc-toggle{left:var(--s3);background:var(--paper)}
.toc-collapsed main{margin-inline:auto;max-width:calc(1120px + 2 * var(--s6));padding-inline:calc(var(--s8) + var(--s6))}}
@media (min-width:901px) and (prefers-reduced-motion:no-preference){.toc-ready .toc{transition:transform .2s ease,visibility .2s}.toc-ready .toc-toggle{transition:left .2s ease}}
@media (max-width:900px){.toc-toggle{display:none}}
@media (max-width:900px){.toc{position:static;width:auto;border-right:0;border-bottom:1px solid var(--line)}main{margin-left:0;padding:var(--s6) var(--s4)}}
`;

const LEDGER_MAP_CSS = `
.rule-filters{display:flex;flex-wrap:wrap;gap:var(--s1);margin:var(--s2) 0 var(--s4)}
.rule-filters button{font:inherit;font-size:var(--small);border:1px solid var(--line);border-radius:5px;background:var(--paper);padding:var(--s1) var(--s3);cursor:pointer}
.rule-filters button[aria-pressed=true]{color:var(--paper);background:var(--muted);border-color:var(--muted)}
[data-ledger-map] [hidden]{display:none!important}
.no-js .rule-filters,.no-js [data-ledger-map] .sm-progress,.no-js [data-ledger-map] .sm-done{display:none}
.rule-section,.rule-row{padding:0;overflow-wrap:anywhere;min-width:0}
.rule-reference-id{display:inline-block;max-width:100%;overflow-wrap:anywhere}
.rule-section .sm-head{font-weight:var(--normal);gap:var(--s1) var(--s2)}
.rule-section>.sm-head::before,.group-line::before{content:'▸';color:var(--muted)}.rule-section[open]>.sm-head::before,.rule-group[aria-expanded=true] .group-line::before{content:'▾'}
.rule-section .sm-title{font-weight:var(--medium)}.rule-stats,.rule-group small{color:var(--muted);font-size:var(--small);font-weight:var(--normal)}
.card-source-group[data-source-parent]:not([data-source-parent=""]){margin-inline-start:calc(var(--source-depth, 1) * var(--s3))}
.review-heading{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:var(--s2);padding:var(--s2) var(--s3);border-top:1px solid var(--line);background:var(--soft)}
.review-heading[data-original]{grid-template-columns:minmax(0,1fr) auto auto}
@media(min-width:801px){[data-removed] .rule-summary>span:nth-child(2){grid-column:span 2}}
.review-heading>details{min-width:0;margin:0;padding:0;border:0;border-radius:0;background:transparent}.review-heading label{white-space:nowrap}.review-heading input{flex:none}
.review-group[data-source-parent]:not([data-source-parent=""])>.review-heading{--group-step:var(--s6);background:var(--paper)}
@media(max-width:800px){.review-group[data-source-parent]:not([data-source-parent=""])>.review-heading{--group-step:var(--s4)}}
/* Keep space for long titles even in a deeply nested outline. */
.review-group:not([data-source-parent=""])>.review-heading>details{margin-inline-start:min(calc(var(--source-depth) * var(--group-step)),calc(45% * var(--source-depth) / (var(--source-depth) + 2)))}
.review-heading>details>.rule-group{background:transparent;border:0;margin:0;padding-block:var(--s1);list-style:none}
.group-line{position:relative;display:grid;min-width:0;max-inline-size:100%;grid-template-columns:auto minmax(0,1fr);gap:var(--s2);align-items:baseline}
.review-group:not([data-source-parent=""])>.review-heading .group-line::after{content:'';position:absolute;inset-inline-start:calc(-1 * var(--s3));inset-block-start:0;inline-size:var(--s2);block-size:.85em;border-inline-start:var(--hairline) solid var(--line);border-block-end:var(--hairline) solid var(--line)}
.group-context{grid-column:1/-1;color:var(--muted);font-size:var(--small);font-weight:var(--normal);padding-inline-start:min(calc(var(--source-depth) * var(--group-step)),25%)}
.rule-group{min-width:0;flex:1;text-align:start;display:flex;align-items:baseline;flex-wrap:wrap;gap:var(--s1) var(--s2);border:0;background:none;color:var(--ink);font:inherit;font-weight:var(--medium);cursor:pointer}
.rule-group small{margin-inline-start:auto;text-align:end}.review-body{padding:var(--s2) var(--s3)}
.gallery.review-media{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--s3);margin:0 0 var(--s3);padding:0}
.media-column{display:grid;gap:var(--s1);align-content:start;min-width:0}.media-column>b,.column-titles{color:var(--muted);font-size:var(--small)}
.media-column .shot{justify-self:start;max-width:100%;border:1px solid var(--line);border-radius:5px;overflow:hidden}
.media-column img{display:block;width:auto;max-width:100%;height:auto;max-height:160px;object-fit:contain;margin:0}
.media-column .shot .dev{padding-inline:var(--s1);background:var(--soft);color:var(--ink)}
.question-spec-nav [hidden]{display:none}.question-spec-nav a{overflow-wrap:anywhere}.review-missing{color:var(--muted);font-size:var(--small)}.spec-map .rule-row{padding:var(--s2) 0;border-top:1px solid var(--line)}
.rule-summary{display:grid;grid-template-columns:var(--columns);align-items:start;gap:0;font-weight:var(--normal)}
.rule-summary>span{min-width:0}.column-titles{font-weight:var(--medium)}
.rule-tools{display:flex;align-items:center;gap:var(--s1) var(--s2);flex-wrap:wrap;margin:var(--s1) 0 0}.row-notes{margin:var(--s1) 0}
.review-more{margin-top:var(--s1)}.review-more>button{font:inherit;font-size:var(--small);padding:var(--s1) var(--s2);color:var(--muted);background:var(--soft);border:1px solid var(--line);border-radius:5px;cursor:pointer}
.rule-section .sm-title,.rule-stats,.sm-record code{overflow-wrap:anywhere}
@media(max-width:800px){.rule-summary{grid-template-columns:1fr;gap:var(--s1)}.column-titles{display:none}.rule-summary [data-column]::before{content:attr(data-column);display:block;color:var(--muted);font-size:var(--small);font-weight:var(--medium)}.rule-section .sm-open{margin-left:0}.review-body{padding:var(--s2)}.review-media{gap:var(--s1)}.media-column img{max-height:var(--thumb)}}
`;
const TOC_TOGGLE = '<button type="button" class="toc-toggle" data-ui="toc-toggle" aria-controls="plan-toc" aria-expanded="true" aria-label="收合目錄" title="收合目錄"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="13" rx="2.5"/><path d="M7.5 3.5v13"/></svg></button>';
const RESPONSIVE_CSS = `.page{min-width:0;overflow-wrap:anywhere}.page dd{min-width:0}
.page :is(th,td){min-inline-size:calc(2em + 2 * var(--s2) + var(--hairline))}
@media(max-width:1024px){.page table:not(.work-changes-table,.work-table){display:block;max-width:100%;overflow-x:auto}
.page table:not(.work-changes-table,.work-table) :is(th,td){min-inline-size:calc(5em + 2 * var(--s2) + var(--hairline))}}
@media(max-width:760px){
.page .facts{grid-template-columns:auto minmax(0,1fr)}
.page .card{grid-template-columns:minmax(0,1fr)}
.page .scroll,.page pre{max-width:100%;overflow-x:auto}
.page .brief-meta{flex-wrap:wrap}
}`;
const PRINT_CSS = `
.toc,.toc-toggle,.pager{display:none}main{margin:0;padding:0;max-width:none}.page{display:block!important;break-before:page}
.card{grid-template-columns:minmax(0,1fr) 260px;gap:var(--s6)}.card figure{position:static}
details.tip>summary{display:none}.tip-body{position:static;width:auto;box-shadow:none;border:0;padding:0;color:var(--muted)}
@page{margin:16mm 14mm}
`;

/**
 * 在瀏覽器裡跑的分頁切換。不靠網址 #target：很多預覽器把 HTML 放在沙箱框架裡，會擋掉錨點跳轉。
 * 點連結就直接切頁；能改網址才順便改（給 #T5 這類代號連結用），不能改也照樣切。
 * 沒有執行這段程式的環境，頁面維持全部依序顯示（no-js），至少能讀。
 * 這個函式會被 toString() 嵌進 HTML，不能引用外部變數。
 */
function planPager(): void {
  const root = document.documentElement;
  root.classList.remove('no-js');
  root.classList.add('js');
  const menu = document.querySelector<HTMLDetailsElement>('.toc-menu');
  if (menu) {
    const narrow = window.matchMedia('(max-width:900px)');
    const sizeMenu = () => { menu.open = !narrow.matches; };
    sizeMenu();
    narrow.addEventListener('change', sizeMenu);
    menu.addEventListener('click', event => {
      if (narrow.matches && (event.target as Element)?.closest('a[href]')) menu.open = false;
    });
  }
  // 目錄收合：記住上次的選擇；沙箱框架不准存時只在這次有效
  const toggle = document.querySelector<HTMLButtonElement>('.toc-toggle');
  if (toggle) {
    const key = 'plan-toc-collapsed';
    const apply = (collapsed: boolean) => {
      root.classList.toggle('toc-collapsed', collapsed);
      const label = collapsed ? '展開目錄' : '收合目錄';
      toggle.setAttribute('aria-expanded', String(!collapsed));
      toggle.setAttribute('aria-label', label);
      toggle.title = label;
    };
    let saved = false;
    try { saved = localStorage.getItem(key) === '1'; } catch { /* 沙箱框架 */ }
    apply(saved);
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('toc-ready')));
    toggle.addEventListener('click', () => {
      const collapsed = !root.classList.contains('toc-collapsed');
      apply(collapsed);
      try { localStorage.setItem(key, collapsed ? '1' : '0'); } catch { /* 沙箱框架 */ }
    });
  }
  const pages = Array.from(document.querySelectorAll<HTMLElement>('main > .page'));
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.toc a'));
  const filterCases = (select: HTMLSelectElement) => {
    for (const group of select.closest('.po-review-cases')?.querySelectorAll<HTMLElement>('[data-case-group]') ?? [])
      group.hidden = Boolean(select.value && group.dataset.caseGroup !== select.value);
  };
  for (const select of document.querySelectorAll<HTMLSelectElement>('[data-case-filter]'))
    select.addEventListener('change', () => filterCases(select));
  // Index actual rendered spec anchors; never guess a row from question wording.
  const specRowSelector = '.spec-map [data-rule-id], #spec-map .sm-sec[id]:not([data-rule-section])';
  const specRow = (node: Element | null) => node?.closest<HTMLElement>(specRowSelector);
  const questionFor = (id: string) => document.getElementById(id)?.closest<HTMLElement>('.question');
  const specRefs = new Map<string, Set<HTMLElement>>();
  const recordSpec = (q: HTMLElement | null | undefined, row: HTMLElement | null | undefined) => {
    if (!q || !row?.id) return;
    if (!specRefs.has(q.id)) specRefs.set(q.id, new Set());
    specRefs.get(q.id)!.add(row);
  };
  const anchorTarget = (a: Element) => document.getElementById(a.getAttribute('href')!.slice(1));
  for (const a of document.querySelectorAll('.spec-map a[href^="#"]'))
    recordSpec(questionFor(a.getAttribute('href')!.slice(1)), specRow(a));
  for (const a of document.querySelectorAll('.question a[href^="#"]:not([data-return-spec])')) {
    const node = anchorTarget(a);
    if (node?.matches(specRowSelector)) recordSpec(a.closest('.question'), node);
  }
  const rowLabel = (row: HTMLElement) => {
    const ruleText = row.querySelector('.rule-text')?.textContent?.trim().replace(/^\+?\s*(新增|調整|說明|待確認)\s*/, '');
    const title = (ruleText && ruleText.slice(0, 42) + (ruleText.length > 42 ? '…' : ''))
      || row.closest('[data-review-group]')?.querySelector('.sm-title')?.textContent?.trim()
      || row.querySelector('.sm-title')?.textContent?.trim();
    return [row.dataset.ruleId, title].filter(Boolean).join(' ') || row.id;
  };
  const show = (id: string, origin?: string): boolean => {
    const target = id ? document.getElementById(id) : null;
    const page = target?.closest<HTMLElement>('.page') ?? (id ? null : pages[0]);
    if (!page) return false;
    if(target?.closest('.question[hidden]'))document.getElementById('track-filters')?.dispatchEvent(new Event('track-reveal'));
    for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[open]'))
      if (!target || !dialog.contains(target)) dialog.close();
    // An actual origination row takes priority over other related rules, even when a question is shared.
    for (const back of page.querySelectorAll<HTMLAnchorElement>('[data-return-spec]')) {
      const q = back.closest<HTMLElement>('.question')!;
      const originNode = q === target?.closest('.question') && origin ? document.getElementById(origin) : null;
      const from = originNode?.matches(specRowSelector) ? originNode : null;
      const relatedIds = back.parentElement!.dataset.structuredRules?.split(' ').filter(Boolean) ?? [];
      const related = relatedIds.map(id => document.getElementById('rule-' + id))
        .filter((row): row is HTMLElement => !!row?.matches(specRowSelector));
      const refs = related.length ? related : [...(specRefs.get(q.id) ?? [])];
      const primary = from ?? (refs.length === 1 ? refs[0] : undefined);
      back.hidden = !primary;
      if (primary) {
        back.href = '#' + primary.id;
        back.textContent = (from ? '回原規格：' : '查看規格：') + rowLabel(primary);
      } else {
        back.removeAttribute('href');
      }
      back.parentElement!.querySelector<HTMLElement>('[data-no-spec]')!.hidden = Boolean(primary || refs.length);
      const choices = back.parentElement!.querySelector<HTMLElement>('[data-spec-choices]')!;
      const alternatives = refs.filter(row => row !== primary);
      choices.hidden = !alternatives.length;
      choices.replaceChildren(...alternatives.flatMap((row, i) => {
        const a = back.cloneNode() as HTMLAnchorElement;
        a.hidden = false;
        a.removeAttribute('data-return-spec');
        a.href = '#' + row.id;
        a.textContent = rowLabel(row);
        a.setAttribute('data-spec-jump', '');
        return [i === 0 ? (primary ? ' · 其他相關規格：' : '選擇相關規格：') : '、', a];
      }));
    }
    for (const p of pages) p.classList.toggle('active', p === page);
    for (const a of links) a.classList.toggle('current', a.getAttribute('href') === `#${page.id}`);
    if (target && target !== page) {
      if (target instanceof HTMLDetailsElement) target.open = true;
      target.querySelector<HTMLDetailsElement>(':scope[data-card-section] > details[data-report-fold="section"]')?.setAttribute('open','');
      if (target.closest('[data-ledger-map]')) {
        target.dispatchEvent(new CustomEvent('show-ledger-target', { bubbles: true }));
      }
      for (let p = target.parentElement; p && p !== page; p = p.parentElement) {
        if (p instanceof HTMLDetailsElement) p.open = true;
      }
      const group = target.closest<HTMLElement>('[data-case-group]');
      const select = group?.closest('.po-review-cases')?.querySelector<HTMLSelectElement>('[data-case-filter]');
      if (group?.hidden && select) {
        select.value = group.dataset.caseGroup ?? '';
        filterCases(select);
      }
      target.scrollIntoView({ block: 'start' });
    }
    else window.scrollTo(0, 0);
    return true;
  };
  const fromUrl = (): string => {
    try {
      return decodeURIComponent(window.location.hash.slice(1));
    } catch {
      return '';
    }
  };
  document.addEventListener('click', (event) => {
    const anchor = (event.target as Element | null)?.closest?.('a[href^="#"]');
    if (!anchor || anchor.hasAttribute('data-api') || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const id = anchor.getAttribute('href')?.slice(1) ?? '';
    const origin = questionFor(id) ? specRow(anchor)?.id : undefined;
    if (!show(id, origin)) return;
    event.preventDefault();
    if (anchor.hasAttribute('data-card-jump')) document.getElementById(id)?.focus({preventScroll:true});
    if (anchor.matches('[data-return-spec], [data-spec-jump], a[href^="#card-"]')) {
      const row = id.startsWith('card-') ? document.getElementById(id) : specRow(document.getElementById(id));
      if (row) {
        if (!row.hasAttribute('tabindex')) row.tabIndex = -1;
        row.focus({preventScroll:true});
      }
    }
    try {
      window.history.pushState(origin ? {question:id, origin} : null, '', `#${id}`);
    } catch {
      // 沙箱框架可能不准改網址，切頁不受影響
    }
  });
  const showLocation = () => {
    const id = fromUrl(), visit = window.history.state;
    return show(id, visit?.question === id ? visit.origin : undefined);
  };
  window.addEventListener('popstate', showLocation);
  window.addEventListener('hashchange', showLocation);
  if (!showLocation()) show('');

  const box = document.getElementById('reader-gallery') as HTMLDialogElement;
  if (!box) return;
  const viewport = box.querySelector('.lb-image') as HTMLElement;
  const mainImg = viewport.querySelector('img') as HTMLImageElement;
  const title = box.querySelector('.lb-title') as HTMLElement;
  const thumbs = box.querySelector('.lb-thumbs') as HTMLElement;
  let shots: HTMLImageElement[] = [];
  let current = 0;
  let labels: string[] = [];
  const imageTitle = (img: HTMLImageElement): string => {
    const label = labels[shots.indexOf(img)];
    if (label) return label;
    if (img.alt.trim()) return img.alt.trim();
    try {
      const source = new URL(img.currentSrc || img.src);
      if (['file:', 'http:', 'https:'].includes(source.protocol)) {
        const file = source.pathname.split('/').at(-1);
        if (file) return decodeURIComponent(file);
      }
    } catch {
      // A source without a readable path can still be previewed.
    }
    return '圖片';
  };
  const fitImage = (img: HTMLImageElement) => {
    box.classList.toggle('tall', img.naturalWidth > 0 && img.naturalHeight > img.naturalWidth * 1.6);
  };
  mainImg.addEventListener('load', () => fitImage(mainImg));
  // 再點一次看原尺寸（至少放大到 2 倍），點到的位置留在畫面中央；再點回到整張
  const unzoom = () => {
    box.classList.remove('zoomed');
    mainImg.style.removeProperty('width');
  };
  mainImg.addEventListener('click', (event) => {
    event.stopPropagation();
    if (box.classList.contains('zoomed')) return unzoom();
    const before = mainImg.getBoundingClientRect();
    const x = (event.clientX - before.left) / before.width, y = (event.clientY - before.top) / before.height;
    box.classList.add('zoomed');
    mainImg.style.width = Math.max(mainImg.naturalWidth, before.width * 2) + 'px';
    const after = mainImg.getBoundingClientRect();
    viewport.scrollLeft = x * after.width - viewport.clientWidth / 2;
    viewport.scrollTop = y * after.height - viewport.clientHeight / 2;
  });
  const render = () => {
    const img = shots[current];
    unzoom();
    fitImage(img);
    viewport.scrollTop = 0;
    mainImg.src = img.currentSrc || img.src;
    const label = imageTitle(img);
    mainImg.alt = label;
    title.textContent = label;
    title.title = label;
    box.classList.toggle('single', shots.length < 2);
    Array.from(thumbs.children).forEach((button, index) => {
      if (index === current) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    });
    const active = thumbs.children[current];
    if (active && shots.length > 1) {
      const strip = thumbs.getBoundingClientRect();
      const item = active.getBoundingClientRect();
      thumbs.scrollLeft += Math.max(0, item.right - strip.right) + Math.min(0, item.left - strip.left);
    }
  };
  const openBox = (images: HTMLImageElement[], index: number, names: string[] = []) => {
    if (index < 0) return;
    shots = images;
    labels = names;
    current = index;
    thumbs.textContent = '';
    shots.forEach((img, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.ui = 'thumbnail';
      button.setAttribute('aria-label', imageTitle(img));
      const thumb = document.createElement('img');
      thumb.src = img.currentSrc || img.src;
      thumb.alt = '';
      const label = document.createElement('span');
      label.textContent = img.closest('.shot')?.querySelector('.dev')?.textContent ?? labels[i] ?? '';
      button.append(label, thumb);
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        current = i;
        render();
      });
      thumbs.appendChild(button);
    });
    box.showModal();
    document.body.classList.add('lb-open');
    thumbs.scrollLeft = 0;
    render();
  };
  box.addEventListener('close',()=> document.body.classList.remove('lb-open'));
  const closeBox = () => {
    box.close();
    document.body.classList.remove('lb-open');
  };
  const step = (delta: number) => {
    if (!shots.length) return;
    current = (current + delta + shots.length) % shots.length;
    render();
  };
  box.addEventListener('click', (event) => {
    const t = event.target as Element;
    if (t === box || t.closest('.lb-close')) closeBox();
    else if (t.closest('.lb-prev')) step(-1);
    else if (t.closest('.lb-next')) step(1);
  });
  document.addEventListener('keydown', (event) => {
    if (!box.open) return;
    const actions: Record<string, () => void> = { Escape: closeBox, ArrowLeft: () => step(-1), ArrowRight: () => step(1) };
    const action = actions[event.key];
    if (!action) return;
    // 燈箱開著時攔下這些鍵的預設動作，避免瀏覽器把它們當成捲動或上一頁
    event.preventDefault();
    action();
  });
  document.addEventListener('click', (event) => {
    const shot = (event.target as Element | null)?.closest?.('.gallery .shot:not(.missing)');
    const figure = shot?.closest('.gallery');
    if (shot && figure) {
      const images = Array.from(figure.querySelectorAll<HTMLImageElement>('.shot img'));
      openBox(images, images.findIndex(img => img.closest('.shot') === shot));
      return;
    }
    // 嵌入頁在 shadow root 裡，事件目標會變成外框，要從路徑找回圖片；同一張卡的圖為一組，裁切過的圖也看完整原圖
    const picked = (event.composedPath()[0] as Element | undefined)?.closest?.<HTMLElement>('[data-zoom]');
    if (!picked) return;
    const group = Array.from((picked.getRootNode() as ShadowRoot).querySelectorAll<HTMLElement>('[data-zoom]'));
    const images = group.map(el => {
      if (el instanceof HTMLImageElement) return el;
      const img = new Image();
      img.src = /url\(["']?(.*?)["']?\)/.exec(el.style.backgroundImage)?.[1] ?? '';
      return img;
    });
    openBox(images, group.indexOf(picked), group.map(el => el.dataset.zoom ?? ''));
  });


}

export function renderHtml(
  plan: Plan,
  opts: {
    print?: boolean;
    image?: ImageResolver;
    manifest?: ImageEntry[];
    head?: string;
    tail?: string;
    editable?: boolean;
    /** 後端文件快照（<單號小寫>-api-snapshots.json）；給了才在 API 彈窗顯示內容 */
    snapshots?: ApiSnapshots;
    resourceWarnings?: PlanIssue[];
    /** 原始資料全文與產出的 Markdown；給了而且有 coverage.sections，才產生「規格對照」頁 */
    coverage?: CoverageInput;
    rules?: SpecRule[];
    referenceAppendix?: boolean;
    copyCsv?: string;
    /** workGroups[].page.file、works[].reading.file → 檔案內容；給了才嵌入 */
    embeds?: Record<string, string>;
  } = {},
): string {
  if (opts.rules) opts={...opts,rules:readableSources(opts.rules)};
  embedDocs = opts.embeds ?? {};
  const print = Boolean(opts.print);
  manifest = opts.manifest ?? [];
  resolveImage = opts.image ?? ((src) => src);
  editableMode = Boolean(opts.editable) && !print;
  const headInsert = opts.head ?? '';
  const tailInsert = opts.tail ?? '';
  try {
    const ledgerMap = plan.ledger !== undefined && opts.rules !== undefined;
    if (opts.coverage && (ledgerMap || plan.coverage?.sections) && !print) {
      const ids = ledgerMap ? ledgerSectionIds(selectReviewRules(plan, opts.rules!)) : specSectionIds(plan, opts.coverage);
      const index = opts.coverage.index;
      traceCtx = { section: (doc, heading) => ids.get(`${doc}\u0000${heading}`), title: (doc) => docTitle(index, doc) };
    }
    helpIndex = 0;
    const pages = buildPages(plan, print, opts.coverage, opts.rules, opts.resourceWarnings, opts.referenceAppendix, opts.copyCsv);
    const pageIds = pages.map((p) => p.id);
    const twice = pageIds.find((id, i) => pageIds.indexOf(id) !== i);
    if (twice) throw new Error('頁面 id 重複：' + twice);
    const embeds = pages.some((p) => p.groupPage || p.reading);
    const progress = !print && (ledgerMap || (opts.coverage && plan.coverage?.sections));
    const progressKey = JSON.stringify('plan-spec-map:' + plan.ticket).replace(/</g, '\\u003c');
    const gallery = !print && pages.some(p=>p.body.includes('class="shot"') || ((p.groupPage || p.reading) && /<img\b|background-image/.test(p.body))) ? dialog('reader-gallery','<span class="lb-title" aria-live="polite">圖片</span>',
      dialogTool('reader-image','‹',{class:'lb-prev','aria-label':'上一張'})+
      '<figure class="lb-main" id="reader-image"><div class="lb-image" tabindex="0"><img alt=""></div></figure>'+
      dialogTool('reader-image','›',{class:'lb-next','aria-label':'下一張'})+'<div class="lb-thumbs"></div>',
      {class:'ui-dialog lightbox'},{class:'lb-close'}) : '';
    const groups = [...new Set(pages.map((p) => p.group))];
    const nav = groups
      .map((g) => `<h5>${esc(g)}</h5>${pages
        .filter((p) => p.group === g)
        .map((p, i, list) => {
          const w = plan.works.find((x) => x.id === p.code);
          if (p.groupPage) return link('#'+p.id,'<span>'+esc(p.nav)+'</span>',{class:'toc-sub'});
          const sub = p.sub && p.sub !== list[i - 1]?.sub ? `<h6>${esc(p.sub)}</h6>` : '';
          return sub + link('#'+p.id,'<span>'+esc(p.nav)+(p.navTag ? ' <small>（'+esc(p.navTag)+'）</small>' : '')+'</span>'+(w ? '<span class="s">'+stars(w.stars)+'</span>' : ''),p.code ? {title:'代號 '+p.code} : {});
        })
        .join('')}`)
      .join('');
    const pageHtml = pages
      .map((p, i) => {
        const prev = pages[i - 1];
        const next = pages[i + 1];
        const pager = `<nav class="pager"><span>${prev ? `${link(`#${prev.id}`, `← ${esc(prev.nav)}`)}` : ''}</span><span>${next ? `${link(`#${next.id}`, `${esc(next.nav)} →`)}` : ''}</span></nav>`;
        const workAttr = editableMode && p.workIndex !== undefined ? ` data-work-index="${p.workIndex}"` : '';
        return `<section class="page" id="${p.id}" data-page="${p.workIndex !== undefined || plan.works.some(w=>w.id===p.id) ? 'work' : p.id.startsWith('po-') ? 'shared' : p.id}"${workAttr}>${p.body}${pager}</section>`;
      })
      .join('\n');
    return `<!doctype html>
<!-- ${GENERATED_MARK}；要修改請改 plan.json 後重跑 -->
<html lang="zh-Hant" class="no-js"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(plan.ticket)}｜${esc(plan.title)}</title>
<style>${tokenCss}${CSS}${trackings.has(plan)?trackingCss:''}${plan.readingGuide?.length ? READING_CSS : ''}${apiPopup(plan) ? PO_CSS : ''}${reviewVersion(plan) ? PO_REVIEW_CSS + PO_MODEL_CSS : ''}${ledgerMap ? LEDGER_MAP_CSS : ''}
${uiCss}${batchFlowCss}${REPORT_FOLD_CSS}${plan.ledger || plan.works.some(w=>w.resourceReview)?workTableCss:''}${plan.po?.development ? DEVELOPMENT_CSS : ''}${RESPONSIVE_CSS}${plan.ledger ? workCardCss : ''}${embeds ? EMBED_CSS : ''}${print ? PRINT_CSS : ''}</style>${headInsert}</head>
<body><aside class="toc" id="plan-toc"><p class="t-ticket">${esc(plan.ticket)}</p><p class="t-title">${esc(plan.title)}</p>${plan.ledger ? '<details class="toc-menu" open><summary>目錄（'+pages.length+' 頁）</summary>'+nav+'</details>' : nav}</aside>${print ? '' : TOC_TOGGLE}
<main>
${pageHtml}
</main>
${gallery}${progress ? `<script>(${specMapProgress.toString()})(${progressKey},${JSON.stringify(R.next)});</script>` : ''}${!print && ledgerMap ? `<script>(${ledgerMapFilters.toString()})();</script>` : ''}${print ? '' : `<script>${trackings.has(plan)?'('+bindTracking.toString()+')();':''}(${planPager.toString()})(); (${bindUi.toString()})(); (${bindBatchFlows.toString()})();${embeds ? '('+bindEmbeds.toString()+')();' : ''}</script>`}${!print && apiPopup(plan) ? apiDialog(plan, opts.snapshots ?? {}) : ''}${tailInsert}</body></html>
`;
  } finally {
    editableMode = false;
    traceCtx = undefined;
    embedDocs = {};
  }
}

/* ───────────── 規格對照 ───────────── */

export interface CoverageInput {
  /** 各份擷取原文的 SHA-256，來自實際快照。 */
  sourceHashes?: Record<string, string>;
  /** coverage.sources 與 coverage.linked 的檔名 → 全文 */
  texts: Record<string, string>;
  /** renderMarkdown 的產出；用來判斷片段有沒有放進計畫 */
  markdown: string;
  /** 文件索引（coverage.index）：標題、網址、章節錨點、連結 */
  index?: DocIndex;
}

const LEDGER_HOW_TO = '**PO 審閱：**先看決策頁的範圍與待確認問題，再到規格對照核對原句和結論。點工作卡看要改什麼，每核對完一組就勾選「已核對」，按「繼續核對」可前往下一組。';
const SPEC_MAP_HOW_TO = '**PO 審閱：**先看「決策頁」的範圍表，再到「規格對照」照規格章節一節一節對：左邊是規格原句與它引用的子規格，右邊是計劃書怎麼寫；對完勾起來，下次從沒勾的那節繼續。';

/** 章節對照的代號 → 連結 */
function specRefLink(plan: Plan, id: string): string {
  const special = SECTION_SPECIAL_REFS[id as keyof typeof SECTION_SPECIAL_REFS];
  if (special) {
    const href = { scope: 'decisions', premises: 'po-premise', ports: reviewVersion(plan) && !crossPortNotes(plan).length ? 'overview' : 'po-ports' }[id as keyof typeof SECTION_SPECIAL_REFS];
    return link(`#${href}`, esc(special), {'class': 'chip'});
  }
  const api = plan.apis.find((a) => a.id === id);
  if (api) return apiChip(api, id);
  const name =
    plan.works.find((x) => x.id === id)?.name ??
    plan.requirements.find((x) => x.id === id)?.name ??
    plan.questions.find((x) => x.id === id)?.title ??
    poItemName(plan, id);
  const href = plan.works.some((x) => x.id === id) || plan.requirements.some((x) => x.id === id) || plan.questions.some((x) => x.id === id) ? id : `po-${id}`;
  return `<a class="chip" href="#${esc(href)}"><span class="code-ref">${esc(id)}</span>${name ? ` ${esc(name)}` : ''}</a>`;
}

function poItemName(plan: Plan, id: string): string {
  const po = plan.po;
  if (!po) return '';
  const all: { id: string; name?: string; title?: string }[] = [...po.screens, ...po.entities, ...po.dataNeeds, ...po.rules, ...po.flows, ...po.logic, ...po.copy, ...po.scenarios, ...po.stages];
  const x = all.find((y) => y.id === id);
  return x?.name ?? x?.title ?? '';
}

/** 依據條目在計畫裡的位置名稱：決策頁、工作卡、共用規格 */
function traceWhere(plan: Plan, path: string): string {
  const w = path.match(/^works\[(\d+)\]/);
  if (w) return `工作卡：${plan.works[Number(w[1])]?.name ?? ''}`;
  const sh = path.match(/^shared\[(\d+)\]/);
  if (sh) return `共通規則：${plan.shared[Number(sh[1])]?.title ?? ''}`;
  if (path.startsWith('scope')) return '決策頁 › 範圍';
  if (path.startsWith('settled')) return '決策頁 › 已定案';
  if (path.startsWith('criticalPath')) return '決策頁';
  return '計劃書';
}

/** 規格對照頁每一節的 id：第幾份原始資料、第幾個標題 */
const specSectionId = (docIdx: number, headIdx: number) => `sm-${docIdx}-${headIdx}`;

/** 原文網址加章節錨點；沒有網址就不給連結 */
function docHref(index: DocIndex | undefined, doc: string, heading?: string): string | undefined {
  const d = index?.docs[doc];
  if (!d?.url) return undefined;
  const anchor = heading ? d.headings.find((h) => h.path === heading)?.anchor : undefined;
  return anchor ? `${d.url.split('#')[0]}#${encodeURIComponent(anchor)}` : d.url;
}

const docTitle = (index: DocIndex | undefined, doc: string) => index?.docs[doc]?.title || doc;

/** 規格對照頁要用的章節錨點，給依據標籤連過來 */
function specSectionIds(plan: Plan, coverage: CoverageInput): Map<string, string> {
  const ids = new Map<string, string>();
  (plan.coverage?.sources ?? []).forEach((src, di) => {
    extractHeadings(coverage.texts[src] ?? '').forEach((h, hi) => ids.set(`${src}\u0000${h.path}`, specSectionId(di, hi)));
  });
  return ids;
}

const RULE_FILTERS = { all: '全部', changes: R.status.change[2], unassigned: '沒進工作卡的', question: statusLabel('question'), 'other-port': statusLabel('other-port') } as const;
type RuleFilter = keyof typeof RULE_FILTERS | 'updated';

function ruleFilters(entry?: LedgerEntry): RuleFilter[] {
  const filters: RuleFilter[] = ['all'];
  if (!entry) return filters;
  const changes = ['add', 'change', 'remove'].includes(entry.status);
  if (changes) filters.push('changes');
  if ((changes || entry.status === 'visual') && !entry.works?.length) filters.push('unassigned');
  if (entry.status === 'question' || entry.status === 'other-port') filters.push(entry.status);
  return filters;
}

const ledgerSectionKey = (doc: string, heading: string) => doc + '\u0000' + heading;
const ledgerSectionId = (rule: SpecRule) => 'rs-' + rule.id;
function ledgerSectionIds(rules: SpecRule[]): Map<string, string> {
  return new Map([...grouped(rules, (r) => ledgerSectionKey(r.doc, r.heading))].map(([key, group]) => [key, ledgerSectionId(group[0])]));
}

type LedgerReference = NonNullable<LedgerEntry['references']>[number];

function ruleNavigation(rules: SpecRule[], isAppendix: (doc: string) => boolean) {
  return { rules, isAppendix, byId: new Map(rules.map(rule => [rule.id, rule])), sections: ledgerSectionIds(rules) };
}

type RuleNavigation = ReturnType<typeof ruleNavigation>;
const inReference = (rule: SpecRule | undefined, ref: LedgerReference) =>
  !!rule && rule.doc === ref.doc && (rule.heading === ref.heading || rule.heading.startsWith(ref.heading + ' › '));

function referenceLinks(ref: LedgerReference, navigation: RuleNavigation, prefix = ''): string {
  const context = navigation.isAppendix(ref.doc) ? '附錄 · ' : '';
  const names = context + ref.heading;
  if (!ref.rules?.length) {
    const section = navigation.sections.get(ledgerSectionKey(ref.doc, ref.heading));
    return section ? link(prefix + '#' + section, esc(names)) : '<span>' + esc(names + '（本版未收錄該章節）') + '</span>';
  }
  const entries = ref.rules.map(id => inReference(navigation.byId.get(id), ref)
    ? link(prefix + '#rule-' + id, esc(id), { class: 'rule-reference-id', title: names + ' · ' + id })
    : '<span>' + esc(id + '（待查，本版無對應條目）') + '</span>');
  return esc(names) + ' · ' + entries.join('、');
}

function nodeDepth(rule: SpecRule, byId: Map<string, SpecRule>): number {
  const ancestors = new Set<string>();
  let parent = rule.parent;
  while (parent && byId.has(parent) && !ancestors.has(parent)) {
    ancestors.add(parent);
    parent = byId.get(parent)?.parent;
  }
  return ancestors.size;
}

function sectionOriginal(coverage: CoverageInput | undefined, doc: string, heading: string): string {
  const source = docHref(coverage?.index, doc, heading);
  let url: URL | undefined;
  if (source && URL.canParse(source)) {
    const parsed = new URL(source);
    if (['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password) {
      // 發布網址只需要頁面定位與版本，來源的授權及追蹤參數不進文件。
      const params = new URLSearchParams(parsed.search);
      parsed.search = '';
      for (const key of ['pageId', 'version', 'versionNumber']) {
        const value = params.get(key);
        if (value && /^\d+$/.test(value)) parsed.searchParams.set(key, value);
      }
      url = parsed;
    }
  }
  // 沒有原頁網址時仍可讀計畫旁的原文。檔名逐段編碼，不能變成網址協定。
  if (!url && !isPlanRelativeFile(doc)) return '';
  const href = url?.href ?? './' + doc.split('/').map(encodeURIComponent).join('/');
  const label = url?.hash ? '在原文開這一節' : '開啟原文';
  return link(href,label,{class:'sm-open'});
}

/** 引用只預覽一層，遇到循環時仍可透過唯一的規則錨點繼續閱讀。 */
function referencedRules(entry: LedgerEntry, sections: Map<string, SpecRule[]>, navigation: RuleNavigation, rowId: string, print: boolean, coverage?: CoverageInput) {
  const siblings: string[] = [];
  const quote = (r: SpecRule) => '<li>' + (navigation.byId.has(r.id) ? ruleChip(r.id) : '<span class="code-ref">' + esc(r.id) + '</span>') + ' ' + ruleTextHtml(r) + '</li>';
  const body = (entry.references ?? []).map((ref,index) => {
    const links = referenceLinks(ref, navigation);
    if (navigation.isAppendix(ref.doc) || !ref.rules?.length) {
      return '<div data-rule-reference>' + links +
        (ref.why ? '<p>' + literal(ref.why) + '</p>' : '') + '</div>';
    }
    const root = ledgerSectionKey(ref.doc,ref.heading);
    const rules = [...sections].filter(([key]) => key === root || key.startsWith(root + ' › ')).flatMap(([,rows]) => rows);
    const selected = new Set(ref.rules ?? []);
    const cited = rules.filter(r => selected.has(r.id));
    const others = rules.filter(r => !selected.has(r.id));
    const id = 'other-quotes-' + rowId + '-' + index;
    if (others.length && cited.length) siblings.push(expandPanel(id,'<ul>' + others.map(quote).join('') + '</ul>',print));
    return '<div data-rule-reference>' + links + (cited.length ? '<ul>' + cited.map(quote).join('') + '</ul>' : '<p>無法確定支持此結論的原句</p>') +
      (ref.why ? '<p>' + literal(ref.why) + '</p>' : '') + sectionOriginal(coverage,ref.doc,ref.heading) +
      (others.length && cited.length && !print ? secondaryAction(id,'整節其他規則（' + others.length + ' 條）') : '') + '</div>';
  }).join('');
  return {body,siblings:siblings.join('')};
}

function ruleAside(id: string,label: string,body: string,print: boolean) {
  return {action:print?'':secondaryAction(id,label),panel:expandPanel(id,body,print)};

}

interface ReviewGroup {
  id: string;
  key: string;
  title: string;
  parents: string[];
  rows: SpecRule[];
  descendants: SpecRule[];
}

function sourceGroupAttrs(group: ReviewGroup): string {
  return 'data-source-group="' + esc(group.id) + '" data-source-parent="' + esc(group.parents.at(-1) ?? '') + '"';
}
function sourceList(groups: ReviewGroup[], body: string): string {
  return '<div data-source-order="' + groups.map(g => esc(g.id)).join(' ') + '">' + body + '</div>';
}

/** 每個小標獨立核對。跨小標的統計包含子題，決策列只在所屬的最內層出現一次。 */
function reviewGroups(section: SpecRule[]): ReviewGroup[] {
  const groups: ReviewGroup[] = [];
  const { doc, heading } = section[0];
  function visit(node: RuleGroupNode<SpecRule>, keys: string[], parents: string[]): void {
    const path = [...keys, node.group.key];
    const id = 'rg-' + node.rows[0].id + '-' + path.length;
    groups.push({ id, key: JSON.stringify([doc, heading, ...path]), title: node.group.title, parents,
      rows: node.items.filter((item): item is SpecRule => !('group' in item)), descendants: node.rows });
    for (const item of node.items) if ('group' in item) visit(item, path, [...parents, id]);
  }
  let ungrouped: ReviewGroup | undefined;

  for (const item of groupRules(section, rule => rule)) {
    if ('group' in item) {
      ungrouped = undefined;
      visit(item, [], []);
    } else {
      if (!ungrouped) {
        const rows: SpecRule[] = [];

        ungrouped = { id: 'rg-' + item.id, key: JSON.stringify([doc, heading, null, item.id]), title: heading, parents: [], rows, descendants: rows };
        groups.push(ungrouped);
      }
      ungrouped.rows.push(item);
    }
  }
  return groups;
}

function groupMedia(rows: SpecRule[], entries: Map<string, LedgerEntry>, images: readonly ImageEntry[]) {
  const originals = new Map(rows.flatMap(rule => (rule.media ?? []).map(m => [m.src, m.label] as const)));
  const refs = new Set(rows.flatMap(rule => entries.get(rule.id)?.design ?? []));
  const designs = new Map<string,string>();
  const missing = new Set<string>();
  for (const ref of refs) {
    const matched = designImages(ref, images);
    if (!matched.length) missing.add(ref);
    for (const image of matched) designs.set(image.file, image.screen);
  }
  return { originals, designs, missing, refs };
}

/** 與 HTML 小標頁共用相同的來源圖與設計版本配對；未被本批規則引用的圖冊項目不算。 */
export function reviewImageFiles(plan: Plan, all: SpecRule[], images: readonly ImageEntry[]): string[] {
  const rules = selectReviewRules(plan, all);
  const { entries } = resolveLedger(rules, readerConclusions(plan));
  const { originals, designs } = groupMedia(rules, entries, images);
  return [...new Set([...originals.keys(), ...designs.keys()])];
}

/** Work cards can consume the same bytes through a figure, a bound node or a ledger group. */
export function workImageFiles(plan: Plan, all: SpecRule[], images: readonly ImageEntry[]): Record<string,string[]> {
  const rows = plan.ledger ? cardRows(plan, all) : [];
  return Object.fromEntries(plan.works.map(work => {
    const view = cardProjection(work, rows);
    const files = new Set(work.figure?.images.map(image => image.src));
    for (const ref of [...view.boundNodes, ...view.designRules.keys()])
      for (const image of designImages(ref, images)) files.add(image.file);
    for (const row of view.rows) for (const image of row.rule.media ?? []) files.add(image.src);
    return [work.id,[...files]];
  }));
}

function reviewMedia(group: ReviewGroup, groups: Map<string,ReviewGroup>, entries: Map<string, LedgerEntry>, print: boolean, card = false): string {
  const rows = group.rows;
  const { originals, designs, missing, refs } = groupMedia(rows, entries, manifest);
  if (card && !originals.size && !refs.size) return '';
  const inherits = group.parents.length > 0;
  if (inherits) {
    const ancestors = group.parents.flatMap(id => groups.get(id)?.rows ?? []);
    const parent = groupMedia(ancestors, entries, manifest);
    const known = new Set([...parent.originals.keys(), ...parent.designs.keys()].map(file => resolveImage(file,true) || file));
    for (const files of [originals,designs]) for (const file of files.keys())
      if (known.has(resolveImage(file,true) || file)) files.delete(file);
    if (!originals.size && !designs.size) return '';
  }
  if (!rows.length) return '';
  let index = 0;
  const column = (title: string, files: Map<string,string>, fallback: string) => {
    if (inherits && !files.size) return '';
    const shots: string[] = [];
    for (const [file, rawLabel] of files) {
      const scope = rows[0].groups?.at(-1)?.title ?? rows[0].heading.split(' › ').at(-1)!;
      const label = /\.(png|jpeg|jpg|webp|gif)$/i.test(rawLabel) ? scope + ' · ' + title + (files.size > 1 ? ' ' + (shots.length + 1) : '') : rawLabel;
      const src = isRuleImage(file) ? resolveImage(file, true) : '';
      if (!src || !(isRuleImage(src) || /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z\d+/]+=*$/i.test(src))) {
        shots.push('<span class="review-missing">' + esc(label) + ' · ' + fallback + '</span>');
        continue;
      }
      const img = '<img src="' + esc(src) + '" alt="' + esc(title + ' · ' + label) + '"' + (print ? '' : ' loading="lazy"') + '>';
      shots.push(print ? img : thumbnail(index++, img, label));
    }
    if (title === '對應設計稿') for (const ref of missing) shots.push('<span class="review-missing">' + nodeLink(ref) + ' · 設計稿缺圖</span>');
    return '<div class="media-column"><b>' + title + '</b>' + (shots.join('') || '<span class="review-missing">' + fallback + '</span>') + '</div>';
  };
  return '<figure class="gallery review-media">' + column('規格原圖', originals, '本組規格沒有附圖') +
    column('對應設計稿', designs, refs.size ? '設計稿缺圖' : '設計未確認') + '</figure>';
}

function removedList(plan: Plan, removed: RuleUpdate[]): string {
  if (!removed.length) return '';
  const rows = removed.map(change => {
    const before = change.before!, entry = before.conclusion;
    const detail = entry && [entry.now?.text, entry.change, entry.note, entry.keep && '要保留',
      entry.question && questionTitle(plan,entry.question), entry.port && PORT_LABEL[entry.port]].filter(Boolean).map(value => literal(String(value))).join(' · ');
    const decision = entry ? statusMark(entry.status) + ' ' + detail : '無法確定';
    const source = updateMark('removed') + ' ' + ruleTextHtml(before.rule) +
      '<span class="rule-tools"><span class="code-ref">' + esc(change.id) + '</span></span>';
    const works = affectedWorks(change).map(id => updateWorkLink(plan,id,true)).join(' ');
    return '<article class="rule-row" data-ui-row id="removed-' + esc(change.id) + '" data-rule-id="' + esc(change.id) +
      '" data-rule-filters="all updated">' + ruleRow('removed',source,decision,works || '—') + '</article>';
  }).join('');
  return '<section data-removed><h3>' + R.changeKinds.removed + '（' + removed.length + ' 條）</h3>' + ruleColumnHead('removed') + rows + '</section>';
}

function ruleReviewRelated(plan: Plan, id: string, directQuestion?: string): string[] {
  const related = [...(plan.po?.rules ?? []), ...(plan.po?.flows ?? []), ...(plan.po?.logic ?? [])]
    .filter(item => item.use?.rules?.includes(id))
    .map(item => link('#po-' + item.id, esc(item.id + ' ' + ('title' in item ? item.title : item.name)), {class:'chip'}));
  const qs = plan.questions.filter(q => q.id !== directQuestion && q.review?.rules?.includes(id));
  return [...related, ...qs.map(q => questionLink(plan,q.id))];
}

function ledgerSpecPage(plan: Plan, all: SpecRule[], coverage: CoverageInput | undefined, print: boolean, appendixByDefault: boolean, appendixTitle?: string): string {
  const selected = selectReviewRules(plan, all);
  const isAppendix = (doc: string) => referenceDocument(plan, doc, appendixByDefault);
  const appendix = selected.filter(rule => isAppendix(rule.doc));
  const rules = appendixTitle ? appendix : selected.filter(rule => !isAppendix(rule.doc));
  const ruleIds = new Set(rules.map(rule => rule.id));
  const { entries } = resolveLedger(rules, readerConclusions(plan).filter(entry => ruleIds.has(entry.rule)));
  const navigation = ruleNavigation(selected, isAppendix);
  const byId = navigation.byId;
  const sections = grouped(rules, r => ledgerSectionKey(r.doc, r.heading));
  const originals = grouped(all, r => ledgerSectionKey(r.doc, r.heading));
  const reviews = new Map([...sections].map(([key, rows]) => [key, reviewGroups(rows)]));
  const groupsById = new Map([...reviews.values()].flat().map(g => [g.id,g]));
  const docs = grouped([...sections.values()], s => s[0].doc);
  const total = [...reviews.values()].reduce((sum, groups) => sum + groups.length, 0);
  const updates = new Map((plan.ruleUpdates?.changes ?? []).map(c=>[c.id,c]));
  const filtersFor=(rule:SpecRule):RuleFilter[]=>[...ruleFilters(entries.get(rule.id)),...(updates.has(rule.id)?['updated' as const]:[])];
  const removed = [...updates.values()].filter(c => c.kind === 'removed' && isAppendix(c.before!.rule.doc) === Boolean(appendixTitle));
  const buttons = Object.entries(updates.size ? {...RULE_FILTERS,updated:R.updated} : RULE_FILTERS).map(([value,label]) => filterButton(label,
    rules.filter(r => filtersFor(r).includes(value as RuleFilter)).length + (value==='updated'||value==='all'?removed.length:0), value === 'all', {'data-rule-filter':value})).join('');
  const firstGroup = [...reviews.values()][0]?.[0];
  const nextButton = firstGroup ? continueButton(firstGroup.id,firstGroup.title) : '';
  const progress = '<p class="sm-progress" data-block="progress" data-total="' + total + '">已核對 <b class="sm-count">0</b>／' +
    total + ' 組<span class="sm-next">' + nextButton + '</span></p>';
  const controls = print || appendixTitle ? '' : progress + '<div class="rule-filters" data-block="filter" role="group" aria-label="篩選規則">' + buttons + '</div>';
  const stats = (rows: SpecRule[]) => {
    const decided = rows.flatMap(rule => {
      const entry = entries.get(rule.id);
      return entry ? [{ rule, entry }] : [];
    });
    return [ruleGroupStats(decided), rows.length > decided.length ? '待判讀 ' + (rows.length - decided.length) : ''].filter(Boolean).join('、');
  };
  function renderRow(rule: SpecRule, group: ReviewGroup): string {
    const entry = entries.get(rule.id);
    const filters = filtersFor(rule);
    const update=updates.get(rule.id);
    const edit = filters.includes('changes') || entry?.status === 'question';
    const chips = (entry?.works ?? []).map(id => link('#'+id,esc(workName(plan,id)),{class:'chip'})).join(' ');
    const status = entry ? statusMark(entry.status) : '待判讀';
    const asides: {action:string;panel:string}[] = [];
    if (update?.kind==='changed') asides.push(ruleAside('diff-'+rule.id,R.compare+'（2 版）',compareSource(update,print),print));
    if (entry?.now?.evidence.length) asides.push(ruleAside('evidence-' + rule.id, '程式證據（' + entry.now.evidence.length + ' 筆）', evidenceList(entry.now.evidence), print));
    if (entry?.pseudo) {
      const code = plan.po?.logic.find(l => l.id === entry.pseudo)?.code ?? entry.pseudo;
      asides.push(ruleAside('logic-' + rule.id, '虛擬碼（1 段）', '<pre><code>' + esc(code) + '</code></pre>', print));
    }
    if (entry?.references?.length) {
      const ref = referencedRules(entry, originals, navigation, rule.id, print, coverage);
      const aside = ruleAside('references-' + rule.id,R.reference+'（' + entry.references.length + ' 節）',ref.body,print);
      asides.push({...aside,panel:aside.panel + ref.siblings});
    }
    if (entry?.design?.length) asides.push(ruleAside('nodes-' + rule.id, '設計節點（' + entry.design.length + ' 個）', entry.design.map(nodeLink).join('、'), print));
    const notes = [entry?.note, entry?.port && PORT_LABEL[entry.port], entry?.keep && '要保留'].filter((v): v is string => !!v).map(literal);
    if (entry?.question && entry.status !== 'question') notes.push(questionLink(plan, entry.question));
    if (entry && entry.rule !== rule.id) notes.push('沿用 ' + ruleChip(entry.rule));
    const source = '<span class="rule-text">' + status + (update ? updateMark(changeKind(update)) : '') + ' ' + ruleTextHtml(rule, navigation) + '</span>';
    const related = ruleReviewRelated(plan, rule.id, entry?.question);
    const tools = '<span class="rule-tools"><span class="code-ref">' + esc(rule.id) + '</span>' + asides.map(a => a.action).join('') +
      related.join('') + '</span>';
    const current = entry?.status === 'add' ? '<span class="ui-none">（現在沒有）</span>' : literal(entry ? currentBehavior(entry) : '');
    const target = entry?.status === 'question' && entry.question ? questionLink(plan,entry.question) : literal(entry ? targetBehavior(entry) : '');
    const body = edit && entry ? ruleRow('current',source + tools, current, target, chips || '—') :
      '<div class="rule-note">' + source + (entry?.now?.text ? ' · ' + literal(entry.now.text) : '') + (chips ? ' ' + chips : '') + tools + '</div>';
    return '<article class="rule-row" data-ui-row id="rule-' + esc(rule.id) + '" data-rule-id="' + esc(rule.id) + '" data-rule-depth="' +
      nodeDepth(rule, byId) + '" data-group-path="' + [...group.parents, group.id].join(' ') + '" data-rule-filters="' + filters.join(' ') +
      '">' + body + (notes.length ? '<p class="row-notes">' + notes.join(' · ') + '</p>' : '') +
      (entry ? ruleAnnotations(plan, entry, '', print ? undefined : rule.id) : '') +
      asides.map(a=>a.panel).join('')+'</article>';
  }
  function renderGroup(group: ReviewGroup, original = ''): string {
    const { id, title, rows } = group;
    const actionable: SpecRule[] = [], reference: SpecRule[] = [], other: SpecRule[] = [];
    for (const rule of rows) {
      const entry = entries.get(rule.id);
      if (ruleFilters(entry).includes('changes') || entry?.status === 'question') actionable.push(rule);
      else if (entry && R.status[entry.status][2] === R.status.same[2]) reference.push(rule);
      else other.push(rule);
    }
    const counts = stats(reference);
    const stat = group.descendants.length + ' 條 · ' + stats(group.descendants);
    const header = groupHeader(title, stat, id, group.key, print || Boolean(appendixTitle), original, group.parents.map(parent => groupsById.get(parent)!.title));
    const changes = actionable.length ? '<div class="review-changes">' + ruleColumnHead('current') +
      actionable.map(r => renderRow(r, group)).join('') + '</div>' : '';
    const list = reference.map(r => renderRow(r, group)).join('');
    const supplementary = !reference.length ? '' : print || appendixTitle ? '<h5>' + counts + '</h5>' + list :
      foldGroup('不用動手的規則（'+reference.length+' 筆） · '+counts,'<div data-extra-list>'+list+'</div>',false,{class:'review-more'});
    const body = (rows.length ? reviewMedia(group, groupsById, entries, print) : '') + changes + other.map(r => renderRow(r, group)).join('') + supplementary + (supplementary && !print ? '' : '<div class="ui-end">' + R.end + '</div>');
    return '<div class="review-group" id="' + id + '" data-review-group ' + sourceGroupAttrs(group) + ' data-group-path="' + group.parents.join(' ') + '">' + header +
      '<div class="review-body" id="' + id + '-body">' + body + '</div></div>';
  }
  const renderSection = (section: SpecRule[]) => {
    const { doc, heading } = section[0];
    const groups = reviews.get(ledgerSectionKey(doc, heading))!;
    const original = sectionOriginal(coverage, doc, heading);
    if (groups.length === 1 && !section[0].groups?.length) {
      return '<section class="sm-sec rule-section" data-rule-section id="' + ledgerSectionId(section[0]) + '">' +
        sourceList(groups,renderGroup(groups[0],original)) + '</section>';
    }
    return '<details class="sm-sec rule-section" data-rule-section id="' + ledgerSectionId(section[0]) + '"' + (print || section[0] === rules[0] ? ' open' : '') +
      '><summary class="sm-head"><span class="sm-title">' + literal(heading) + '</span><span class="rule-stats">（' +
      section.length + ' 條 · ' + esc(stats(section)) + '）</span>' + original + '</summary>' +
      sourceList(groups, groups.map(group => renderGroup(group)).join('')) + '</details>';
  };
  const body = [...docs].map(([doc, groups], i) => {
    const title = coverage?.index?.docs[doc]?.title ?? '來源 ' + (i + 1);
    return '<div data-rule-document>' + (docs.size > 1 || appendixTitle ? '<h3>' + esc(title) + '</h3>' : '') + groups.map(renderSection).join('') + '</div>';
  }).join('');
  const files = new Set([...docs.keys(), ...Object.keys(coverage?.sourceHashes ?? {}).filter(doc => isAppendix(doc) === Boolean(appendixTitle))]);
  const record = [...files].map((doc) => {
    const sha = coverage?.sourceHashes?.[doc];
    return '<li>' + literal(docTitle(coverage?.index,doc)) + ' · <code>' + esc(doc) + '</code> · ' + (docs.get(doc)?.length ?? 0) + ' 節' + (sha ? ' · SHA-256 <code>' + esc(sha) + '</code>' : '') + '</li>';
  }).join('');
  const batch = plan.coverage?.reviewHeadings ? '<p>' + reviewCount(plan, all) + '</p>' : '';
  const deleted = removedList(plan, removed);
  const end = !appendixTitle && appendix.length ? '<p class="sub">主規格共 ' + rules.length + ' 條。另有 ' +
    link('#' + REFERENCE_APPENDIX_ID, REFERENCE_APPENDIX_LABEL + ' ' + appendix.length + ' 條') + '。</p>' : '';
  const map = (appendixTitle ? '' : ' data-ledger-map') +
    ' data-canonical-source-order="' + esc([...groupsById.keys()].join(' ')) + '"';
  return '<h2>' + esc(appendixTitle || '規格對照') + '</h2>' + (appendixTitle ? '' : batch) +
    '<div class="spec-map"' + map + '>' + controls + body + deleted + end +
    '<p class="rule-empty" hidden>' + R.empty + '</p><details class="sm-record"' + (print ? ' open' : '') + '><summary>檢查紀錄（' + files.size + ' 份來源）</summary><p>' +
    sections.size + ' 節 · ' + rules.length + ' 條規則 · ' + entries.size + ' 條已填結論</p><ul>' + record + '</ul></details></div>';
}

function specMapPage(plan: Plan, coverage: CoverageInput, print: boolean): string {
  const index = coverage.index;
  const views = sectionViews(plan, coverage.texts, coverage.markdown);
  const uses = collectTraces(plan);
  const bySection = new Map<string, { use: TraceUse; chain: Trace }[]>();
  for (const use of uses) {
    for (const chain of use.trace) {
      const k = `${chain[0].doc}\u0000${chain[0].heading}`;
      bySection.set(k, [...(bySection.get(k) ?? []), { use, chain }]);
    }
  }
  const follows = new Map<string, { target: string; reason: string }[]>();
  for (const f of plan.coverage?.follows ?? []) {
    const k = `${f.doc}\u0000${f.heading}`;
    follows.set(k, [...(follows.get(k) ?? []), f]);
  }
  /** 連結的顯示文字：從索引找回原文的連結字 */
  const linkText = (doc: string, heading: string, target: string) => {
    const text = index?.docs[doc]?.links.find((l) => l.heading === heading && linkTarget(l) === target)?.text ?? docTitle(index, target);
    if (!/^https?:\/\//.test(text)) return text;
    // 連結文字就是網址時只顯示站台，完整網址放在 title
    try {
      return `${new URL(text).hostname} 的連結`;
    } catch {
      return text;
    }
  };
  const followNotes = (doc: string, heading: string) =>
    (follows.get(`${doc}\u0000${heading}`) ?? []).map((f) => `<p class="sm-note"><span class="badge">不展開</span>連到「<span title="${esc(f.target)}">${esc(linkText(doc, heading, f.target))}</span>」：${inline(f.reason)}</p>`).join('');
  const open = (href: string | undefined, text: string) => (href ? link(href,text,{class:'sm-open'}) : '');
  const quote = (q: string) => `<blockquote>${esc(q)}</blockquote>`;
  let total = 0;
  const body = views
    .map((v, di) => {
      const rows = v.headings
        .map((h, hi) => {
          total += 1;
          const id = specSectionId(di, hi);
          const k = `${v.source}\u0000${h.path}`;
          const parent = h.path.split(' › ').slice(0, -1).join(' › ');
          // 照原句在規格裡出現的順序排，讀起來跟原文同一個方向
          const bodyText = normQuote(h.body);
          const at = (q: string) => {
            const i = bodyText.indexOf(normQuote(q.split(/…|\.\.\./)[0]));
            return i < 0 ? Number.MAX_SAFE_INTEGER : i;
          };
          const pairs = [...(bySection.get(k) ?? [])]
            .sort((a, b) => at(a.chain[0].quote) - at(b.chain[0].quote))
            .map(({ use, chain }) => {
              const refs = chain
                .slice(1)
                .map((st) => `<div class="sm-ref"><p class="sm-lab">↳ 引用 ${open(docHref(index, st.doc, st.heading), `${esc(docTitle(index, st.doc))} › ${esc(st.heading)}`) || `${esc(docTitle(index, st.doc))} › ${esc(st.heading)}`}</p>${quote(st.quote)}${followNotes(st.doc, st.heading)}</div>`)
                .join('');
              return `<div class="sm-pair"><div class="sm-spec"><p class="sm-lab">規格原句</p>${quote(chain[0].quote)}${refs}</div><div class="sm-plan"><p class="sm-lab">計劃書怎麼寫</p><p>${inline(use.text)}</p>${link(`#${traceAnchor(use.path)}`, esc(traceWhere(plan, use.path)), {'class': 'chip'})}</div></div>`;
            })
            .join('');
          const related = h.refs.length ? `<p class="sm-rel"><span class="sm-lab">計劃書相關：</span>${h.refs.map((r) => specRefLink(plan, r)).join('')}</p>` : '';
          const status = !h.mapped
            ? '<p class="sm-note miss"><span class="badge miss">還沒對照</span>這一節還沒對到計劃書</p>'
            : !h.refs.length
              ? `<p class="sm-note"><span class="badge warn">沒放進計劃書</span>${esc(h.omit ?? '')}</p>`
              : '';
          const check = print ? '' : `<input type="checkbox" class="sm-done" data-key="${esc(`${v.source}#${h.path}`)}" aria-label="標記「${esc(h.text)}」已核對">`;
          return `<section class="sm-sec lv${h.level}" id="${id}"><div class="sm-head"><label>${check}<span class="sm-title">${esc(h.text)}</span></label>${parent ? `<span class="sm-parent">${esc(parent)}</span>` : ''}${open(docHref(index, v.source, h.path), '在原文開這一節')}</div>${pairs}${related}${status}${followNotes(v.source, h.path)}</section>`;
        })
        .join('');
      const title = docTitle(index, v.source);
      return `${views.length > 1 ? `<h3>${esc(title)}</h3>` : ''}${rows}`;
    })
    .join('');
  const first = views[0]?.headings.length ? specSectionId(0, 0) : '';
  const progress = print
    ? ''
    : `<p class="sm-progress" data-block="progress" data-total="${total}">已核對 <b class="sm-count">0</b>／${total} 節<span class="sm-next"> · ${first ? continueButton(first,views[0].headings[0].text) : ''}</span></p>`;
  const specLinks = views.map((v) => open(docHref(index, v.source), `開 ${esc(docTitle(index, v.source))}`)).filter(Boolean).join(' ');
  return `<h2>規格對照</h2><p class="sub">照規格的章節順序，一節一節對：左邊是規格原句和它引用的子規格段落，右邊是計劃書怎麼寫。點「在原文開這一節」對照原文。${specLinks ? `<br>${specLinks}` : ''}</p>${progress}<div class="spec-map">${body}</div>${checkRecord(plan, views, index)}`;
}

/** 檢查紀錄：腳本核對過什麼。預設摺起來，放在頁尾。 */
function checkRecord(plan: Plan, views: ReturnType<typeof sectionViews>, index: DocIndex | undefined): string {
  const docs = views
    .map((v) => {
      const atoms = v.headings.flatMap((h) => h.atoms);
      const count = (st: string) => atoms.filter((a) => a.status === st).length;
      const d = index?.docs[v.source];
      const mapped = v.headings.filter((h) => h.mapped).length;
      return `<li>${esc(docTitle(index, v.source))}${d?.version ? `（v${d.version}）` : ''}：檔案 <code>${esc(v.source)}</code>，${v.headings.length} 節，已對照 ${mapped} 節；引號、連結、數字共 ${atoms.length} 處，放進計劃書 ${count('in')}、寫了省略理由 ${count('omitted')}${count('missing') ? `、<span class="miss">漏掉 ${count('missing')}</span>` : ''}</li>`;
    })
    .join('');
  const linked = (plan.coverage?.linked ?? [])
    .map((f) => {
      const d = index?.docs[f];
      return `<li>${esc(docTitle(index, f))}${d?.version ? `（v${d.version}）` : ''}：第 ${d?.depth ?? '?'} 層引用，檔案 <code>${esc(f)}</code></li>`;
    })
    .join('');
  const follows = plan.coverage?.follows?.length ?? 0;
  return `<details class="sm-record"><summary>檢查紀錄（${views.length} 份來源）</summary><ul>${docs}</ul>${linked ? `<p>引用的子規格：</p><ul>${linked}</ul>` : ''}<p>依據鏈 ${collectTraces(plan).reduce((n, u) => n + u.trace.length, 0)} 條，不展開的連結 ${follows} 個（都寫了理由）。原句、連結、章節由腳本逐字核對。</p></details>`;
}

/** 離線規格頁的篩選。頁外連結若指到被篩掉的列，切回全部並由分頁程式展開來源節。 */
function ledgerMapFilters(): void {
  const map = document.querySelector<HTMLElement>('[data-ledger-map]');
  if (!map) return;
  const buttons = Array.from(map.querySelectorAll<HTMLButtonElement>('[data-rule-filter]'));
  const sections = Array.from(map.querySelectorAll<HTMLElement>('[data-rule-section]'));
  const docs = Array.from(map.querySelectorAll<HTMLElement>('[data-rule-document]'));
  const groups = Array.from(map.querySelectorAll<HTMLElement>('[data-review-group]')).map(el => ({
    el, section: el.closest<HTMLElement>('[data-rule-section]')!,
    parents: (el.dataset.groupPath ?? '').split(' ').filter(Boolean),
    box: el.querySelector<HTMLInputElement>('.sm-done')!,
    body: el.querySelector<HTMLElement>('.review-body')!,
    toggle: el.querySelector<HTMLButtonElement>('[data-rule-group]')!,
    context: el.querySelector<HTMLElement>('.group-context'),
    changes: el.querySelector<HTMLElement>('.review-changes'),
    extra: el.querySelector<HTMLElement>('.review-more'),
    rows: Array.from(el.querySelectorAll<HTMLElement>('[data-rule-id]')),
  }));
  const open = new Set<string>();
  const empty = map.querySelector<HTMLElement>('.rule-empty')!;
  let filter = 'all';
  let arrival: string | undefined;
  function matches(row: HTMLElement): boolean { return row.dataset.ruleFilters!.split(' ').includes(filter); }
  function matchingGroups(): Set<string> {
    const matching = new Set<string>();
    for (const g of groups) if (g.rows.some(matches)) for (const id of [...g.parents, g.el.id]) matching.add(id);
    return matching;
  }
  function paint(): void {
    const visible = matchingGroups();
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.ruleFilter === filter));
    const visibleSections = new Set<HTMLElement>();
    for (const g of groups) {
      if (visible.has(g.el.id)) visibleSections.add(g.section);
      g.el.hidden = !visible.has(g.el.id) || g.parents.some(id => !open.has(id));
      if (g.context) g.context.hidden = filter === 'all' && arrival !== g.el.id;
      g.body.hidden = !open.has(g.el.id);
      g.toggle.setAttribute('aria-expanded', String(!g.body.hidden));
      g.toggle.parentElement!.toggleAttribute('open', !g.body.hidden);
      for (const row of g.rows) row.hidden = !matches(row);
      if (g.changes) g.changes.hidden = !g.changes.querySelector('[data-rule-id]:not([hidden])');

    }
    for (const g of groups) if (g.extra instanceof HTMLDetailsElement) g.extra.hidden = !g.extra.querySelector('[data-rule-id]:not([hidden])');
    for (const section of sections) section.hidden = !visibleSections.has(section);
    for (const doc of docs) doc.hidden = !doc.querySelector('[data-rule-section]:not([hidden])');
    const removed=map!.querySelector<HTMLElement>('[data-removed]');
    if(removed) {
      for(const row of removed.querySelectorAll<HTMLElement>('[data-rule-id]')) row.hidden=!matches(row);
      removed.hidden=!removed.querySelector('[data-rule-id]:not([hidden])');
    }
    empty.hidden = visibleSections.size > 0 || !!(removed && !removed.hidden);
  }
  function focusGroup(group?: typeof groups[number]): void {
    if (!group) return;
    arrival = group.el.id;
    for (const key of [...group.parents,group.el.id]) open.add(key);
    if (group.section instanceof HTMLDetailsElement) group.section.open = true;
  }
  for (const g of groups) {
    g.toggle.addEventListener('click', event => {
      event.preventDefault();
      if (!open.delete(g.el.id)) open.add(g.el.id);
      paint();
    });
  }
  for (const button of buttons) button.addEventListener('click', () => {
    filter = button.dataset.ruleFilter!;
    arrival = undefined;
    paint();
  });
  map.querySelector('[data-ui="continue"]')?.addEventListener('click', event => {
    const id = (event.currentTarget as HTMLElement).getAttribute('aria-controls');
    const group = groups.find(g => g.el.id === id);
    if (!group) return;
    if (!matchingGroups().has(group.el.id)) filter = 'all';
    focusGroup(group);
    paint();
    group.el.scrollIntoView({block:'start'});
  });
  function reveal(target: HTMLElement): void {
    const section = target.closest<HTMLDetailsElement>('[data-rule-section]');
    if (!section) {
      const removed = target.closest<HTMLElement>('[data-removed] [data-rule-id]');
      if (removed && !matches(removed)) { filter = 'all'; paint(); }
      return;
    }
    const group = groups.find(g => g.el.contains(target));
    const row = target.closest<HTMLElement>('[data-rule-id]');
    if (section.hidden || (row && !matches(row)) || (group && !matchingGroups().has(group.el.id))) filter = 'all';
    const selected = group ?? groups.find(g => g.section === section && !g.box.checked) ?? groups.find(g => g.section === section);
    focusGroup(selected);
    if (row?.closest('[data-extra-list]') && group?.extra instanceof HTMLDetailsElement) group.extra.open = true;
    paint();
  }
  map.addEventListener('show-ledger-target', event => { if (event.target instanceof HTMLElement) reveal(event.target); });
  map.addEventListener('click', event => {
    const link = (event.target as Element)?.closest('a[href^="#"]');
    link?.closest<HTMLElement>('[popover]')?.hidePopover();
  });
  const target = document.getElementById(window.location.hash.slice(1));
  if (target?.closest('[data-rule-section]') && map.contains(target)) reveal(target);
  else { for (const section of sections) if (section instanceof HTMLDetailsElement) section.open = false; focusGroup(groups.find(g=>!g.box.checked)); paint(); }
}

/** 規格對照的核對勾選：存在這台電腦的瀏覽器，換台電腦不會帶過去 */
function specMapProgress(storeKey: string, nextLabel: string): void {
  const boxes = Array.from(document.querySelectorAll<HTMLInputElement>('.sm-done'));
  const bar = document.querySelector<HTMLElement>('.sm-progress');
  if (!bar || !boxes.length) return;
  let done: string[] = [];
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(storeKey) ?? '[]');
    if (Array.isArray(saved)) done = saved.filter((key): key is string => typeof key === 'string');
  } catch {
    done = [];
  }
  // Let a shorter next-group title reuse the space already occupied on this viewport.
  window.addEventListener('resize', () => { bar.style.minHeight = ''; });
  const update = () => {
    if (bar.offsetHeight) bar.style.minHeight = bar.offsetHeight + 'px';
    const checked = boxes.filter((b) => b.checked);
    (bar.querySelector('.sm-count') as HTMLElement).textContent = String(checked.length);
    const next = boxes.find((b) => !b.checked);
    const span = bar.querySelector('.sm-next') as HTMLElement;
    const advance = span.querySelector<HTMLButtonElement>('[data-ui="continue"]');
    if (advance) {
      advance.hidden = !next;
      if (next) {
        const group = next.closest<HTMLElement>('[data-review-group], .sm-sec')!;
        advance.setAttribute('aria-controls',group.id);
        advance.textContent = nextLabel + '：' + (group.querySelector('.sm-title')?.textContent ?? '') + ' →';
      }
    }
    for (const b of boxes) b.closest('[data-review-group], .sm-sec')?.classList.toggle('done', b.checked);
  };
  if (!bar.closest('[data-ledger-map]')) bar.querySelector('[data-ui="continue"]')?.addEventListener('click',e => {
    const target = (e.currentTarget as HTMLElement).getAttribute('aria-controls');
    if (target) document.getElementById(target)?.scrollIntoView();
  });
  for (const b of boxes) {
    b.checked = done.includes(b.dataset.key ?? '');
    b.addEventListener('change', () => {
      const keys = boxes.filter((x) => x.checked).map((x) => x.dataset.key ?? '');
      try {
        window.localStorage.setItem(storeKey, JSON.stringify(keys));
      } catch {
        // 瀏覽器不准存就只在這次開啟有效
      }
      update();
    });
  }
  update();
}
