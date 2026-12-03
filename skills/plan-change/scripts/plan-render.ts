/**
 * 把通過檢查的 plan.json 套成固定版型：Markdown 與分頁 HTML（print 模式給 PDF 用）。
 * 代號換名稱、連結、固定說明文字都由這裡產生；同一份輸入永遠產出同樣的文字。
 */
/// <reference lib="dom" />
import { STAGE_COLORS, circled, compressCodes, computeFinishStages, computeStages, isHard, renderGraphSvg, stageClass } from './plan-graph.ts';
export { compressCodes };
import type { ImageEntry } from './plan-images.ts';
import { figureVersionNote } from './plan-images.ts';
import type { Block, Figure, Item, Mark, Plan, Question, Section, Source, Work } from './plan-schema.ts';
import { DEVICE_LABEL, IMPACTS, IMPACT_LABEL, apiPath } from './plan-schema.ts';
import type { ApiSnapshots } from './plan-po.ts';
import type { DiagramSrc, SharedPart } from './plan-po-render.ts';
import { PO_CSS, SHARED_PARTS, apiChip, apiDialog, poDiagrams, poMarkdown, poPages, poPartMarkdown, poPlanPartMarkdown, poWorkHtml, poWorkMarkdown } from './plan-po-render.ts';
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
const MARK_LEGEND_MD = '標記：✅ 定案、💡 建議、❓ 待確認。展開「完整規則」可看規格原文的整理。';
const MARK_LEGEND_HTML = `標記：${(['done', 'suggest', 'open'] as const).map((m) => `<span class="mark ${m}">${MARK_LABEL[m]}</span>`).join('')}。展開「完整規則」可看規格原文的整理。`;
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
const GRAPH_TIPS = [
  '由左到右分批：同一批的工作可以同時開工。',
  '箭頭 A → B：B 開工前，要等 A 先交付箭頭上的東西（滑過箭頭可以看是什麼），不一定要 A 整項做完。',
  '能從其他箭頭推得的關係不重畫；要等很多項的工作直接寫在方塊上，例如「要等 T2–T12」。',
  '點線：只等對方先交出一部分（線上寫是哪部分），之後兩項可以同時做，所以可能在同一批。',
  '滑過一項工作：只亮出它的箭頭，並顯示虛線。虛線表示可以先開工，接上真實資料或元件時才需要對方完成。',
  '點方塊打開那張工作卡。',
];
const OWNER_TIP = '「負責」是建議的單一修改責任，還沒指派人員。';
const FINISH_TIP = '最早可以完成的批次：要等的工作（包括串接時才要的）都完成後，這項才算完成。';
const IMPACT_TIPS = [
  '擋開工：受影響的工作不能開始。',
  '擋局部：可以先做其他部分，受影響的區塊、欄位或路徑要等；實作規則還沒定（例如缺值怎麼處理、資料怎麼接）屬於這級。',
  '擋驗收：規則已定、可以做完，只有正式聯測或驗收要等真實資料或環境。',
  '不擋本版：只影響日後。',
];

/** 圖片清單；由 plan.ts 讀 images.json 後傳進來，用來在圖說後面加版本。 */
let manifest: ImageEntry[] = [];

export { circled };
const APPENDIX_B_INTRO = '每題固定四欄：影響、背景、解除、可先做。';
const APPENDIX_CODES_INTRO = '給追蹤與跟 AI 溝通用；正文不使用這些代號。HTML 版可以直接用「#代號」開到對應的卡片或題目。';

const stars = (n: number) => '★'.repeat(n);
const workName = (plan: Plan, id: string) => plan.works.find((w) => w.id === id)?.name ?? id;
const questionTitle = (plan: Plan, id: string) => plan.questions.find((q) => q.id === id)?.title ?? id;
/** 題目照代號順序排；不擋開工的另外加標籤。 */
const ordered = (plan: Plan) => [...plan.questions].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));

interface Pages {
  appendix: { key: string; letter: string; title: string }[];
}

function appendixPages(plan: Plan): Pages['appendix'] {
  const list = [
    { key: 'baseline', title: '查核基準與來源' },
    // 沒有待確認問題就不放這個附錄，後面的附錄字母往前遞補
    ...(plan.questions.length ? [{ key: 'questions', title: '待確認追蹤' }] : []),
    ...(plan.commands ? [{ key: 'commands', title: plan.commands.title }] : []),
    { key: 'requirements', title: '需求對照' },
    { key: 'codes', title: '代號對照' },
  ];
  return list.map((p, i) => ({ ...p, letter: String.fromCharCode(65 + i) }));
}

