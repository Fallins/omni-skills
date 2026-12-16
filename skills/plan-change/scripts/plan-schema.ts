/**
 * 完整版計畫的結構（plan.json）與檢查。模型只填這份結構；字數、代號、關聯、路徑、圖片都由這裡把關。
 * 同一份 plan.json 換模型重跑，檢查結果一樣。規則說明見 ../references/plan-format.md。
 */
import type { QuestionReview } from './plan-po-review.ts';
import { existsSync } from 'node:fs';
import { isAbsolute, join, normalize } from 'node:path';
import { isPlanRelativeFile, loadManifest, planJsonPath } from './plan-files.ts';
export { isPlanRelativeFile } from './plan-files.ts';
import { ABS_PATH_RE, LIMITS, displayWidth, idsIn, length } from './lint-plan.ts';
import type { Dependency } from './plan-graph.ts';
import { findCycles, isHard } from './plan-graph.ts';
import type { PoSection, Port } from './plan-po.ts';
import { allFields, checkPo, PORTS } from './plan-po.ts';

/** 閱讀層可取代的原卡區塊：keyPoints 是「重點」，logic 是「關鍵流程與邏輯」裡的共用邏輯 */
export const READING_OMIT = ['keyPoints', 'logic'] as const;
export type ReadingOmit = (typeof READING_OMIT)[number];

/** 狀態標記：定案、建議、待確認。 */
export const MARKS = ['done', 'suggest', 'open'] as const;
export type Mark = (typeof MARKS)[number];

/** 依據鏈的一步：哪份文件、哪一節、節裡的原句（逐字，可用「…」接起同一節的前後片段）。 */
export interface TraceStep {
  /** coverage.sources 或 coverage.linked 裡的檔名 */
  doc: string;
  /** 標題路徑，照 plan-coverage.ts 的 extractHeadings 產生的寫 */
  heading: string;
  quote: string;
}

/**
 * 依據鏈：第一步在 coverage.sources（主要規格），之後每一步都是上一步那一節連過去的文件（coverage.linked）。
 * 例如：主規格「聊天室」這節的原句 → 它連到的子規格「聊天室 › 記憶狀態」裡的「例子 2」。
 */
export type Trace = TraceStep[];

/** 正文一項。text 可用 `code`、**粗體**、[文字](連結)。trace 是這一項的依據鏈（選填，可多條）。 */
export interface Item {
  text: string;
  /** 原待確認題的書籤。僅在 settled.items 使用。 */
  closedQuestion?: string;
  closedQuestionDetails?: {
    title: string;
    ask?: string;
    works?: string[];
    rules?: string[];
    evidence?: Source[];
  };
  mark?: Mark;
  /** 手寫工作重點所摘要的規則。 */
  rules?: string[];
  children?: Item[];
  trace?: Trace[];
}

/** 範圍表的一列：一個區域現在怎樣、這張單改成怎樣。skip 是這張單不做的項目。 */
export interface ScopeRow {
  area: string;
  now: string;
  change: string;
  skip?: boolean;
  /** 依據鏈；沒有原文依據時改寫 inferred（為什麼這樣判斷），兩者至少一個 */
  trace?: Trace[];
  inferred?: string;
}

export type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: Item[] }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'diagram'; text: string };

/** 來源：href 是 http(s) 連結或計畫旁的相對路徑；code 是 repo 內的程式位置（只顯示，不連結）。 */
export interface Source {
  label: string;
  href?: string;
  code?: string;
}

/** 圖的裝置。工作卡附圖時，行動版與 PC 都要有圖，或在 missing 寫明原因。 */
export const DEVICES = ['mobile', 'pc', 'tablet', 'fold'] as const;
export type Device = (typeof DEVICES)[number];
export const REQUIRED_DEVICES: Device[] = ['mobile', 'pc'];
export const DEVICE_LABEL: Record<Device, string> = { mobile: '行動版', pc: 'PC', tablet: '600 平板', fold: '摺疊機內螢幕' };

/**
 * 問題的影響等級：
 * - start：擋開工，受影響的工作不能開始
 * - part：擋局部，可以先做其他部分，受影響的區塊、欄位或路徑要等
 * - finish：擋驗收，可以先開工，正式聯測或驗收要等
 * - later：不擋本版，只影響日後
 */
export const IMPACTS = ['start', 'part', 'finish', 'later'] as const;
export type Impact = (typeof IMPACTS)[number];
export const IMPACT_LABEL: Record<Impact, string> = { start: '擋開工', part: '擋局部', finish: '擋驗收', later: '不擋本版' };

export interface Figure {
  images: { src: string; alt: string; device: Device; width?: number }[];
  /** 沒有圖的裝置與原因 */
  missing?: { device: Device; reason: string }[];
  caption: string;
}

export interface Question {
  review?: QuestionReview;
  id: string;
  /** 短名稱，正文與卡片用它指這一題 */
  title: string;
  /** 決策頁表格裡的問法 */
  ask: string;
  who: string;
  /** 擋住的工作代號；和工作的 blockedBy 必須互相對得上 */
  blocks: string[];
  /** 擋住的範圍不是特定工作時用（例如「所有畫面」） */
  blocksNote?: string;
  /** 影響等級，見 IMPACTS */
  impact: Impact;
  impactNote?: string;
  background?: string;
  resolve: Item[];
  canDoNow?: string;
}

export interface ResourceAbsence { reason: string; source: string; quote: string }
export interface ResourcePending { pending: true; reason: string; question: string }
export interface WorkApiUse { id: string; use: string; fields: string[] }
export interface WorkResourceReview { fieldQuestions?: Record<string,string>; localInputs?: Record<string,string>; translations: string[] | ResourceAbsence; apis: WorkApiUse[] | ResourceAbsence | ResourcePending }

export interface Work {
  resourceReview?: WorkResourceReview;
  /**
   * 選填的閱讀層：計畫旁一份 HTML 原樣放在工作卡頁最上方（shadow root，樣式隔開），
   * plan-change 產生的整張卡收進下方預設收合的「原卡：完整欄位與程式證據」。
   */
  /** 閱讀層；omit 列出原卡裡已由閱讀層取代、HTML 不再顯示的區塊（Markdown 照常輸出） */
  reading?: { file: string; omit?: ReadingOmit[] };
  id: string;
  name: string;
  stars: 1 | 2 | 3 | 4 | 5;
  summary: string;
  owner: string;
  /** 開工條件（短，也放進總表） */
  start: string;
  startNote?: string;
  /** 可以同時做的工作代號（總表顯示成「名稱 (T3)」） */
  parallelWith: string[];
  /** 依據：要含「原文」引文（腳本到 coverage.sources 核對）；parallelWith 不是空的就要填 */
  parallelBasis?: string;
  parallelNote?: string;
  /** 卡住的問題代號 */
  blockedBy: string[];
  /** 要等哪些工作；腳本據此算批次、畫分批流程圖 */
  dependsOn: Dependency[];
  blockedNote?: string;
  figure?: Figure;
  keyPoints: Item[];
  details?: { title: string; blocks: Block[] };
  acceptance: string[];
  risk: string;
  sources: Source[];
  /** 有 PO 篇幅時必填：這張卡做在哪一端 */
  ports?: Port[];
  /** 有 PO 篇幅時必填：這張卡要做的畫面（po.screens 的代號）；工作卡會帶出這些畫面的資料、API、注意事項與測試情境 */
  screens?: string[];
  designs?: DesignBinding[];
}

export interface DesignBinding {
  screen: string;
  state: string;
  node: string;
}

export type RuleDisplay = {text:string} | {link:{label:string; href?:string; doc?:string; heading?:string; status?:string}};
export interface SpecRule {
  id: string;
  doc: string;
  heading: string;
  parent?: string;
  text: string;
  hash: string;
  /** 展示字串與小標路徑。原文、雜湊與母子規則維持獨立。 */
  displayText?: string;
  display?: RuleDisplay[];
  groups?: { key: string; title: string }[];
  /** 該條原文明確附上的本機圖片。 */
  media?: { src: string; label: string }[];
}

export interface Evidence {
  repo: string;
  commit: string;
  file: string;
  symbol: string;
  lines?: [number, number];
  port: Port;
}

const LEDGER_STATUSES = ['add', 'change', 'remove', 'same', 'visual', 'other-port', 'question', 'info'] as const;
export interface LedgerEntry {
  rule: string;
  annotations?: {
    mark: Mark;
    text: string;
    copyIds?: string[];
    ruleRef?: { id: string; title: string; suffix?: string };
    label?: string;
    when?: string;
  }[];
  decision?: string;
  referenceExceptions?: {href: string; reason: string; question?: string}[];
  covers?: 'children';
  status: (typeof LEDGER_STATUSES)[number];
  kind?: 'logic' | 'content';
  now?: { text: string; evidence: Evidence[] };
  change?: string;
  pseudo?: string;
  works?: string[];
  keep?: boolean;
  design?: string[];
  port?: Port;
  question?: string;
  note?: string;
  references?: { doc: string; heading: string; rules: string[]; why: string }[];
}

type DesignImage = { id?: string; file?: string; screen?: string; origin?: string; source?: string };
export interface DesignNode { url: string; fileKey: string; nodeId: string }

/** 圖檔代號、路徑或畫面名稱，必須明確對到一個 Figma 節點。 */
export function resolveDesignNode(value: string, manifest: readonly DesignImage[] = []): DesignNode | undefined {
  const nodeFromUrl = (source?: string): DesignNode | undefined => {
    if (!source || !URL.canParse(source)) return;
    const url = new URL(source);
    if (url.protocol !== 'https:' || !['www.figma.com', 'figma.com'].includes(url.hostname) || url.port || url.username || url.password) return;
    const [, kind, main, segment, branch] = url.pathname.split('/');
    const key = segment === 'branch' ? branch : main;
    const nodeId = url.searchParams.get('node-id');
    if (!['design', 'file', 'proto'].includes(kind) || !/^[a-zA-Z0-9]+$/.test(main ?? '') || !/^[a-zA-Z0-9]+$/.test(key ?? '')) return;
    if (!nodeId || !/^I?\d+[:-]\d+(?:;I?\d+[:-]\d+)*$/.test(nodeId)) return;
    const id = nodeId.replaceAll(':', '-');
    const path = '/' + kind + '/' + main + (segment === 'branch' ? '/branch/' + branch : '');
    const link = new URL(path, 'https://www.figma.com');
    link.searchParams.set('node-id', id);
    const version = url.searchParams.get('version-id');
    if (version && /^\d+$/.test(version)) link.searchParams.set('version-id', version);
    return { url: link.href, fileKey: key, nodeId: id };
  };
  if (typeof value !== 'string' || !value.trim()) return;
  if (/^https?:/i.test(value)) return nodeFromUrl(value);
  const matches = manifest.filter((m) => m?.origin === 'figma' && [m.id, m.file, m.screen].includes(value));
  const nodes = matches.map((m) => nodeFromUrl(m.source));
  if (nodes.length && nodes.every((n) => n && n.fileKey === nodes[0]?.fileKey && n.nodeId === nodes[0]?.nodeId)) return nodes[0];
}

export interface Section {
  title: string;
  figure?: Figure;
  blocks: Block[];
  sources?: Source[];
}

export interface Requirement {
  id: string;
  name: string;
  expected: string;
  works: string[];
  worksNote?: string;
}

/** API 的呼叫方式：HTTP 方法，或 WS（WebSocket 推播的 topic）。 */
export const API_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'WS'] as const;
export type ApiMethod = (typeof API_METHODS)[number];

/** 顯示用的路徑：有 method 時加在前面，例如「GET /x」「WS /topic/x」；沒有就照原路徑。 */
export const apiPath = (a: { method?: ApiMethod; path: string }) => (a.method ? `${a.method} ${a.path}` : a.path);

export interface Api {
  id: string;
  name: string;
  /** 選填；有共用規格（po）時必填，才分得出 HTTP 與 WS */
  method?: ApiMethod;
  /** 不含方法，/ 開頭 */
  path: string;
  /** 後端文件網址（含錨點）；HTML 點 API 時開快照彈窗 */
  spec?: string;
}

export interface CoverageSection {
  /** coverage.sources 裡的檔案 */
  source: string;
  /** 標題路徑，照 plan-coverage.ts 的 extractHeadings 產生的寫 */
  heading: string;
  /** 對到的代號：工作卡、需求、待確認、API、PO 條目，或 scope、premises、ports */
  refs: string[];
  /** 不放進計畫的理由（refs 是空的時候必填） */
  omit?: string;
}

export interface ReviewSnapshot { rule: SpecRule; conclusion?: LedgerEntry; workNames?:Record<string,string> }
export interface RuleUpdate { id:string; kind:'added'|'changed'|'removed'; before?:ReviewSnapshot; after?:ReviewSnapshot; reviewedAt?:string }
export interface RuleUpdates { versions:{doc:string;title:string;before?:number;after?:number}[]; changes:RuleUpdate[] }

export interface Plan {
  /** Render projection loaded from the source review record. */
  ruleUpdates?: RuleUpdates;
  updateSummary?: import('./plan-update-summary.ts').UpdateSummary;
  schemaVersion: 1;
  imageManifest?: string;
  /** Local version packages may reference their archived raster files. Default is embedded. */
  imageMode?: 'local';
  apiSnapshots?: string;
  ticket: string;
  title: string;
  status: string;
  revision?: { label: string; changes: string };
  guide?: Source;
  /** Optional task-oriented home page. Targets are fragments in this plan's HTML. */
  readingGuide?: { title: string; text: string; links: { label: string; target: string }[] }[];
  /**
   * 工作卡分組（例如依領域）：目錄在「工作卡」下依此分小標題。填了就要涵蓋每張卡各一次。
   * page 選填：把計畫旁的一份 HTML 原樣放成分組頁（排在該組第一張卡前），目錄的分組標題變成連結。
   * id 是頁面 id；file 是計畫旁的相對 .html 路徑，內容放在 shadow root，樣式與計畫書互不影響。
   */
  workGroups?: { name: string; works: string[]; page?: { id: string; file: string } }[];
  /** 只顯示分批流程圖，星級說明併入圖例。省略時沿用總表與收合圖。 */
  overviewMode?: 'flow';
  crossTeamDraft?: Source;
  questions: Question[];
  /** rows 是範圍表（現在 → 改成 → 依據）；有 rows 時 doing 可以是空的 */
  scope: { doing: Item[]; notDoing: Item[]; rationale: Item[]; sources: Source[]; rows?: ScopeRow[] };
  settled: { items: Item[]; sources: Source[] };
  criticalPath: Item[];
  works: Work[];
  ledger?: LedgerEntry[];
  shared: Section[];
  deploy?: Section;
  baseline: { items: Item[]; sources: Source[] };
  commands?: Section;
  requirements: Requirement[];
  apis: Api[];
  /**
   * 涵蓋檢查：sources 是計畫旁的原始資料（例如上一版計畫、規格摘錄）。
   * 裡面可逐字核對的片段都要出現在計畫裡，沒放的在 omissions 寫理由。改版或轉換既有計畫時必填。
   */
  coverage?: {
    updates?: string;
    sources: string[];
    omissions: { item: string; reason: string }[];
    /** 分批審閱的完整章節路徑。省略時核對完整規則檔。 */
    referenceAppendix?: true;
    reviewHeadings?: { doc: string; heading: string }[];
    /** 此版完整拆條檔，以計畫所在目錄為準。 */
    rules?: string;
    /**
     * 章節對照（選填；填了就要完整）：原始資料的每個標題對到計畫裡的哪些代號，或寫 omit 說明為什麼不放。
     * heading 是標題路徑，例如「PC › 三方遊戲頁 › 推薦」；腳本從原始資料取標題，HTML 依此產出「規格對照」頁。
     */
    sections?: CoverageSection[];
    /** 引用文件：原始資料連過去、由工具抓下來的檔（計畫旁相對路徑）；依據鏈第二步之後用 */
    linked?: string[];
    /** 文件索引（工具產生的 JSON，見 DocIndex）：各文件的標題、網址、章節錨點、章節裡連到哪些文件 */
    index?: string;
    /** 不沿著連結展開的理由：原始資料某一節連到某份文件（target 是檔名；沒抓下來的寫網址） */
    follows?: { doc: string; heading: string; target: string; reason: string }[];
  };
  /** PO 篇幅（選填）：跨端共用規格，見 plan-po.ts */
  po?: PoSection;
}