function questionIntro(plan: Plan, pointer = '每題的背景與可先做的工作見附錄「待確認追蹤」。'): string {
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

function mdSources(sources: Source[] | undefined): string[] {
  if (!sources?.length) return [];
  const parts = sources.map((s) => (s.href ? `[${s.label}](${s.href})` : `${s.label} \`${s.code}\``));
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

/** 可同時做：「名稱 (代號)」；withNote 時接上補充。 */
function parallelText(plan: Plan, w: Work, withNote: boolean, name = (id: string) => `${workName(plan, id)} (${id})`): string {
  const list = w.parallelWith.map(name).join('、');
  if (!list) return w.parallelNote ?? '—';
  return withNote && w.parallelNote ? `${list}。${w.parallelNote}` : list;
}

function mdQuestionImpact(plan: Plan, q: Question): string {
  const names = q.blocks.map((id) => workName(plan, id));
  return [names.join('、') || q.blocksNote, q.impactNote].filter(Boolean).join('。');
}

function renderPlanMarkdown(plan: Plan, opts: { manifest?: ImageEntry[]; includeWorks?: boolean; po?: 'all' | 'plan' | 'none'; lint?: boolean; diagrams?: DiagramSrc } = {}): string {
  manifest = opts.manifest ?? [];
  const includeWorks = opts.includeWorks ?? true;
  const poMode = opts.po ?? 'all';
  const out: string[] = [];
  const push = (...lines: string[]) => out.push(...lines);
  const pages = appendixPages(plan);
  const letter = (key: string) => pages.find((p) => p.key === key)!.letter;

  push(`# ${plan.ticket}｜${plan.title}`, '');
  push(`> **狀態：**${plan.status}`);
  if (plan.revision) push(`> **本版變更（${plan.revision.label}）：**${plan.revision.changes}`);
  if (plan.guide) push(`> **導讀：**[${plan.guide.label}](${plan.guide.href})`);
  push('');

  push('## 0. 怎麼讀這份', '', ...HOW_TO_READ.map((t) => `- ${t}`), `- ${MARK_LEGEND_MD}`, '');

  push('## 1. 決策頁', '', questionIntro(plan), '');
  if (plan.crossTeamDraft) push(`可直接轉貼給各團隊的版本：[${plan.crossTeamDraft.label}](${plan.crossTeamDraft.href})`, '');
  push(...mdQuestionTable(plan));
  push('### 範圍', '', '✅ **這張單要做**', '', ...mdItems(plan.scope.doing), '');
  if (plan.scope.notDoing.length) push('**不在這張單**', '', ...mdItems(plan.scope.notDoing), '');
  if (plan.scope.rationale.length) push('**取捨依據**', '', ...mdItems(plan.scope.rationale), '');
  push(...mdSources(plan.scope.sources));
  if (plan.settled.items.length) push('### 已定案的重點', '', ...mdItems(plan.settled.items), '', ...mdSources(plan.settled.sources));
  push('### 會卡上線的路徑與外部等待', '', ...mdItems(plan.criticalPath), '');

  const stages = computeStages(plan.works);
  const finishes = computeFinishStages(plan.works);
  push('## 2. 工作總覽', '', '| 代號 | 工作 | 難度 | 批次 | 完成 | 要等 | 可同時做 |', '|---|---|---|---|---|---|---|');
  for (const w of plan.works) push(`| ${w.id} | ${mdCell(w.name)} | ${stars(w.stars)} | ${circled(stages.get(w.id) ?? 1)} | ${circled(finishes.get(w.id) ?? 1)} | ${depCodes(w)} | ${mdCell(parallelText(plan, w, false))} |`);
  push('', `- **批次：**${STAGE_TIP}`, `- **完成：**${FINISH_TIP}`, `- **要等：**${WAIT_TIP}`, `- **負責：**${OWNER_TIP}`, '- 分批流程圖只在 HTML 版。', '');
  push('<details>', '<summary>星級怎麼算</summary>', '', '| 星級 | 意思 |', '|---|---|', ...STAR_TABLE.map(([k, v]) => `| ${k} | ${v} |`), '', '</details>', '');

  if (includeWorks) {
    push('## 3. 工作卡', '');
    for (const w of plan.works) push(...mdWork(plan, w));
  }

  if (plan.shared.length) {
    push('## 4. 共通規則與契約', '');
    for (const s of plan.shared) push(`### ${s.title}`, '', ...mdSection(s));
  }
  if (plan.deploy) push(`## 5. ${plan.deploy.title}`, '', ...mdSection(plan.deploy));
  if (poMode === 'all') push(...poMarkdown(plan, '6. 共用規格', opts.diagrams));
  if (poMode === 'plan') push(...poPlanPartMarkdown(plan));

  push(`## 附錄 ${letter('baseline')}　查核基準與來源`, '', ...mdItems(plan.baseline.items), '', ...mdSources(plan.baseline.sources));

  if (plan.questions.length) push(`## 附錄 ${letter('questions')}　待確認追蹤`, '', `${APPENDIX_B_INTRO}${plan.crossTeamDraft ? `解除條件就是[${plan.crossTeamDraft.label}](${plan.crossTeamDraft.href})對應的一列回覆。` : ''}`, '');
  push(...mdQuestionDetails(plan));

  if (plan.commands) push(`## 附錄 ${letter('commands')}　${plan.commands.title}`, '', ...mdSection(plan.commands));

  push(`## 附錄 ${letter('requirements')}　需求對照`, '', '| 代號 | 需求 | 預期結果 | 負責的工作 |', '|---|---|---|---|');
  for (const r of plan.requirements) {
    const works = r.worksNote ?? r.works.map((id) => workName(plan, id)).join('、');
    push(`| ${r.id} | ${mdCell(r.name)} | ${mdCell(r.expected)} | ${mdCell(works)} |`);
  }
  push('');

  push(`## 附錄 ${letter('codes')}　代號對照`, '', APPENDIX_CODES_INTRO, '', '| 代號 | 名稱 |', '|---|---|');
  for (const w of plan.works) push(`| ${w.id} | ${mdCell(w.name)} |`);
  for (const q of plan.questions) push(`| ${q.id} | ${mdCell(q.title)} |`);
  for (const r of plan.requirements) push(`| ${r.id} | ${mdCell(r.name)} |`);
  // 排版檢查用的版本不放 API 路徑：路徑是後端定的、撰寫者縮不短
  for (const a of plan.apis) push(opts.lint ? `| ${a.id} | ${mdCell(a.name)} |` : `| ${a.id} | ${mdCell(a.name)} \`${apiPath(a)}\` |`);
  push('', `<!-- ${GENERATED_MARK}；要修改請改 plan.json 後重跑 -->`);
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

/** 決策頁的問題表 */
function mdQuestionTable(plan: Plan): string[] {
  if (!plan.questions.length) return [];
  return [
    '| 問題 | 問誰 | 卡住哪些工作 |',
    '|---|---|---|',
    ...ordered(plan).map((q) => {
      const blocks = q.blocks.map((id) => workName(plan, id)).join('、') || q.blocksNote || '';
      return `| ${q.id}：${mdCell(q.ask)}（${IMPACT_LABEL[q.impact]}） | ${mdCell(q.who)} | ${mdCell(blocks)} |`;
    }),
    '',
  ];
}

/** 待確認追蹤：每題的影響、背景、解除、可先做 */
function mdQuestionDetails(plan: Plan): string[] {
  const out: string[] = [];
  for (const q of ordered(plan)) {
    out.push(`**${q.id} ${q.title}：${q.ask}**（${IMPACT_LABEL[q.impact]}）`, '');
    out.push(`- 影響：${mdQuestionImpact(plan, q)}`);
    if (q.background) out.push(`- 背景：${q.background}`);
    if (q.resolve.length === 1 && !q.resolve[0].children) out.push(`- 解除：${q.resolve[0].text}`);
    else out.push('- 解除：', ...mdItems(q.resolve, '  '));
    out.push(`- 可先做：${q.canDoNow}`, '');
  }
  return out;
}

const tidy = (lines: string[]) => `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;

/**
 * includePo：false 時不含 PO 篇幅。
 * forLint：給排版檢查用，不含 PO 篇幅（PO 欄位由 plan-po.ts 檢查），代號對照也不放 API 路徑。
 */
export function renderMarkdown(plan: Plan, opts: { manifest?: ImageEntry[]; includePo?: boolean; forLint?: boolean; diagrams?: DiagramSrc } = {}): string {
  const po = opts.includePo === false || opts.forLint ? 'none' : 'all';
  return renderPlanMarkdown(plan, { manifest: opts.manifest, includeWorks: true, po, lint: opts.forLint, diagrams: opts.diagrams });
}

/** 渲染單張工作卡的 Markdown（與 renderMarkdown 內的單張卡格式一致）。 */
/** diagrams：要嵌進 Markdown 的圖（poDiagrams 的 name → 圖片網址），例如上傳成 Jira 附件後的位置；沒給就只有表格 */
export function renderWorkMarkdown(plan: Plan, workId: string, opts: { manifest?: ImageEntry[]; diagrams?: DiagramSrc } = {}): string {
  const work = plan.works.find((w) => w.id === workId);
  if (!work) throw new Error(`Unknown work id: ${workId}`);
  manifest = opts.manifest ?? [];
  return tidy([...mdWork(plan, work), ...poWorkMarkdown(plan, work, opts.diagrams)]);
}

/**
 * 渲染 Jira 共用子任務的 Markdown。
 * - plan：協調層（renderMarkdown 去掉「3. 工作卡」）；有 PO 篇幅時只附前提、端口與各端注意事項。
 * - questions：確認管理（決策頁問題表與待確認追蹤）。
 * - acceptance、model、demo：PO 篇幅切出來的內部驗收重點、model／interface、Demo 議程；沒有 po 時報錯。
 */
export function renderSharedMarkdown(plan: Plan, part: string = 'plan', opts: { manifest?: ImageEntry[]; diagrams?: DiagramSrc } = {}): string {
  if (!SHARED_PARTS.includes(part as SharedPart)) throw new Error(`Unknown shared markdown part: ${part}`);
  if (part === 'plan') return renderPlanMarkdown(plan, { manifest: opts.manifest, includeWorks: false, po: 'plan' });
  manifest = opts.manifest ?? [];
  if (part === 'questions') return tidy(['## 確認管理', '', questionIntro(plan, '每題的背景與可先做的工作列在表格下方。'), '', ...mdQuestionTable(plan), ...mdQuestionDetails(plan)]);
  return tidy(poPartMarkdown(plan, part as 'acceptance' | 'model' | 'demo', opts.diagrams));
}

/** 總表的「要等」：開工前要等的列代號，只等一部分的標「部分」，串接時才要的放括號。 */
function depCodes(w: Work): string {
  const now = w.dependsOn.filter((d) => !d.later).map((d) => (d.part ? `${d.id}（部分）` : d.id));
  const later = w.dependsOn.filter((d) => d.later).map((d) => d.id);
  return [now.join('、') || '—', later.length ? `（串接：${later.join('、')}）` : ''].join('');
}

/** 卡片的「要等」：代號、名稱與等的東西。同一件事等 4 項以上時只列代號區間。 */
function depNames(plan: Plan, w: Work, link = (id: string) => `${id} ${workName(plan, id)}`): string {
  const fmt = (list: typeof w.dependsOn) => {
    const groups = new Map<string, string[]>();
    for (const d of list) groups.set(d.note, [...(groups.get(d.note) ?? []), d.id]);
    return [...groups]
      .map(([note, ids]) => (ids.length >= 4 ? `${compressCodes(ids).join('、')}（${note}）` : ids.map((id) => `${link(id)}（${note}）`).join('、')))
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

function mdWork(plan: Plan, w: Work): string[] {
  const lines: string[] = [`### ${w.id} ${w.name} ${stars(w.stars)}`, ''];
  lines.push(...mdFigure(w.figure));
  lines.push('**這項在做什麼**', '', w.summary, '');
  const blocked = [w.blockedBy.map((id) => `${questionTitle(plan, id)}（${impactOf(plan, id)}）`).join('、'), w.blockedNote].filter(Boolean).join('；') || '無';
  const depBasis = w.dependsOn.filter((d) => d.basis).map((d) => `  - 依據（${d.id} ${workName(plan, d.id)}）：${d.basis}`);
  const parBasis = w.parallelBasis ? [`  - 依據：${w.parallelBasis}`] : [];
  lines.push(
    '**負責與開工**',
    '',
    `- 負責：${w.owner}`,
    `- 開工條件：${[w.start, w.startNote].filter(Boolean).join('。')}`,
    `- 要等：${depNames(plan, w)}`,
    ...depBasis,
    `- 可同時做：${parallelText(plan, w, true)}`,
    ...parBasis,
    `- 卡住的問題：${blocked}`,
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
      const external = /^https?:\/\//.test(m[3]);
      out += `<a href="${esc(m[3])}"${external ? ' target="_blank" rel="noopener"' : ''}>${esc(m[2])}</a>`;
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

function htmlItems(list: Item[], basePath?: string): string {
  return `<ul${attrListPath(basePath)}>${list
    .map(
      (i, idx) =>
        `<li>${markBadge(i.mark)}${wrapText(inline(i.text), basePath ? `${basePath}[${idx}].text` : undefined)}${
          i.children ? htmlItems(i.children, basePath ? `${basePath}[${idx}].children` : undefined) : ''
        }</li>`,
    )
    .join('')}</ul>`;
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
    s.href ? `<a href="${esc(s.href)}"${/^https?:/.test(s.href) ? ' target="_blank" rel="noopener"' : ''}>${esc(s.label)}</a>` : `${esc(s.label)} <code>${esc(s.code ?? '')}</code>`,
  );
  return `<p class="sources">來源：${parts.join(' · ')}</p>`;
}

/** 圖片的實際 src。plan.ts 會換成內嵌的 data URI，讓 HTML 單檔也能看到圖。 */
type ImageResolver = (src: string) => string;
let resolveImage: ImageResolver = (src) => src;

/** 說明小圖示：點一下展開，不用程式也能用（details）。列印時直接展開。 */
function tip(content: string, print: boolean): string {
  return `<details class="tip"${print ? ' open' : ''}><summary aria-label="說明">!</summary><div class="tip-body">${content}</div></details>`;
}

/** 圖庫：每張圖標裝置；點圖開燈箱，可左右切換同一組的圖。缺的裝置寫原因。 */
function htmlFigure(f: Figure | undefined, basePath?: string): string {
  if (!f) return '';
  const shots = f.images
    .map((img, i) => `<button type="button" class="shot" data-i="${i}"><img src="${esc(resolveImage(img.src))}" alt="${esc(`${DEVICE_LABEL[img.device]}：${img.alt}`)}" style="max-width:${img.width ?? 320}px"><span class="dev">${DEVICE_LABEL[img.device]}</span></button>`)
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

const workLink = (plan: Plan, id: string) => `<a href="#${id}">${esc(workName(plan, id))}</a>`;
const questionLink = (plan: Plan, id: string) => `<a href="#${id}">${esc(questionTitle(plan, id))}</a>`;

interface PageDef {
  id: string;
  nav: string;
  group: string;
  code?: string;
  workIndex?: number;
  body: string;
}

function buildPages(plan: Plan, print: boolean): PageDef[] {
  const apx = appendixPages(plan);
  const pages: PageDef[] = [];
  const header = `<header class="doc-head"><p class="ticket">${esc(plan.ticket)}</p><h1${attrPath('title')}>${esc(plan.title)}</h1><dl>
<dt>狀態</dt><dd${attrPath('status')}>${inline(plan.status)}</dd>
${
  plan.revision
    ? `<dt>本版變更</dt><dd>${wrapText(esc(plan.revision.label), 'revision.label')}：${wrapText(
        inline(plan.revision.changes),
        'revision.changes',
      )}</dd>`
    : ''
}
${plan.guide ? `<dt>導讀</dt><dd><a href="${esc(plan.guide.href ?? '')}">${esc(plan.guide.label)}</a></dd>` : ''}
</dl></header>`;
  pages.push({ id: 'home', nav: '怎麼讀這份', group: '開始', body: `${header}<h2>怎麼讀這份</h2><ul>${HOW_TO_READ.map((t) => `<li>${inline(t)}</li>`).join('')}<li>${MARK_LEGEND_HTML}</li></ul>` });

  const qRows = ordered(plan)
    .map((q) => {
      const qi = plan.questions.indexOf(q);
      const blocks =
        q.blocks.map((id) => workLink(plan, id)).join('、') ||
        (q.blocksNote ? wrapText(esc(q.blocksNote), `questions[${qi}].blocksNote`) : '');
      return `<tr><td><a href="#${q.id}"><span class="qid">${q.id}：</span>${wrapText(
        inline(q.ask),
        `questions[${qi}].ask`,
      )}</a> ${impactTag(q.impact)}</td><td${attrPath(`questions[${qi}].who`)}>${inline(q.who)}</td><td>${blocks}</td></tr>`;
    })
    .join('');
  pages.push({
    id: 'decisions',
    nav: '決策頁',
    group: '開始',
    body: `<h2>決策頁</h2>
<p>${inline(questionIntro(plan))}${plan.crossTeamDraft ? ` 可直接轉貼的版本：<a href="${esc(plan.crossTeamDraft.href ?? '')}">${esc(plan.crossTeamDraft.label)}</a>` : ''}</p>
${qRows ? `<table class="questions"><thead><tr><th>問題${tip(`<ul>${IMPACT_TIPS.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`, print)}</th><th>問誰</th><th>卡住哪些工作</th></tr></thead><tbody>${qRows}</tbody></table>` : ''}
<h3>範圍</h3><h4><span class="mark done">定案</span>這張單要做</h4>${htmlItems(plan.scope.doing, 'scope.doing')}
${plan.scope.notDoing.length ? `<h4>不在這張單</h4>${htmlItems(plan.scope.notDoing, 'scope.notDoing')}` : ''}
${plan.scope.rationale.length ? `<h4>取捨依據</h4>${htmlItems(plan.scope.rationale, 'scope.rationale')}` : ''}${htmlSources(plan.scope.sources)}
${plan.settled.items.length ? `<h3>已定案的重點</h3>${htmlItems(plan.settled.items, 'settled.items')}${htmlSources(plan.settled.sources)}` : ''}
<h3>會卡上線的路徑與外部等待</h3>${htmlItems(plan.criticalPath, 'criticalPath')}`,
  });

  const stages = computeStages(plan.works);
  const finishes = computeFinishStages(plan.works);
  const depLinks = (w: Work) => {
    const a = (id: string) => `<a href="#${id}" title="${esc(workName(plan, id))}">${id}</a>`;
    const now = w.dependsOn.filter((d) => !d.later).map((d) => (d.part ? `${a(d.id)}<span class="later">（部分）</span>` : a(d.id)));
    const later = w.dependsOn.filter((d) => d.later).map((d) => a(d.id));
    return `${now.join('、') || '—'}${later.length ? ` <span class="later">（串接：${later.join('、')}）</span>` : ''}`;
  };
  const parCell = (w: Work) =>
    w.parallelWith.length ? w.parallelWith.map((id) => `${esc(workName(plan, id))} <a href="#${id}" class="ref">(${id})</a>`).join('、') : inline(w.parallelNote ?? '—');
  const wRows = plan.works
    .map((w) => `<tr><td class="code-col"><a href="#${w.id}">${w.id}</a></td><td><a href="#${w.id}">${esc(w.name)}</a></td><td class="stars">${stars(w.stars)}</td><td class="batch ${stageClass(stages.get(w.id) ?? 1)}">${circled(stages.get(w.id) ?? 1)}</td><td class="batch ${stageClass(finishes.get(w.id) ?? 1)}">${circled(finishes.get(w.id) ?? 1)}</td><td>${depLinks(w)}</td><td>${parCell(w)}</td></tr>`)
    .join('');
  const starRows = STAR_TABLE.map(([k, v]) => `<tr><td class="stars">${k}</td><td>${esc(v)}</td></tr>`).join('');
  pages.push({
    id: 'overview',
    nav: '工作總覽',
    group: '開始',
    body: `<h2>工作總覽</h2><table class="overview"><thead><tr><th class="nowrap">代號</th><th>工作</th><th>難度</th><th class="nowrap">批次${tip(esc(STAGE_TIP), print)}</th><th class="nowrap">完成${tip(esc(FINISH_TIP), print)}</th><th class="nowrap">要等${tip(esc(WAIT_TIP), print)}</th><th>可同時做</th></tr></thead><tbody>${wRows}</tbody></table>
<h3>分批流程圖${tip(`<ul>${GRAPH_TIPS.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`, print)}</h3>${renderGraphSvg(plan.works)}
<details class="stars-box"${print ? ' open' : ''}><summary>星級怎麼算</summary><table class="star-table"><thead><tr><th>星級</th><th>意思</th></tr></thead><tbody>${starRows}</tbody></table></details>`,
  });

  for (let wi = 0; wi < plan.works.length; wi += 1) {
    const w = plan.works[wi];
    const wp = `works[${wi}]`;
    const blocked =
      [
        w.blockedBy.map((id) => `${questionLink(plan, id)} ${impactTag(plan.questions.find((q) => q.id === id)?.impact ?? 'start')}`).join('、'),
        w.blockedNote ? wrapText(inline(w.blockedNote), `${wp}.blockedNote`, true) : '',
      ]
        .filter(Boolean)
        .join('；') || '無';
    const depTip = w.dependsOn.some((d) => d.basis)
      ? tip(`<ul>${w.dependsOn.filter((d) => d.basis).map((d) => `<li><b>${d.id} ${esc(workName(plan, d.id))}</b>：${inline(d.basis ?? '')}</li>`).join('')}</ul>`, print)
      : '';
    const parTip = w.parallelBasis ? tip(inline(w.parallelBasis), print) : '';
    const startHtml = editableMode
      ? `${wrapText(inline(w.start), `${wp}.start`, true)}${w.startNote ? `。${wrapText(inline(w.startNote), `${wp}.startNote`, true)}` : ''}`
      : inline([w.start, w.startNote].filter(Boolean).join('。'));
    const main = `<p class="summary"${attrPath(`${wp}.summary`)}>${inline(w.summary)}</p>${poWorkHtml(plan, w)}
<h3>負責與開工</h3><dl class="facts">
<dt>負責${tip(esc(OWNER_TIP), print)}</dt><dd${attrPath(`${wp}.owner`, true)}>${inline(w.owner)}</dd>
<dt>開工條件</dt><dd>${startHtml}</dd>
<dt>要等${depTip}</dt><dd${attrPath(`${wp}.dependsOn`, true)}>${depNames(plan, w, (id) => `<a href="#${id}">${id} ${esc(workName(plan, id))}</a>`)}</dd>
<dt>可同時做${parTip}</dt><dd${attrPath(`${wp}.parallelWith`, true)}>${w.parallelWith.map((id) => `<a href="#${id}">${id} ${esc(workName(plan, id))}</a>`).join('、')}${w.parallelWith.length && w.parallelNote ? '。' : ''}${w.parallelNote ? wrapText(inline(w.parallelNote), `${wp}.parallelNote`, true) : ''}</dd>
<dt>卡住的問題</dt><dd${attrPath(`${wp}.blockedBy`, true)}>${blocked}</dd></dl>
<h3>重點</h3>${htmlItems(w.keyPoints, `${wp}.keyPoints`)}
${
  w.details
    ? `<details${print ? ' open' : ''}${attrListPath(`${wp}.details.blocks`)}><summary${attrPath(`${wp}.details.title`)}>${esc(w.details.title)}</summary>${htmlBlocks(w.details.blocks, `${wp}.details.blocks`)}</details>`
    : ''
}
<h3>驗收</h3><ul class="checks"${attrListPath(`${wp}.acceptance`)}>${w.acceptance
      .map((a, j) => `<li><input type="checkbox" disabled> ${wrapText(inline(a), `${wp}.acceptance[${j}]`)}</li>`)
      .join('')}</ul>
<h3>風險</h3><p${attrPath(`${wp}.risk`)}>${inline(w.risk)}</p>${htmlSources(w.sources)}`;
    pages.push({
      id: w.id,
      nav: `${w.id} ${w.name}`,
      group: '工作卡',
      code: w.id,
      workIndex: wi,
      body: `<h2><span class="code">${w.id}</span>${wrapText(esc(w.name), `${wp}.name`)} <span class="stars"${attrPath(`${wp}.stars`, true)}>${stars(w.stars)}</span></h2>${
        w.figure ? `<div class="card"><div>${main}</div>${htmlFigure(w.figure, `${wp}.figure`)}</div>` : main
      }`,
    });
  }

  for (const p of poPages(plan, { inline, print })) pages.push({ ...p, group: '共用規格' });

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
    if (p.key === 'baseline') body = `${htmlItems(plan.baseline.items, 'baseline.items')}${htmlSources(plan.baseline.sources)}`;
    if (p.key === 'questions') {
      body = `<p>${APPENDIX_B_INTRO}${plan.crossTeamDraft ? `解除條件就是<a href="${esc(plan.crossTeamDraft.href ?? '')}">${esc(plan.crossTeamDraft.label)}</a>對應的一列回覆。` : ''}</p>${ordered(plan)
        .map((q) => {
          const qi = plan.questions.indexOf(q);
          const qp = `questions[${qi}]`;
          const impact = [
            q.blocks.map((id) => workLink(plan, id)).join('、') ||
              (q.blocksNote ? wrapText(esc(q.blocksNote), `${qp}.blocksNote`) : ''),
            q.impactNote ? wrapText(inline(q.impactNote), `${qp}.impactNote`) : '',
          ]
            .filter(Boolean)
            .join('。');
          const resolveHtml =
            q.resolve.length === 1 && !q.resolve[0].children
              ? `<dd${attrListPath(`${qp}.resolve`)}>${wrapText(inline(q.resolve[0].text), `${qp}.resolve[0].text`)}</dd>`
              : `<dd>${htmlItems(q.resolve, `${qp}.resolve`)}</dd>`;
          return `<div class="question" id="${q.id}"><h3><span class="code">${q.id}</span>${wrapText(esc(q.title), `${qp}.title`)} ${impactTag(q.impact)}</h3><p class="ask"${attrPath(`${qp}.ask`)}>${inline(q.ask)}</p><dl class="facts">
<dt>問誰</dt><dd${attrPath(`${qp}.who`)}>${inline(q.who)}</dd><dt>影響</dt><dd>${impact}</dd>${
            q.background ? `<dt>背景</dt><dd${attrPath(`${qp}.background`)}>${inline(q.background)}</dd>` : ''
          }
<dt>解除</dt>${resolveHtml}<dt>可先做</dt><dd${attrPath(`${qp}.canDoNow`)}>${inline(q.canDoNow)}</dd></dl></div>`;
        })
        .join('')}`;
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
      const row = (code: string, name: string, href?: string) => `<tr><td><code>${esc(code)}</code></td><td>${href ? `<a href="${href}">${esc(name)}</a>` : esc(name)}</td></tr>`;
      body = `<p>${APPENDIX_CODES_INTRO}</p><table><thead><tr><th class="nowrap">代號</th><th>名稱</th></tr></thead><tbody>${[
        ...plan.works.map((w) => row(w.id, w.name, `#${w.id}`)),
        ...plan.questions.map((q) => row(q.id, q.title, `#${q.id}`)),
        ...plan.requirements.map((r) => row(r.id, r.name, `#${r.id}`)),
        ...plan.apis.map((a) => (apiPopup(plan) ? `<tr><td><code>${esc(a.id)}</code></td><td>${apiChip(a, a.id)} <code>${esc(apiPath(a))}</code></td></tr>` : row(a.id, `${a.name} ${apiPath(a)}`))),
      ].join('')}</tbody></table>`;
    }
    pages.push({ id: `appendix-${p.key}`, nav: title, group: '附錄', body: `<h2>${esc(title)}</h2>${body}` });
  }
  return pages;
}

function htmlSection(s: Section, basePath?: string): string {
  const blocksHtml = htmlBlocks(s.blocks, basePath ? `${basePath}.blocks` : undefined);
  return `${htmlFigure(s.figure, basePath ? `${basePath}.figure` : undefined)}${
    editableMode && basePath ? `<div data-list-path="${esc(basePath)}.blocks">${blocksHtml}</div>` : blocksHtml
  }${htmlSources(s.sources)}`;
}

const CSS = `
:root{--ink:#1f2328;--muted:#5b636e;--line:#d8dde3;--soft:#f5f7f9;--accent:#1a7f5a;--warn:#b35900;--open:#8250df;--nav:280px}
*{box-sizing:border-box}
body{margin:0;color:var(--ink);font:16px/1.75 -apple-system,BlinkMacSystemFont,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;background:#fff}
a{color:#0b63c7;text-decoration:none}a:hover{text-decoration:underline}
code{font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--soft);padding:1px 5px;border-radius:4px}
.toc{position:fixed;inset:0 auto 0 0;width:var(--nav);overflow:auto;border-right:1px solid var(--line);background:#fbfcfd;padding:20px 16px}
.toc .t-ticket{font-size:13px;color:var(--muted);margin:0}.toc .t-title{font-weight:700;margin:2px 0 16px;line-height:1.4}
.toc h5{margin:18px 0 6px;font-size:12px;letter-spacing:.08em;color:var(--muted)}
.toc a{display:flex;justify-content:space-between;gap:8px;padding:5px 10px;border-radius:6px;color:var(--ink);font-size:14px;line-height:1.45}
.toc a:hover{background:var(--soft);text-decoration:none}.toc a .s{color:#c69026;font-size:11px;white-space:nowrap}
main{margin-left:var(--nav);padding:40px 56px 80px;max-width:calc(var(--nav) + 1120px)}
.js .page{display:none}.js .page.active{display:block}
.no-js .page{border-bottom:1px solid var(--line);padding-bottom:32px;margin-bottom:40px}.no-js .pager{display:none}
.page,.question,tr[id]{scroll-margin-top:24px}
.toc a.current{background:#e8f3ee;color:var(--accent);font-weight:600}
h1{font-size:28px;margin:0 0 12px;line-height:1.35}h2{font-size:24px;margin:0 0 20px;line-height:1.4}
h3{font-size:18px;margin:28px 0 10px}h4{font-size:15px;margin:18px 0 6px}
.doc-head .ticket{margin:0;color:var(--muted)}.doc-head dl{display:grid;grid-template-columns:5em 1fr;gap:4px 12px;margin:0 0 32px;padding:16px 20px;background:var(--soft);border-radius:10px}
.doc-head dt{color:var(--muted)}.doc-head dd{margin:0}
ul{padding-left:1.3em;margin:6px 0}li{margin:4px 0}li>ul{margin:2px 0}
table{border-collapse:collapse;width:100%;margin:10px 0 16px;font-size:15px}
th,td{border-bottom:1px solid var(--line);padding:8px 10px;text-align:left;vertical-align:top}th{background:var(--soft);font-weight:600}
.stars{color:#c69026;letter-spacing:1px;font-size:14px;white-space:nowrap}
.summary{font-size:17px;margin:0 0 8px}
dl.facts{display:grid;grid-template-columns:6.5em 1fr;gap:6px 14px;margin:8px 0}dl.facts dt{color:var(--muted)}dl.facts dd{margin:0}
.card{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:40px;align-items:start}
.card figure{margin:0}
.card .shot{max-height:440px;overflow:hidden;border-radius:8px}
.card .shot::after{content:'點擊看完整畫面';position:absolute;left:0;right:0;bottom:0;padding:40px 0 10px;text-align:center;font-size:12px;color:var(--muted);background:linear-gradient(rgba(255,255,255,0),#fff 70%)}
figure{margin:12px 0 20px}figure img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:8px;margin-bottom:8px}
figcaption{font-size:13px;color:var(--muted);line-height:1.6}
main>section>figure{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start}main>section>figure figcaption{flex-basis:100%}
details{margin:18px 0;border:1px solid var(--line);border-radius:10px;padding:2px 16px;background:#fcfcfd}
summary{cursor:pointer;padding:10px 0;font-weight:600;color:var(--muted)}details[open] summary{border-bottom:1px solid var(--line);margin-bottom:8px}
pre.diagram{font:13px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--soft);padding:14px 16px;border-radius:8px;overflow:auto}
ul.checks{list-style:none;padding-left:0}ul.checks li{display:flex;gap:8px;align-items:flex-start}ul.checks input{margin-top:7px}
.mark{display:inline-block;font-size:12px;line-height:1.6;padding:0 7px;margin-right:6px;border-radius:10px;font-weight:600;vertical-align:1px}
.mark.done{background:#e6f4ec;color:var(--accent)}.mark.suggest{background:#fff3e0;color:var(--warn)}.mark.open{background:#f1eafd;color:var(--open)}
.tag{font-size:12px;color:var(--muted);border:1px solid var(--line);border-radius:10px;padding:0 6px}
.tag.imp-start{color:#8f4a3f;background:#f6ebe8;border-color:#e2c4bd}.tag.imp-part{color:#86683a;background:#f6f0e4;border-color:#e3d3b3}
.tag.imp-finish{color:#55697d;background:#ecf0f4;border-color:#c9d3dd}.tag.imp-later{color:#7a7f86;background:#f3f4f5;border-color:#dcdfe3}
figcaption .ver{color:var(--muted)}
.question{padding:6px 0 14px;border-bottom:1px solid var(--line)}.question .ask{margin:0 0 6px}
.sources{font-size:13px;color:var(--muted);margin-top:24px}
.note{font-size:14px;color:var(--muted)}
td.batch{font-size:28px;line-height:1;color:var(--sc,var(--ink));text-align:center}
${STAGE_COLORS.map((c, i) => `.s${i + 1}{--sc:${c}}`).join('')}.qid{font-weight:700;margin-right:2px}a.ref{font:12px ui-monospace,SFMono-Regular,Menlo,monospace}
details.tip{display:inline-block;position:relative;margin:0 0 0 6px;padding:0;border:0;border-radius:0;background:none;vertical-align:1px;font-weight:400}
details.tip>summary,details.tip[open]>summary{padding:0;margin:0;border:0}
details.tip>summary{list-style:none;display:inline-grid;place-items:center;width:17px;height:17px;border-radius:50%;background:#e8ebef;color:#57606a;font:700 11px/1 sans-serif;cursor:pointer;padding:0}
details.tip>summary::-webkit-details-marker{display:none}details.tip[open]>summary{background:var(--accent);color:#fff;border:0;margin:0}
.tip-body{position:absolute;z-index:20;top:24px;left:-12px;width:320px;padding:10px 14px;background:#fff;border:1px solid var(--line);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.12);font-size:13px;line-height:1.7;color:var(--ink);text-align:left;white-space:normal}
.tip-body ul{margin:0;padding-left:1.1em}
details.stars-box{max-width:520px}
.gallery{display:flex;flex-direction:column;gap:12px}
.shot{position:relative;display:block;padding:0;border:0;background:none;cursor:zoom-in;text-align:left}
.shot img{margin-bottom:0}.shot .dev{position:absolute;top:8px;left:8px;background:rgba(31,35,40,.78);color:#fff;font-size:12px;padding:2px 8px;border-radius:10px}
.shot.missing{cursor:default;border:1px dashed var(--line);border-radius:8px;padding:34px 12px 12px;font-size:13px;color:var(--muted)}
main>section>.gallery{flex-direction:row;flex-wrap:wrap;align-items:flex-start}main>section>.gallery figcaption{flex-basis:100%}
body.lb-open{overflow:hidden}
.lightbox{position:fixed;inset:0;z-index:50;background:rgba(15,18,22,.88);display:grid;grid-template-columns:64px 1fr 64px;grid-template-rows:1fr auto;align-items:center}
.lightbox[hidden]{display:none}
.lb-main{grid-column:2;grid-row:1;margin:0;display:flex;flex-direction:column;align-items:center;justify-content:center;max-height:calc(100vh - 140px)}
.lightbox.tall .lb-main{justify-content:flex-start;overflow-y:auto;height:calc(100vh - 140px);padding-top:16px}
.lightbox.tall .lb-main img{max-height:none;width:min(100%,460px)}
.lb-main img{max-width:100%;max-height:calc(100vh - 180px);object-fit:contain;border:0;border-radius:6px;background:#fff;margin:0}
.lb-main figcaption{color:#e6e6e6;font-size:13px;margin-top:8px}
.lightbox button{background:none;border:0;color:#fff;cursor:pointer}
.lb-close{position:absolute;top:10px;right:16px;font-size:34px;line-height:1}
.lb-prev,.lb-next{font-size:48px;height:100%}.lb-prev{grid-column:1;grid-row:1}.lb-next{grid-column:3;grid-row:1}
.lightbox.single .lb-prev,.lightbox.single .lb-next{visibility:hidden}
.lb-thumbs{grid-column:1/-1;grid-row:2;display:flex;justify-content:center;gap:10px;padding:10px 16px 16px;overflow-x:auto}
.lb-thumbs button{display:flex;flex-direction:column;align-items:center;gap:4px;opacity:.55;padding:4px;border-radius:8px}
.lb-thumbs button.on{opacity:1;background:rgba(255,255,255,.12)}
.lb-thumbs img{height:64px;width:auto;border-radius:4px;margin:0;border:0}.lb-thumbs span{font-size:12px}.nowrap{white-space:nowrap}.later{color:var(--muted)}
.code{display:inline-block;font:600 14px/1 ui-monospace,SFMono-Regular,Menlo,monospace;background:#eef1f4;color:#57606a;border-radius:6px;padding:5px 8px;margin-right:10px;vertical-align:3px}
h3 .code{font-size:12px;padding:4px 7px}td.code-col{font:600 13px ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap}
.star-table{width:auto}.star-table td.stars{padding-right:24px}
.dag-wrap{overflow:auto;margin:8px 0 16px;border:1px solid var(--line);border-radius:10px;padding:8px;background:#fcfcfd}
.dag{display:block;max-width:100%;height:auto}.dag .stage{font-size:12px;font-weight:600;fill:var(--muted)}
.dag .e{fill:none;stroke:#8c959f;stroke-width:1.3;marker-end:url(#arrow);transition:opacity .15s}.dag .later .e{stroke-dasharray:5 4;opacity:0}.dag .part .e{stroke-dasharray:1.5 3;stroke-linecap:round}
.dag .hit{fill:none;stroke:transparent;stroke-width:14;pointer-events:stroke;cursor:help}.dag .later .hit{pointer-events:none}
.dag .eg:hover .e{opacity:1;stroke:var(--accent);stroke-width:2}
.dag .lbl{opacity:0;font-size:12px;font-weight:600;fill:var(--ink);paint-order:stroke;stroke:#fff;stroke-width:5px;stroke-linejoin:round;pointer-events:none;transition:opacity .15s}
.dag .bar{fill:var(--sc,#8c959f)}.dag .stage{fill:var(--sc,var(--muted))}
.dag .n rect{fill:#fff;stroke:#c9d1d9}.dag .n:hover rect{stroke:var(--accent);fill:#f3faf6}
.dag .name{font-size:13px;font-weight:600;fill:var(--ink)}.dag .meta{font-size:11px;fill:#9a6700}
.pager{display:flex;justify-content:space-between;margin-top:48px;padding-top:16px;border-top:1px solid var(--line);font-size:14px}
@media (max-width:1100px){.card{grid-template-columns:1fr}.card figure{position:static;max-width:340px}}
@media (max-width:760px){.toc{position:static;width:auto;border-right:0;border-bottom:1px solid var(--line)}main{margin-left:0;padding:24px 18px}}
`;

const PRINT_CSS = `
.toc,.pager{display:none}main{margin:0;padding:0;max-width:none}.page{display:block!important;break-before:page}
.card{grid-template-columns:minmax(0,1fr) 260px;gap:24px}.card figure{position:static}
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
  const pages = Array.from(document.querySelectorAll<HTMLElement>('main > .page'));
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.toc a'));
  const show = (id: string): boolean => {
    const target = id ? document.getElementById(id) : null;
    const page = target?.closest<HTMLElement>('.page') ?? (id ? null : pages[0]);
    if (!page) return false;
    for (const p of pages) p.classList.toggle('active', p === page);
    for (const a of links) a.classList.toggle('current', a.getAttribute('href') === `#${page.id}`);
    if (target && target !== page) target.scrollIntoView({ block: 'start' });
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
    if (!anchor) return;
    const id = anchor.getAttribute('href')?.slice(1) ?? '';
    if (!show(id)) return;
    event.preventDefault();
    try {
      window.history.pushState(null, '', `#${id}`);
    } catch {
      // 沙箱框架可能不准改網址，切頁不受影響
    }
  });
  // 說明小圖示：一次只開一個，點其他地方就收起來
  document.addEventListener('click', (event) => {
    const own = (event.target as Element | null)?.closest?.('details.tip');
    for (const d of Array.from(document.querySelectorAll<HTMLDetailsElement>('details.tip[open]'))) if (d !== own) d.open = false;
  });

  // 燈箱：點圖放大，左右切換同一組的圖，Esc 或點背景關閉
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.hidden = true;
  box.innerHTML =
    '<button type="button" class="lb-close" aria-label="關閉">×</button><button type="button" class="lb-prev" aria-label="上一張">‹</button>' +
    '<figure class="lb-main"><img alt=""><figcaption></figcaption></figure><button type="button" class="lb-next" aria-label="下一張">›</button><div class="lb-thumbs"></div>';
  document.body.appendChild(box);
  const mainImg = box.querySelector('.lb-main img') as HTMLImageElement;
  const caption = box.querySelector('.lb-main figcaption') as HTMLElement;
  const thumbs = box.querySelector('.lb-thumbs') as HTMLElement;
  let shots: HTMLImageElement[] = [];
  let current = 0;
  const render = () => {
    const img = shots[current];
    // 長頁（高大於寬的 1.6 倍）用可讀的寬度顯示，改成上下捲動
    box.classList.toggle('tall', img.naturalHeight > img.naturalWidth * 1.6);
    (box.querySelector('.lb-main') as HTMLElement).scrollTop = 0;
    mainImg.src = img.src;
    mainImg.alt = img.alt;
    caption.textContent = img.alt;
    Array.from(thumbs.children).forEach((b, i) => b.classList.toggle('on', i === current));
    box.classList.toggle('single', shots.length < 2);
  };
  const openBox = (figure: Element, index: number) => {
    shots = Array.from(figure.querySelectorAll<HTMLImageElement>('.shot img'));
    current = Math.min(index, shots.length - 1);
    thumbs.textContent = '';
    shots.forEach((img, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      const thumb = document.createElement('img');
      thumb.src = img.src;
      thumb.alt = '';
      const label = document.createElement('span');
      label.textContent = img.closest('.shot')?.querySelector('.dev')?.textContent ?? '';
      button.append(thumb, label);
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        current = i;
        render();
      });
      thumbs.appendChild(button);
    });
    box.hidden = false;
    document.body.classList.add('lb-open');
    render();
  };
  const closeBox = () => {
    box.hidden = true;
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
    if (box.hidden) return;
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
    if (shot && figure) openBox(figure, Number(shot.getAttribute('data-i')) || 0);
  });

  window.addEventListener('popstate', () => void show(fromUrl()));
  window.addEventListener('hashchange', () => void show(fromUrl()));
  if (!show(fromUrl())) show('');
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
  } = {},
): string {
  const print = Boolean(opts.print);
  manifest = opts.manifest ?? [];
  resolveImage = opts.image ?? ((src) => src);
  editableMode = Boolean(opts.editable) && !print;
  const headInsert = opts.head ?? '';
  const tailInsert = opts.tail ?? '';
  try {
    const pages = buildPages(plan, print);
    const groups = [...new Set(pages.map((p) => p.group))];
    const nav = groups
      .map((g) => `<h5>${esc(g)}</h5>${pages
        .filter((p) => p.group === g)
        .map((p) => {
          const w = plan.works.find((x) => x.id === p.code);
          return `<a href="#${p.id}"${p.code ? ` title="代號 ${p.code}"` : ''}><span>${esc(p.nav)}</span>${w ? `<span class="s">${stars(w.stars)}</span>` : ''}</a>`;
        })
        .join('')}`)
      .join('');
    const pageHtml = pages
      .map((p, i) => {
        const prev = pages[i - 1];
        const next = pages[i + 1];
        const pager = `<nav class="pager"><span>${prev ? `<a href="#${prev.id}">← ${esc(prev.nav)}</a>` : ''}</span><span>${next ? `<a href="#${next.id}">${esc(next.nav)} →</a>` : ''}</span></nav>`;
        const workAttr = editableMode && p.workIndex !== undefined ? ` data-work-index="${p.workIndex}"` : '';
        return `<section class="page" id="${p.id}"${workAttr}>${p.body}${pager}</section>`;
      })
      .join('\n');
    return `<!doctype html>
<!-- ${GENERATED_MARK}；要修改請改 plan.json 後重跑 -->
<html lang="zh-Hant" class="no-js"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(plan.ticket)}｜${esc(plan.title)}</title>
<style>${CSS}${apiPopup(plan) ? PO_CSS : ''}
${print ? PRINT_CSS : ''}</style>${headInsert}</head>
<body><aside class="toc"><p class="t-ticket">${esc(plan.ticket)}</p><p class="t-title">${esc(plan.title)}</p>${nav}</aside>
<main>
${pageHtml}
</main>
${print ? '' : `<script>(${planPager.toString()})();</script>`}${!print && apiPopup(plan) ? apiDialog(plan, opts.snapshots ?? {}) : ''}${tailInsert}</body></html>
`;
  } finally {
    editableMode = false;
  }
}