/** coverage.index 的內容：檔名 → 文件資訊。由抓規格的工具產生，模型不改。 */
export interface DocIndex {
  docs: Record<
    string,
    {
      title: string;
      url?: string;
      version?: number;
      /** 0 是主要規格，1 是主要規格直接連到的文件，以此類推 */
      depth: number;
      /** 章節錨點：標題路徑 → 原文網址上的錨點 */
      headings: { path: string; anchor?: string }[];
      /** 章節裡的連結：在哪一節、連結文字、連到的檔（有抓下來才有）與原網址 */
      links: { heading: string; text: string; target?: string; url?: string }[];
    }
  >;
}

/** 各欄位字數上限（字元，連結目標不算）。超過就改寫，不是調高上限。 */
export const FIELD_LIMITS = {
  title: 40,
  status: 80,
  revisionLabel: 30,
  revisionChanges: 150,
  questionTitle: 16,
  questionAsk: LIMITS.cell,
  who: 20,
  workName: 20,
  summary: 150,
  owner: LIMITS.bullet,
  short: LIMITS.cell,
  note: LIMITS.bullet,
  item: LIMITS.bullet,
  paragraph: LIMITS.paragraph,
  cell: LIMITS.cell,
  caption: 150,
  risk: 150,
  canDoNow: LIMITS.bullet,
  heading: 40,
  depNote: 16,
  basis: 100,
  area: 20,
  quote: 200,
} as const;

export const COUNTS = { keyPoints: [1, 6], acceptance: [1, 10], children: [0, 8] } as const;

/** 工作卡代號：T 加流水號（T12），或領域分層的「領域-序號」（7-3）。 */
export const ID_PATTERNS = { work: /^(?:T\d{1,2}|\d{1,2}-\d{1,2})$/, question: /^Q\d{1,2}$/, requirement: /^R\d{1,2}$/, api: /^#\d{1,2}$/ } as const;

/** 去掉標點與空白，用來判斷兩段文字是否重複。 */
const squash = (s: string) => s.replace(/[。、，；：,.;:\s]/g, '');

export interface PlanIssue {
  path: string;
  message: string;
  /** 共用規格的警告才有：固定代碼與對象（例如 backend-unmapped、M1.reward），合起來當這條警告的固定 id */
  code?: string;
  subject?: string;
}

const hasText = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0;
export const isRuleImage = (src: unknown): src is string =>
  isPlanRelativeFile(src) && !/[%?#]/.test(src) && !src.split('/').some(part => part.startsWith('.')) && /\.(png|jpe?g|gif|webp)$/i.test(src);

function validateLedgerFields(plan: Plan, manifest: readonly DesignImage[]): PlanIssue[] {
  const errors: PlanIssue[] = [];
  const fail = (path: string, message: string) => { errors.push({ path, message }); };
  const workIds = new Set((plan.works ?? []).map((w) => w.id));
  const questionIds = new Set((plan.questions ?? []).map((q) => q.id));
  const logicIds = new Set(plan.po?.logic?.map((l) => l.id));
  const copyIds = new Set(Array.isArray(plan.po?.copy) ? plan.po.copy.map(c => c?.id) : []);
  const requiredText = (path: string, value: unknown) => {
    if (!hasText(value)) fail(path, '要填非空字串');
    else if (ABS_PATH_RE.test(value)) fail(path, '不能含本機絕對路徑');
  };
  const list = (path: string, value: unknown, required: boolean): string[] => {
    if (value === undefined && !required) return [];
    if (!Array.isArray(value) || (required && !value.length) || !value.every(hasText)) {
      fail(path, required ? '至少要填一項' : '要是字串陣列');
      return [];
    }
    if (new Set(value).size !== value.length) fail(path, '項目重複');
    return value;
  };
  if (!Array.isArray(plan.ledger)) return [{ path: 'ledger', message: '規則帳要是陣列' }];
  for (const [i, entry] of plan.ledger.entries()) {
    const at = 'ledger[' + i + ']';
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) { fail(at, '要是規則結論'); continue; }
    requiredText(at + '.rule', entry.rule);
    if (entry.annotations !== undefined) {
      if (!Array.isArray(entry.annotations)) fail(at + '.annotations', '規則補充要填陣列');
      else entry.annotations.forEach((annotation, index) => {
        const path = at + '.annotations[' + index + ']';
        if (!annotation || !MARKS.includes(annotation.mark)) {
          fail(path, '要標明已確認規則、建議做法或待確認');
          return;
        }
        for (const key of Object.keys(annotation))
          if (!['mark', 'text', 'copyIds', 'label', 'when', 'ruleRef'].includes(key)) fail(path + '.' + key, '未知的規則補充欄位');
        requiredText(path + '.text', annotation.text);
        if (annotation.ruleRef !== undefined) {
          const ref = annotation.ruleRef;
          const at = path + '.ruleRef (' + entry.rule + ')';
          if (!ref || typeof ref.id !== 'string' || !/^[a-z\d_.-]+$/i.test(ref.id) || ref.id === entry.rule)
            fail(at, '請引用可定位的其他條目');
          requiredText(at + '.title', ref?.title);
          if (ref?.suffix !== undefined) requiredText(at + '.suffix', ref.suffix);
          for (const key of Object.keys(ref ?? {}))
            if (!['id', 'title', 'suffix'].includes(key)) fail(at, '未知欄位 ' + key);
        }
        if (typeof annotation.text === 'string' &&
            (/\bK\d+\b/.test(annotation.text) || /^(沿用|參考|同上)[。\s]*$/.test(annotation.text.trim())))
          fail(path + '.text', '請寫使用情境與行為，文案編號填入 copyIds');
        if (annotation.label !== undefined) requiredText(path + '.label', annotation.label);
        if (annotation.when !== undefined) requiredText(path + '.when', annotation.when);
        if (annotation.copyIds !== undefined || annotation.label !== undefined || annotation.when !== undefined) {
          for (const id of list(path + '.copyIds', annotation.copyIds, true))
            if (!copyIds.has(id)) fail(path + '.copyIds', '本版 po.copy 找不到 ' + id);
        }
      });
    }
    if (!LEDGER_STATUSES.includes(entry.status)) fail(at + '.status', '未知的規則結論');
    if (entry.covers !== undefined && entry.covers !== 'children') fail(at + '.covers', '只能填 children');
    if (entry.kind !== undefined && entry.kind !== 'logic' && entry.kind !== 'content') fail(at + '.kind', '只能填 logic 或 content');
    if (entry.keep !== undefined && (typeof entry.keep !== 'boolean' || entry.status !== 'same')) fail(at + '.keep', 'same 才能用布林值標記保留');
    const edit = entry.status === 'add' || entry.status === 'change';
    if (entry.decision !== undefined) {
      const logic = plan.po?.logic?.find(l => l.id === entry.decision);
      if (!edit || !logic || (logic.work && !entry.works?.includes(logic.work)) || !logic.examples?.length)
        fail(at + '.decision', '要引用適用於本卡、有驗收例的共用邏輯');
      if (entry.change !== undefined || entry.pseudo !== undefined || entry.note !== undefined)
        fail(at + '.decision', '已引用實作決定，改動、虛擬碼與驗收請從同一筆邏輯產生');
    }
    if (plan.po && typeof entry.pseudo === 'string' && /\b[A-Za-z_]\w*\s*=\s*[\w.]+\s*[*/+-]\s*[\w.]+/.test(entry.pseudo))
      fail(at + '.pseudo', '計算式請引用共用邏輯 decision，分別登記實作與驗收例');
    if (entry.referenceExceptions !== undefined) {
      if (!Array.isArray(entry.referenceExceptions)) fail(at + '.referenceExceptions','要填逐一對應原文連結的理由');
      else for (const ref of entry.referenceExceptions) {
        if (!hasText(ref?.href) || !hasText(ref.reason) || (ref.question !== undefined && !questionIds.has(ref.question)))
          fail(at + '.referenceExceptions','需具體連結與理由，待確認須引用決策頁問題');
      }
    }
    if ((edit && !entry.decision) || entry.change !== undefined) requiredText(at + '.change', entry.change);
    if (plan.po && edit && typeof entry.change === 'string' &&
        /^依(?:下列|下述|以下)情境(?:呈現|顯示)(?:畫面)?文案[。.!！]*$/.test(entry.change.trim()))
      fail(at + '.change', entry.rule + ' 的「改成」須寫明觸發條件與具體結果，文案引用填入 annotations.copyIds');
    if ((edit && !entry.decision && entry.kind !== 'content') || entry.pseudo !== undefined) requiredText(at + '.pseudo', entry.pseudo);
    if (entry.pseudo !== undefined && !edit) fail(at + '.pseudo', '只有調整與新增的規則可以列虛擬碼');
    if (hasText(entry.pseudo) && /^L\d+$/.test(entry.pseudo) && !logicIds.has(entry.pseudo)) fail(at + '.pseudo', '找不到對應的邏輯 ' + entry.pseudo);
    for (const id of list(at + '.works', entry.works, edit || ['remove', 'visual'].includes(entry.status) || entry.keep === true)) {
      if (!workIds.has(id)) fail(at + '.works', '找不到工作卡 ' + id);
    }
    if (entry.status === 'other-port' || entry.port !== undefined) {
      if (!entry.port || !PORTS.includes(entry.port)) fail(at + '.port', '要填有效的端');
    }
    if (entry.status === 'question' || entry.question !== undefined) {
      if (!entry.question || !questionIds.has(entry.question)) fail(at + '.question', '要填已列入決策頁的問題代號');
    }
    if (entry.status === 'info' || entry.note !== undefined) requiredText(at + '.note', entry.note);
    for (const ref of list(at + '.design', entry.design, entry.status === 'visual')) {
      if (!resolveDesignNode(ref, manifest)) fail(at + '.design', '找不到可核對的 Figma 節點：' + ref);
    }
    if (entry.references !== undefined) {
      if (!Array.isArray(entry.references)) fail(at + '.references', '引用要是文件與標題的陣列');
      else entry.references.forEach((ref, j) => {
        if (!isPlanRelativeFile(ref?.doc) || !hasText(ref.heading)) fail(at + '.references[' + j + ']', '要填計畫旁的文件與標題路徑');
        const path = at + '.references[' + j + ']';
        if (!Array.isArray(ref?.rules) || ref.rules.some(id => !hasText(id)) || new Set(ref.rules).size !== ref.rules.length)
          fail(path + '.rules', '引用規則編號不能為空字串或重複；只引用章節時使用空陣列');
        if (!hasText(ref?.why) || [...ref.why].length > 60) fail(path + '.why', '用 60 字以內說明引用如何影響本條結論');
      });
    }
    if (['change', 'remove', 'same'].includes(entry.status) || entry.now !== undefined) {
      requiredText(at + '.now.text', entry.now?.text);
      const evidence = entry.now?.evidence;
      if (!Array.isArray(evidence) || !evidence.length) fail(at + '.now.evidence', '至少一筆現況的程式證據');
      else evidence.forEach((e, j) => {
        const p = at + '.now.evidence[' + j + ']';
        if (!hasText(e?.repo) || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(e.repo)) fail(p + '.repo', '要填公開時可用的 repo 名稱');
        if (!hasText(e?.commit) || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(e.commit)) fail(p + '.commit', '要填完整 commit SHA');
        if (!isPlanRelativeFile(e?.file)) fail(p + '.file', '要填 repo 內安全的相對路徑');
        requiredText(p + '.symbol', e?.symbol);
        if (!PORTS.includes(e?.port)) fail(p + '.port', '要填證據所在的端');
        if (e?.lines !== undefined && (!Array.isArray(e.lines) || e.lines.length !== 2 ||
            !e.lines.every((n) => Number.isSafeInteger(n) && n >= 1) || e.lines[0] > e.lines[1])) fail(p + '.lines', '要填起訖行號，由 1 開始');
      });
    }
  }
  for (const [i, w] of (plan.works ?? []).entries()) {
    const at = 'works[' + i + '].designs';
    if (w.designs !== undefined && !Array.isArray(w.designs)) { fail(at, '要是畫面、狀態與節點的陣列'); continue; }
    const screens = new Set(Array.isArray(w.screens) ? w.screens : []);
    const covered = new Map<string, Set<string>>();
    for (const [j, binding] of (w.designs ?? []).entries()) {
      const p = at + '[' + j + ']';
      if (!screens.has(binding?.screen)) fail(p + '.screen', '這張卡沒有此畫面');
      if (!hasText(binding?.state)) fail(p + '.state', '要填畫面狀態');
      if (!resolveDesignNode(binding?.node, manifest)) { fail(p + '.node', '要填可核對的 Figma 節點'); continue; }
      const states = covered.get(binding.screen) ?? new Set<string>();
      states.add(binding.state);
      covered.set(binding.screen, states);
    }
    for (const screen of screens) {
      const coveredStates = covered.get(screen);
      // 畫面寫明沒有設計稿時，不要求節點；有綁節點仍照常核對。
      if (!coveredStates?.size && hasText(plan.po?.screens?.find((s) => s.id === screen)?.noDesign)) continue;
      if (!coveredStates?.size) { fail(at, '畫面 ' + screen + ' 沒有設計稿節點'); continue; }
      const states = plan.po?.screens?.find((s) => s.id === screen)?.states ?? [];
      for (const state of states) if (!coveredStates.has(state)) fail(at, '畫面 ' + screen + ' 的 ' + state + ' 缺設計稿節點');
    }
  }
  return errors;
}

/** 依據裡的引文：「」框起來、去掉空白後至少 4 個字的片段。 */
export function quotesIn(text: string): string[] {
  return [...text.matchAll(/「([^」]+)」/g)].map((m) => m[1]).filter((q) => [...q.replace(/\s/g, '')].length >= 4);
}

export function validatePlan(plan: Plan, planDir: string): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const fail = (path: string, message: string) => issues.push({ path, message });

  function checkPunctuation(value: unknown, path: string): void {
    if (typeof value === 'string') {
      const match = value.match(/[。，、；：！？]{2,}/u);
      if (match) fail(path, '相鄰的全形標點「' + match[0] + '」');
    } else if (Array.isArray(value)) {
      value.forEach((child, i) => checkPunctuation(child, path + '[' + i + ']'));
    } else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) checkPunctuation(child, path ? path + '.' + key : key);
    }
  }
  checkPunctuation(plan, '');

  const text = (path: string, value: unknown, limit: number, optional = false) => {
    if (value === undefined && optional) return;
    if (typeof value !== 'string' || !value.trim()) return fail(path, '要是非空字串');
    const n = length(value);
    if (n > limit) fail(path, `${n} 字，上限 ${limit}`);
    for (const id of idsIn(value)) fail(path, `正文不用代號「${id}」；寫名稱，關聯用代號欄位`);
    if (ABS_PATH_RE.test(value)) fail(path, '出現本機絕對路徑');
    for (const m of value.matchAll(/\]\(([^)]*)\)/g)) checkHref(`${path}（連結）`, m[1]);
  };
  /** 依據要引原文；引文對不對由 plan-coverage.ts 到原始資料核對。 */
  const quoted = (path: string, value: unknown) => {
    if (typeof value === 'string' && value.trim() && quotesIn(value).length === 0) fail(path, '依據要引原文：用「」框出原始資料裡的一句話（可用「…」接起同一段的前後片段）');
  };
  /** 原樣嵌入的 HTML（分組頁、閱讀層）：計畫旁的相對 .html 檔，且要存在。 */
  const embedFile = (path: string, file: unknown) => {
    if (!isPlanRelativeFile(file) || !/\.html?$/i.test(file) || file.split('/').some((part) => part.startsWith('.')))
      fail(path, '要是計畫旁的相對 .html 路徑');
    else if (!existsSync(join(planDir, file))) fail(path, `找不到檔案：${file}`);
  };
  const checkHref = (path: string, href: string) => {
    if (/^https?:\/\//.test(href)) return;
    if (ABS_PATH_RE.test(href) || isAbsolute(href) || normalize(href).startsWith('..')) return fail(path, `連結要是 http(s) 或計畫旁的相對路徑：${href}`);
    if (!existsSync(join(planDir, href.split('#')[0]))) fail(path, `相對路徑找不到檔案：${href}`);
  };
  const items = (path: string, list: unknown, min = 0, max = 99, limit: number = FIELD_LIMITS.item, depth = 0) => {
    if (!Array.isArray(list)) return fail(path, '要是陣列');
    if (list.length < min || list.length > max) fail(path, `要有 ${min}–${max} 項，目前 ${list.length}`);
    list.forEach((item: Item, i) => {
      text(`${path}[${i}].text`, item?.text, limit);
      if (item?.mark !== undefined && !MARKS.includes(item.mark)) fail(`${path}[${i}].mark`, `只能是 ${MARKS.join('、')}`);
      if (item?.trace !== undefined) traces(`${path}[${i}].trace`, item.trace);
      if (item?.children !== undefined) {
        if (depth > 0) fail(`${path}[${i}].children`, '子清單只能一層');
        else items(`${path}[${i}].children`, item.children, 1, COUNTS.children[1], limit, depth + 1);
      }
    });
  };
  /** 依據鏈的形狀；原句找不找得到、連結接不接得上由 plan-coverage.ts 核對 */
  const traces = (path: string, list: unknown) => {
    if (!Array.isArray(list) || !list.length) return fail(path, '要是依據鏈的陣列，至少一條');
    list.forEach((chain: unknown, i) => {
      if (!Array.isArray(chain) || !chain.length) return fail(`${path}[${i}]`, '一條依據鏈至少一步');
      chain.forEach((step: TraceStep, j) => {
        const at = `${path}[${i}][${j}]`;
        if (typeof step?.doc !== 'string' || !step.doc) fail(`${at}.doc`, '要填 coverage.sources 或 coverage.linked 裡的檔名');
        if (typeof step?.heading !== 'string' || !step.heading.trim()) fail(`${at}.heading`, '要填標題路徑');
        if (typeof step?.quote !== 'string' || !step.quote.trim()) fail(`${at}.quote`, '要填這一節裡的原句');
        else if (length(step.quote) > FIELD_LIMITS.quote) fail(`${at}.quote`, `${length(step.quote)} 字，上限 ${FIELD_LIMITS.quote}；只引關鍵的那句`);
      });
    });
  };
  const sources = (path: string, list: unknown) => {
    if (!Array.isArray(list)) return fail(path, '要是陣列');
    list.forEach((s: Source, i) => {
      text(`${path}[${i}].label`, s?.label, FIELD_LIMITS.heading);
      if (!s?.href && !s?.code) fail(`${path}[${i}]`, '要有 href 或 code');
      if (s?.href) checkHref(`${path}[${i}].href`, s.href);
      if (s?.code && (ABS_PATH_RE.test(s.code) || isAbsolute(s.code))) fail(`${path}[${i}].code`, '程式位置寫 repo 內路徑');
    });
  };
  const figure = (path: string, f: Figure | undefined, required: Device[] = []) => {
    if (!f) return;
    if (!Array.isArray(f.images) || f.images.length === 0) fail(`${path}.images`, '至少一張圖');
    const covered = new Set<string>([...(f.images ?? []).map((img) => img?.device), ...(f.missing ?? []).map((m) => m?.device)]);
    for (const device of required) if (!covered.has(device)) fail(`${path}`, `缺少 ${device} 的圖；沒有就在 missing 寫原因`);
    (f.missing ?? []).forEach((m, i) => {
      if (!DEVICES.includes(m?.device)) fail(`${path}.missing[${i}].device`, `只能是 ${DEVICES.join('、')}`);
      text(`${path}.missing[${i}].reason`, m?.reason, FIELD_LIMITS.short);
    });
    (f.images ?? []).forEach((img, i) => {
      if (!DEVICES.includes(img?.device)) fail(`${path}.images[${i}].device`, `只能是 ${DEVICES.join('、')}`);
      text(`${path}.images[${i}].alt`, img?.alt, FIELD_LIMITS.caption);
      if (typeof img?.src !== 'string') return fail(`${path}.images[${i}].src`, '要是字串');
      if (/^https?:\/\//.test(img.src)) fail(`${path}.images[${i}].src`, '圖片要放在計畫旁，用相對路徑');
      else checkHref(`${path}.images[${i}].src`, img.src);
    });
    text(`${path}.caption`, f.caption, FIELD_LIMITS.caption);
  };
  const blocks = (path: string, list: unknown) => {
    if (!Array.isArray(list) || list.length === 0) return fail(path, '至少一個區塊');
    list.forEach((b: Block, i) => {
      const p = `${path}[${i}]`;
      switch (b?.kind) {
        case 'heading':
          text(`${p}.text`, b.text, FIELD_LIMITS.heading);
          break;
        case 'paragraph':
          text(`${p}.text`, b.text, FIELD_LIMITS.paragraph);
          break;
        case 'list':
          items(`${p}.items`, b.items, 1);
          break;
        case 'table':
          if (!Array.isArray(b.head) || !Array.isArray(b.rows)) {
            fail(p, '表格要有 head 與 rows');
            break;
          }
          b.head.forEach((h, j) => text(`${p}.head[${j}]`, h, FIELD_LIMITS.cell));
          b.rows.forEach((row, r) => {
            if (row.length !== b.head.length) fail(`${p}.rows[${r}]`, `欄數 ${row.length}，表頭是 ${b.head.length}`);
            row.forEach((cell, j) => text(`${p}.rows[${r}][${j}]`, cell, FIELD_LIMITS.cell));
          });
          break;
        case 'diagram':
          if (typeof b.text !== 'string' || !b.text.trim()) fail(`${p}.text`, '要是非空字串');
          else diagram(`${p}.text`, b.text);
          break;
        default:
          fail(`${p}.kind`, '只能是 heading、paragraph、list、table、diagram');
      }
    });
  };
  const diagram = (path: string, value: string) => {
    value.split('\n').forEach((line, i) => {
      const w = displayWidth(line);
      if (w > LIMITS.codeWidth) fail(`${path} 第 ${i + 1} 行`, `寬 ${w}，上限 ${LIMITS.codeWidth}`);
    });
    if (/\|--/.test(value) && /[├└]/.test(value)) fail(path, '同一張圖混用 |-- 與 ├─ 框線');
    if (ABS_PATH_RE.test(value)) fail(path, '出現本機絕對路徑');
    for (const id of idsIn(value)) fail(path, `圖裡不用代號「${id}」；寫名稱`);
  };
  const uniqueIds = (path: string, ids: string[], pattern: RegExp) => {
    const seen = new Set<string>();
    ids.forEach((id, i) => {
      if (typeof id !== 'string' || !pattern.test(id)) fail(`${path}[${i}].id`, `代號格式要符合 ${pattern}`);
      if (seen.has(id)) fail(`${path}[${i}].id`, `代號重複：${id}`);
      seen.add(id);
    });
    return seen;
  };

  if (plan?.schemaVersion !== 1) fail('schemaVersion', '要是 1');
  text('ticket', plan?.ticket, 30);
  text('title', plan?.title, FIELD_LIMITS.title);
  text('status', plan?.status, FIELD_LIMITS.status);
  if (plan?.revision) {
    text('revision.label', plan.revision.label, FIELD_LIMITS.revisionLabel);
    text('revision.changes', plan.revision.changes, FIELD_LIMITS.revisionChanges);
  }
  if (plan?.guide) sources('guide', [plan.guide]);
  if (plan?.overviewMode !== undefined && plan.overviewMode !== 'flow') fail('overviewMode', '僅支援 flow 或省略');
  if (plan?.readingGuide !== undefined) {
    if (!Array.isArray(plan.readingGuide) || !plan.readingGuide.length) fail('readingGuide', '至少要有一個閱讀項目');
    else plan.readingGuide.forEach((row, i) => {
      const path = `readingGuide[${i}]`;
      text(path + '.title', row?.title, FIELD_LIMITS.heading);
      text(path + '.text', row?.text, FIELD_LIMITS.item);
      if (!Array.isArray(row?.links) || !row.links.length) return fail(path + '.links', '至少要有一個頁內連結');
      row.links.forEach((entry, j) => {
        text(`${path}.links[${j}].label`, entry?.label, FIELD_LIMITS.heading);
        if (typeof entry?.target !== 'string' || !/^[a-zA-Z\d][\w-]*$/.test(entry.target))
          fail(`${path}.links[${j}].target`, '請填頁內目標的 id');
      });
    });
  }
  if (plan?.crossTeamDraft) sources('crossTeamDraft', [plan.crossTeamDraft]);

  const workIds = uniqueIds('works', (plan?.works ?? []).map((w) => w.id), ID_PATTERNS.work);
  const questionIds = uniqueIds('questions', (plan?.questions ?? []).map((q) => q.id), ID_PATTERNS.question);
  uniqueIds('requirements', (plan?.requirements ?? []).map((r) => r.id), ID_PATTERNS.requirement);
  uniqueIds('apis', (plan?.apis ?? []).map((a) => a.id), ID_PATTERNS.api);
  if (!plan?.works?.length) fail('works', '至少一項工作');
  if (plan?.workGroups !== undefined) {
    const seen = new Set<string>(), pageIds = new Set<string>();
    if (!Array.isArray(plan.workGroups) || !plan.workGroups.length) fail('workGroups', '至少要有一組');
    else plan.workGroups.forEach((g, i) => {
      text(`workGroups[${i}].name`, g?.name, FIELD_LIMITS.heading);
      if (g?.page !== undefined) {
        const page = g.page, at = `workGroups[${i}].page`;
        if (typeof page?.id !== 'string' || !/^[a-z][a-z\d]*(?:-[a-z\d]+)*$/.test(page.id)) fail(`${at}.id`, '請用小寫英數與連字號，例如 domain-3');
        else if (workIds.has(page.id) || (plan.questions ?? []).some((q) => q.id === page.id)) fail(`${at}.id`, `${page.id} 和工作卡或問題代號重複`);
        else if (pageIds.has(page.id)) fail(`${at}.id`, `${page.id} 重複`);
        else pageIds.add(page.id);
        embedFile(`${at}.file`, page?.file);
      }
      if (!Array.isArray(g?.works) || !g.works.length) return fail(`workGroups[${i}].works`, '至少要有一張工作卡');
      for (const id of g.works) {
        if (!workIds.has(id)) fail(`workGroups[${i}].works`, `${id} 不是本計畫的工作卡`);
        else if (seen.has(id)) fail(`workGroups[${i}].works`, `${id} 重複分組`);
        seen.add(id);
      }
    });
    const missing = (plan.works ?? []).map((w) => w.id).filter((id) => !seen.has(id));
    if (Array.isArray(plan.workGroups) && missing.length) fail('workGroups', `沒有分組的工作卡：${missing.join('、')}`);
  }

  (plan?.questions ?? []).forEach((q, i) => {
    const p = `questions[${i}]`;
    text(`${p}.title`, q.title, FIELD_LIMITS.questionTitle);
    text(`${p}.ask`, q.ask, FIELD_LIMITS.questionAsk);
    text(`${p}.who`, q.who, FIELD_LIMITS.who);
    text(`${p}.blocksNote`, q.blocksNote, FIELD_LIMITS.short, true);
    text(`${p}.impactNote`, q.impactNote, FIELD_LIMITS.note, true);
    text(`${p}.background`, q.background, FIELD_LIMITS.paragraph, true);
    const canDoNow = q.canDoNow;
    const optionalWork = plan.po?.presentationVersion === 1;
    text(`${p}.canDoNow`, optionalWork && typeof canDoNow === 'string' && !canDoNow.trim() ? undefined : canDoNow,
      FIELD_LIMITS.canDoNow, optionalWork);
    if (!IMPACTS.includes(q.impact)) fail(`${p}.impact`, `只能是 ${IMPACTS.join('、')}（${IMPACTS.map((k) => IMPACT_LABEL[k]).join('、')}）`);
    if (!Array.isArray(q.blocks)) fail(`${p}.blocks`, '要是陣列');
    else if (q.blocks.length === 0 && !q.blocksNote) fail(`${p}.blocks`, '沒有擋住特定工作時，要寫 blocksNote');
    (q.blocks ?? []).forEach((id) => {
      if (!workIds.has(id)) fail(`${p}.blocks`, `沒有這項工作：${id}`);
      else if (!plan.works.find((w) => w.id === id)?.blockedBy?.includes(q.id)) fail(`${p}.blocks`, `${id} 的 blockedBy 沒有列 ${q.id}，兩邊要對得上`);
    });
    items(`${p}.resolve`, q.resolve, 1, 4);
  });

  (plan?.works ?? []).forEach((w, i) => {
    const p = `works[${i}]`;
    if (w.reading !== undefined) {
      embedFile(`${p}.reading.file`, w.reading?.file);
      const omit: unknown = w.reading?.omit;
      if (omit !== undefined && (!Array.isArray(omit) || !omit.length || omit.some((x) => !READING_OMIT.includes(x)) || new Set(omit).size !== omit.length))
        fail(`${p}.reading.omit`, '要是不重複的 ' + READING_OMIT.join('、') + ' 清單');
    }
    text(`${p}.name`, w.name, FIELD_LIMITS.workName);
    if (![1, 2, 3, 4, 5].includes(w.stars)) fail(`${p}.stars`, '要是 1–5');
    text(`${p}.summary`, w.summary, FIELD_LIMITS.summary);
    text(`${p}.owner`, w.owner, FIELD_LIMITS.owner);
    text(`${p}.start`, w.start, FIELD_LIMITS.short);
    text(`${p}.startNote`, w.startNote, FIELD_LIMITS.note, true);
    if (!Array.isArray(w.parallelWith)) fail(`${p}.parallelWith`, '要是陣列；沒有就填 []');
    (w.parallelWith ?? []).forEach((id) => {
      if (!workIds.has(id)) fail(`${p}.parallelWith`, `沒有這項工作：${id}`);
      if (id === w.id) fail(`${p}.parallelWith`, '不能和自己同時做');
    });
    if (!w.parallelWith?.length && !w.parallelNote) fail(`${p}.parallelWith`, '沒有可同時做的工作時，要寫 parallelNote');
    if (w.parallelWith?.length) {
      text(`${p}.parallelBasis`, w.parallelBasis, FIELD_LIMITS.basis);
      quoted(`${p}.parallelBasis`, w.parallelBasis);
    }
    for (const d of Array.isArray(w.dependsOn) ? w.dependsOn : []) {
      if (isHard(d) && w.parallelWith?.includes(d.id)) {
        fail(`${p}.parallelWith`, `${d.id} 是開工前要等整項的工作，不能又列為可同時做；如果只等對方一部分，把那條依賴標 part: true`);
      }
    }
    text(`${p}.parallelNote`, w.parallelNote, FIELD_LIMITS.short, true);
    text(`${p}.blockedNote`, w.blockedNote, FIELD_LIMITS.note, true);
    if (w.startNote && w.start && squash(w.startNote).includes(squash(w.start))) fail(`${p}.startNote`, '補充說明重複了短句；只寫短句沒涵蓋的部分');
    if (!Array.isArray(w.blockedBy)) fail(`${p}.blockedBy`, '要是陣列');
    (w.blockedBy ?? []).forEach((id) => {
      if (!questionIds.has(id)) fail(`${p}.blockedBy`, `沒有這一題：${id}`);
      else if (!plan.questions.find((q) => q.id === id)?.blocks.includes(w.id)) fail(`${p}.blockedBy`, `${id} 的 blocks 沒有列 ${w.id}，兩邊要對得上`);
    });
    figure(`${p}.figure`, w.figure, REQUIRED_DEVICES);
    items(`${p}.keyPoints`, w.keyPoints, plan.ledger === undefined ? COUNTS.keyPoints[0] : 0, COUNTS.keyPoints[1]);
    if (w.details) {
      text(`${p}.details.title`, w.details.title, FIELD_LIMITS.heading);
      blocks(`${p}.details.blocks`, w.details.blocks);
    }
    if (!Array.isArray(w.acceptance) || w.acceptance.length < COUNTS.acceptance[0] || w.acceptance.length > COUNTS.acceptance[1]) {
      fail(`${p}.acceptance`, `要有 ${COUNTS.acceptance[0]}–${COUNTS.acceptance[1]} 條`);
    }
    (w.acceptance ?? []).forEach((a, j) => text(`${p}.acceptance[${j}]`, a, FIELD_LIMITS.item));
    text(`${p}.risk`, w.risk, FIELD_LIMITS.risk);
    sources(`${p}.sources`, w.sources);
  });

  const rows = plan?.scope?.rows;
  if (rows !== undefined) {
    if (!Array.isArray(rows) || !rows.length) fail('scope.rows', '要是陣列，至少一列；不用範圍表就拿掉這個欄位');
    (Array.isArray(rows) ? rows : []).forEach((r, i) => {
      const p = `scope.rows[${i}]`;
      text(`${p}.area`, r?.area, FIELD_LIMITS.area);
      text(`${p}.now`, r?.now, FIELD_LIMITS.item);
      text(`${p}.change`, r?.change, FIELD_LIMITS.item);
      if (r?.skip !== undefined && typeof r.skip !== 'boolean') fail(`${p}.skip`, '要是 true 或 false');
      if (r?.trace !== undefined) traces(`${p}.trace`, r.trace);
      text(`${p}.inferred`, r?.inferred, FIELD_LIMITS.short, true);
      if (!r?.trace?.length && !r?.inferred) fail(p, '要有依據鏈（trace），或在 inferred 寫沒有原文依據時怎麼判斷的');
    });
  }
  items('scope.doing', plan?.scope?.doing, Array.isArray(rows) && rows.length ? 0 : 1);
  items('scope.notDoing', plan?.scope?.notDoing, 0);
  items('scope.rationale', plan?.scope?.rationale, 0);
  sources('scope.sources', plan?.scope?.sources ?? []);
  items('settled.items', plan?.settled?.items, 0);
  const closedIds = new Set<string>();
  const closedRuleIds = new Set((Array.isArray(plan?.ledger) ? plan.ledger : []).map(row => row?.rule));
  for (const [index, item] of (Array.isArray(plan?.settled?.items) ? plan.settled.items : []).entries()) {
    const id = item?.closedQuestion;
    const details = item?.closedQuestionDetails;
    const path = `settled.items[${index}]`;
    if (details !== undefined) {
      if (id === undefined) fail(`${path}.closedQuestion`, '結案資訊需要原問題代號');
      if (!details || typeof details !== 'object' || Array.isArray(details)) {
        fail(`${path}.closedQuestionDetails`, '要是物件');
      } else {
        const at = `${path}.closedQuestionDetails`;
        text(`${at}.title`, details.title, FIELD_LIMITS.heading);
        text(`${at}.ask`, details.ask, FIELD_LIMITS.item, true);
        for (const [key, valid] of [['works', workIds], ['rules', closedRuleIds]] as const) {
          const refs = details[key];
          if (refs === undefined) continue;
          if (!Array.isArray(refs) || new Set(refs).size !== refs.length ||
              refs.some(ref => typeof ref !== 'string' || !valid.has(ref)))
            fail(`${at}.${key}`, '需引用存在且不重複的代號');
        }
        if (details.evidence !== undefined) sources(`${at}.evidence`, details.evidence);
      }
    }
    if (id === undefined) continue;
    if (typeof id !== 'string' || !ID_PATTERNS.question.test(id) || questionIds.has(id) || closedIds.has(id))
      fail(`${path}.closedQuestion`, '需為已結案且唯一的問題代號');
    closedIds.add(id);
  }
  sources('settled.sources', plan?.settled?.sources ?? []);
  items('criticalPath', plan?.criticalPath, 1);
  (plan?.works ?? []).forEach((w, i) => {
    const p = `works[${i}].dependsOn`;
    if (!Array.isArray(w.dependsOn)) return fail(p, '要是陣列；不用等任何工作就填 []');
    const seen = new Set<string>();
    w.dependsOn.forEach((d, j) => {
      if (!workIds.has(d?.id)) fail(`${p}[${j}].id`, `沒有這項工作：${d?.id}`);
      if (d?.id === w.id) fail(`${p}[${j}].id`, '不能等自己');
      if (seen.has(d?.id)) fail(`${p}[${j}].id`, `重複：${d?.id}`);
      seen.add(d?.id);
      text(`${p}[${j}].note`, d?.note, FIELD_LIMITS.depNote);
      text(`${p}[${j}].basis`, d?.basis, FIELD_LIMITS.basis);
      quoted(`${p}[${j}].basis`, d?.basis);
      if (d?.later !== undefined && typeof d.later !== 'boolean') fail(`${p}[${j}].later`, '要是 true 或 false');
      if (d?.part !== undefined && typeof d.part !== 'boolean') fail(`${p}[${j}].part`, '要是 true 或 false');
      if (d?.later && d?.part) fail(`${p}[${j}]`, 'later 和 part 只能選一個：串接時才要用 later，只等對方一部分用 part');
    });
  });
  if (Array.isArray(plan?.works) && plan.works.every((w) => Array.isArray(w.dependsOn))) {
    for (const cycle of findCycles(plan.works)) fail('works.dependsOn', `依賴繞成一圈：${cycle.join(' → ')}`);
  }

  const section = (path: string, s: Section | undefined) => {
    if (!s) return;
    text(`${path}.title`, s.title, FIELD_LIMITS.heading);
    figure(`${path}.figure`, s.figure);
    blocks(`${path}.blocks`, s.blocks);
    if (s.sources) sources(`${path}.sources`, s.sources);
  };
  (plan?.shared ?? []).forEach((s, i) => section(`shared[${i}]`, s));
  section('deploy', plan?.deploy);
  section('commands', plan?.commands);
  items('baseline.items', plan?.baseline?.items, 1);
  sources('baseline.sources', plan?.baseline?.sources ?? []);

  (plan?.requirements ?? []).forEach((r, i) => {
    const p = `requirements[${i}]`;
    text(`${p}.name`, r.name, FIELD_LIMITS.workName);
    text(`${p}.expected`, r.expected, FIELD_LIMITS.cell);
    text(`${p}.worksNote`, r.worksNote, FIELD_LIMITS.short, true);
    (r.works ?? []).forEach((id) => {
      if (!workIds.has(id)) fail(`${p}.works`, `沒有這項工作：${id}`);
    });
    if (!r.works?.length && !r.worksNote) fail(`${p}.works`, '至少列一項工作，或寫 worksNote');
  });
  (plan?.apis ?? []).forEach((a, i) => {
    text(`apis[${i}].name`, a.name, FIELD_LIMITS.workName);
    if (typeof a.path !== 'string' || !a.path.startsWith('/')) fail(`apis[${i}].path`, '要是 / 開頭的路徑；方法另外填 method');
    if (a.method !== undefined && !(API_METHODS as readonly string[]).includes(a.method)) fail(`apis[${i}].method`, `只能是 ${API_METHODS.join('、')}`);
    if (a.spec !== undefined && (typeof a.spec !== 'string' || !/^https?:\/\/\S+$/.test(a.spec))) fail(`apis[${i}].spec`, '要是 http(s) 網址');
  });
  if (plan?.po !== undefined || plan?.ledger !== undefined || plan?.imageManifest !== undefined) {
    let manifest: ReturnType<typeof loadManifest>;
    try { manifest = loadManifest(planDir, plan.imageManifest); }
    catch (error) { fail('imageManifest', (error as Error).message); return issues; }
    if (plan.po !== undefined) {
      const poErrors = checkPo(plan, { manifest }).errors;
      issues.push(...poErrors);
      if (plan.po && !poErrors.length) for (const entity of plan.po.entities) for (const field of allFields(entity)) {
        const evidence = (field.sources ?? []).flatMap(source => source.kind === 'local' ? [source.evidence] : []);
        if (evidence.length) sources(`po.entities.${entity.id}.${field.code}.sources`, evidence);
      }
    }
    if (plan.ledger !== undefined) issues.push(...validateLedgerFields(plan, manifest));
  }
  function checkJsonPath(field: string, file: string, label: string): void {
    try { if (!existsSync(planJsonPath(planDir, file, label))) fail(field, '找不到指定的' + label); }
    catch (error) { fail(field, (error as Error).message); }
  }
  if (plan?.apiSnapshots !== undefined) checkJsonPath('apiSnapshots', plan.apiSnapshots, 'API 快照');
  if (plan?.coverage !== undefined) {
    const c = plan.coverage;
    if (!Array.isArray(c.sources) || c.sources.length === 0) fail('coverage.sources', '至少列一份原始資料');
    (c.sources ?? []).forEach((src, i) => {
      if (typeof src !== 'string' || /^https?:/.test(src)) return fail(`coverage.sources[${i}]`, '要是計畫旁的相對路徑');
      checkHref(`coverage.sources[${i}]`, src);
    });
    if (c.rules !== undefined) {
      if (plan.ledger === undefined) fail('coverage.rules', '指定完整拆條檔需要規則帳 ledger');
      checkJsonPath('coverage.rules', c.rules, '規則檔');
    }
    if (c.reviewHeadings !== undefined) {
      const at = 'coverage.reviewHeadings';
      if (!Array.isArray(plan.ledger)) fail(at, '分批核對需要規則帳 ledger');
      if (!Array.isArray(c.reviewHeadings) || !c.reviewHeadings.length) fail(at, '至少選擇一個原文章節');
      else {
        const seen = new Set<string>();
        const docs = new Set([...(Array.isArray(c.sources) ? c.sources : []), ...(Array.isArray(c.linked) ? c.linked : [])]);
        for (const [i, ref] of c.reviewHeadings.entries()) {
          if (!isPlanRelativeFile(ref?.doc) || !docs.has(ref.doc) || !hasText(ref.heading)) fail(at + '[' + i + ']', '要填來源或引用文件及完整章節路徑');
          else {
            const key = JSON.stringify([ref.doc, ref.heading]);
            if (seen.has(key)) fail(at + '[' + i + ']', '重複指定章節');
            seen.add(key);
          }
        }
      }
    }
    if (!Array.isArray(c.omissions)) fail('coverage.omissions', '要是陣列；沒有省略就填 []');
    (c.omissions ?? []).forEach((o, i) => {
      if (typeof o?.item !== 'string' || !o.item.trim()) fail(`coverage.omissions[${i}].item`, '要填原始資料裡的片段');
      text(`coverage.omissions[${i}].reason`, o?.reason, FIELD_LIMITS.short);
    });
    if (plan.ledger === undefined && c.sections !== undefined) {
      if (!Array.isArray(c.sections)) fail('coverage.sections', '要是陣列；一個標題一筆');
      (Array.isArray(c.sections) ? c.sections : []).forEach((x, i) => {
        const at = `coverage.sections[${i}]`;
        if (typeof x?.source !== 'string' || !x.source) fail(`${at}.source`, '要填 coverage.sources 裡的檔名');
        if (typeof x?.heading !== 'string' || !x.heading.trim()) fail(`${at}.heading`, '要填標題路徑');
        if (!Array.isArray(x?.refs) || x.refs.some((r) => typeof r !== 'string')) fail(`${at}.refs`, '要是代號陣列；不放進計畫時填 [] 並寫 omit');
        if (x?.omit !== undefined) text(`${at}.omit`, x.omit, FIELD_LIMITS.short);
      });
    }
    if (c.linked !== undefined) {
      if (!Array.isArray(c.linked)) fail('coverage.linked', '要是檔名陣列');
      (Array.isArray(c.linked) ? c.linked : []).forEach((src, i) => {
        if (typeof src !== 'string' || /^https?:/.test(src)) return fail(`coverage.linked[${i}]`, '要是計畫旁的相對路徑');
        checkHref(`coverage.linked[${i}]`, src);
      });
    }
    if (c.index !== undefined) {
      if (typeof c.index !== 'string' || /^https?:/.test(c.index)) fail('coverage.index', '要是計畫旁的相對路徑');
      else checkHref('coverage.index', c.index);
    }
    if (c.follows !== undefined) {
      if (!Array.isArray(c.follows)) fail('coverage.follows', '要是陣列');
      (Array.isArray(c.follows) ? c.follows : []).forEach((f, i) => {
        const at = `coverage.follows[${i}]`;
        for (const k of ['doc', 'heading', 'target'] as const) if (typeof f?.[k] !== 'string' || !f[k].trim()) fail(`${at}.${k}`, '要是非空字串');
        text(`${at}.reason`, f?.reason, FIELD_LIMITS.short);
      });
    }
  }
  return issues;
}
