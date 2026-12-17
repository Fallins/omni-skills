import type { BackendGap, CopyReview, FlowBranch, LogicType, ReviewLinks, ScenarioReview, ViewContract } from './plan-po-review.ts';
/**
 * PO 篇幅（plan.json 的選填 `po`）：結構、檢查、後端文件快照。
 *
 * PO 指廣義前端 PO，最多負責 Web 與 App；後端是外部對口。沒有 `po` 時，完整版的檢查與輸出完全不變。
 * 這裡只放通用格式，不放公司、專案或產品名稱。
 *
 * 代號前綴（正文不寫代號，只放在固定欄位，和 T／Q／R／# 相同）：
 *   S 畫面、M 資料模型、D 資料需求、B 規則、F 流程、L 邏輯、X 測試情境、G 階段、K 文案
 */
import { isPlanRelativeFile, planJsonPath } from './plan-files.ts';
import { existsSync, readFileSync } from 'node:fs';
import { ABS_PATH_RE, idsIn } from './lint-plan.ts';
import type { ImageEntry } from './plan-images.ts';

export const PORTS = ['web', 'app'] as const;
export type Port = (typeof PORTS)[number];
export const PORT_LABEL: Record<Port, string> = { web: 'Web', app: 'App' };

/** 每個畫面在每一端要做什麼。不用改程式也要寫，驗收責任才不會漏。 */
export const PORT_WORKS = ['build', 'verify', 'none'] as const;
export type PortWork = (typeof PORT_WORKS)[number];
export const PORT_WORK_LABEL: Record<PortWork, string> = { build: '要開發', verify: '不改程式，要驗收', none: '不適用' };

export const SCREEN_STATES = ['loading', 'empty', 'normal', 'error', 'disabled', 'success', 'live', 'finished'] as const;
export type ScreenState = (typeof SCREEN_STATES)[number];
export const STATE_LABEL: Record<ScreenState, string> = { loading: '載入中', empty: '沒有資料', normal: '一般', error: '錯誤', disabled: '不可點', success: '成功', live: '進行中', finished: '已結束' };

/** 欄位型別：基本型別、enum:M7、ref:M3、list:…。 */
export const BASE_TYPES = ['string', 'int', 'number', 'bool', 'datetime', 'date', 'money', 'id'] as const;
export type FieldType = string;

export const PO_MARKS = ['done', 'suggest', 'open'] as const;
export type PoMark = (typeof PO_MARKS)[number];

export interface PoPremise {
  title: string;
  text: string;
  mark?: PoMark;
}

export interface PoScreen {
  id: string;
  name: string;
  /** images.json 登記過的畫面名稱 */
  imageScreen?: string;
  states: ScreenState[];
  ports: Partial<Record<Port, { work: PortWork; note?: string }>>;
  note?: string;
  /** 沒有 Figma 設計稿時寫原因（例如沿用既有後台頁、以規格截圖為準）；工作卡不必綁此畫面的設計節點。 */
  noDesign?: string;
}

/** 使用範圍明確的來源補充。已對照的後端欄位仍登記在 backend.mappings。 */
export type PoFieldSource =
  | { kind: 'local'; works: string[]; evidence: { label: string; href: string } }
  | { kind: 'candidate'; works: string[]; api: string };

export interface PoField {
  /** 英文識別字 */
  code: string;
  name: string;
  type: FieldType;
  required: boolean;
  /** 選填欄位缺值時怎麼處理 */
  missing?: string;
  screens: string[];
  note?: string;
  sources?: PoFieldSource[];
}

export const CARDINALITIES = ['1:1', '1:n', 'n:1', 'n:n'] as const;

export interface PoEntity {
  id: string;
  name: string;
  code: string;
  kind: 'entity' | 'enum';
  description: string;
  fields?: PoField[];
  values?: { code: string; name: string; note?: string }[];
  /** 依類型帶不同欄位時用 */
  variants?: { when: string; fields: PoField[] }[];
  relations?: { to: string; cardinality: (typeof CARDINALITIES)[number]; label: string }[];
}

export const FETCH_TIMING = ['enter', 'action', 'poll', 'push', 'condition'] as const;
export const FETCH_LABEL: Record<(typeof FETCH_TIMING)[number], string> = { enter: '進頁載入', action: '使用者操作', poll: '定時重取', push: '推播更新', condition: '符合條件才取' };

export interface PoDataNeed {
  id: string;
  name: string;
  meaning: string;
  entities: string[];
  screens: string[];
  timing: (typeof FETCH_TIMING)[number][];
  refresh: string;
  onError: string;
  limits: string;
  /** 實作這份資料（model 模組）的工作卡；卡片會帶出用到的 model 介面與欄位 */
  works?: string[];
  /** 一句白話：這份資料讓畫面做到什麼，不寫程式或模組名稱 */
  plain?: string;
  /** 一個具體情境：在哪個畫面、什麼輸入、畫面變成什麼 */
  example?: string;
  /** 實際用到的欄位，寫成 M7.available；不填時依欄位的 screens 推導 */
  fields?: string[];
  /** 資料出處：後端接口、前端自己的狀態，或平台既有資料 */
  origin?: (typeof DATA_ORIGINS)[number];
  /** 這份資料用到的接口；有填時欄位來源只採這些接口的對照，沒有對照的接口標「欄位待對照」 */
  apis?: string[];
}

export const DATA_ORIGINS = ['api', 'frontend', 'platform'] as const;
export const DATA_ORIGIN_LABEL: Record<(typeof DATA_ORIGINS)[number], string> = { api: '後端接口', frontend: '前端狀態，不呼叫接口', platform: '沿用平台既有資料' };

/** model 資料組成的來源種類 */
export const COMPOSITION_KINDS = ['api', 'passed', 'local', 'platform'] as const;
export const COMPOSITION_LABEL: Record<(typeof COMPOSITION_KINDS)[number], string> = {
  api: '本 model 呼叫的接口',
  passed: '開啟時由上層傳入',
  local: '本機儲存',
  platform: '平台既有資料',
};

export interface PoCompositionSource {
  name: string;
  kind: (typeof COMPOSITION_KINDS)[number];
  /** 資料原本來自哪些接口；kind 為 api 時必填，passed 時寫上層取得它用的接口 */
  apis?: string[];
  /** 用到的接口欄位或本機資料項 */
  fields: string[];
  /** passed、platform：誰提供，例如「頁面用事件市場 model 取得後傳入」 */
  from?: string;
  /** model 也會寫回這個來源，例如送單、存快捷金額 */
  writes?: boolean;
}

/** model 卡的資料組成：資料來源 → model（記住、清空、整理）→ 畫面拿到的資料 */
export interface PoComposition {
  work: string;
  model: string;
  sources: PoCompositionSource[];
  keeps: string[];
  clears: string[];
  derives: string[];
  /** from 是 sources 的序號，從 1 開始 */
  outputs: { name: string; from: number[] }[];
  note?: string;
}

export const RULE_OWNERS = ['fe', 'be', 'both'] as const;
export const OWNER_LABEL: Record<(typeof RULE_OWNERS)[number], string> = { fe: '前端負責', be: '後端負責', both: '前後端一起' };

export interface PoRule {
  use?: ReviewLinks;
  illustrationTs?: string;
  id: string;
  /** 歸哪張工作卡實作；不填代表多張卡共用 */
  work?: string;
  title: string;
  statement: string;
  owner: (typeof RULE_OWNERS)[number];
  /** 依據欄位，寫成 M3.bestOf */
  basis: string[];
  examples: { given: string; expect: string }[];
  decision?: { columns: string[]; rows: string[][] };
}

export const FLOW_ACTORS = ['user', 'fe', 'api', 'push'] as const;
export type FlowActor = (typeof FLOW_ACTORS)[number];
export const ACTOR_LABEL: Record<FlowActor, string> = { user: '使用者', fe: '前端', api: '後端 API', push: '推播' };

export interface PoFlow {
  use?: ReviewLinks;
  branches?: FlowBranch[];
  /** One-based index of the last shared step, explicitly authored. */
  branchAfter?: number;
  id: string;
  work?: string;
  name: string;
  steps: { from: FlowActor; to: FlowActor; text: string; apis?: string[] }[];
  failures: { step: number; what: string; handling: string; mark?: PoMark }[];
}

export interface PoLogic {
  use?: ReviewLinks;
  illustrationTs?: string;
  typeContract?: LogicType;
  id: string;
  work?: string;
  name: string;
  purpose: string;
  inputs: string[];
  output: string;
  steps: string[];
  /** 中立 pseudocode：if、for、return、大括號；不寫型別、宣告關鍵字、框架呼叫、檔案路徑 */
  code: string;
  examples: { input: string; output: string }[];
}

export const NOTE_KINDS = ['special', 'diff', 'reuse', 'risk'] as const;
export const NOTE_KIND_LABEL: Record<(typeof NOTE_KINDS)[number], string> = { special: '特殊處理', diff: '兩端差異', reuse: '沿用', risk: '風險' };

export interface PoPortNote {
  comparison?: string;
  works?: string[];
  evidence?: string;
  port: Port;
  kind: (typeof NOTE_KINDS)[number];
  text: string;
  screens?: string[];
}

export const SCENARIO_KINDS = ['normal', 'empty', 'boundary', 'failure', 'long-text', 'big-number', 'i18n', 'realtime'] as const;
export const SCENARIO_KIND_LABEL: Record<(typeof SCENARIO_KINDS)[number], string> = { normal: '一般', empty: '沒有資料', boundary: '邊界', failure: '失敗', 'long-text': '長文字', 'big-number': '大數字', i18n: '多語系', realtime: '即時更新' };

export interface PoScenario {
  review?: ScenarioReview;
  id: string;
  name: string;
  kind: (typeof SCENARIO_KINDS)[number];
  data: string;
  screens: string[];
  expect: string;
}

export const EVIDENCE = ['ui', 'mock', 'real', 'perf', 'ops'] as const;
export const EVIDENCE_LABEL: Record<(typeof EVIDENCE)[number], string> = { ui: '畫面', mock: '假資料', real: '真資料', perf: '效能', ops: '營運相容' };

export interface PoStage {
  id: string;
  name: string;
  evidence: (typeof EVIDENCE)[number];
  works: string[];
  scenarios: string[];
  notCovered: string;
}

export const COPY_CHANGES = ['reuse', 'change', 'new'] as const;
export type CopyChange = (typeof COPY_CHANGES)[number];
export const COPY_CHANGE_LABEL: Record<CopyChange, string> = { reuse: '沿用', change: '改文案', new: '新增 key' };

/** 文案與翻譯 key。文案寫預設語系的實際模板；插值寫 {value}，只檢查前後名稱一致。 */
export interface PoCopy {
  review?: Partial<Record<Port, CopyReview>>;
  id: string;
  work: string;
  screen: string;
  name: string;
  before?: string;
  after: string | null;
  /** 什麼情況用，可寫 M3.rewardType = 0 這種欄位條件 */
  when?: string;
  change: Partial<Record<Port, CopyChange>>;
  keys: Partial<Record<Port, string>>;
  keyStatus: 'ready' | 'pending';
  note?: string;
}

// Keep every reviewed ID. Only unchanged, delivered keys on all relevant ports are reference material.
export function partitionCopy(items: PoCopy[], ports: Port[], unverified: (id: string) => boolean = () => false) {
  const main: PoCopy[] = [], reused: PoCopy[] = [];
  for (const item of items) {
    const reference = item.after !== null && item.keyStatus === 'ready' && item.before === item.after && ports.length > 0 &&
      ports.every(p => item.change[p] === 'reuse' && !!item.keys[p]?.trim()) && !unverified(item.id);
    (reference ? reused : main).push(item);
  }
  return { main, reused };
}

export interface PoDemo {
  when: string;
  host: string;
  presenters: string;
  order: { title: string; text: string; scenarios?: string[] }[];
  prep: { title: string; text: string }[];
}

export const GAP_KINDS = ['missing', 'extra', 'mismatch'] as const;
export const GAP_KIND_LABEL: Record<(typeof GAP_KINDS)[number], string> = { missing: '後端缺少', extra: '後端多出', mismatch: '語意不同' };

export interface PoBackend {
  gapDetails?: BackendGap[];
  mappings: { field: string; api: string; path: string; note?: string; work?: string }[];
  gaps: { kind: (typeof GAP_KINDS)[number]; text: string; question?: string }[];
}

export interface PoSection {
  presentationVersion?: 1;
  viewContracts?: ViewContract[];
  development?: import('./plan-development.ts').Development;
  ports: Port[];
  premises: PoPremise[];
  screens: PoScreen[];
  entities: PoEntity[];
  dataNeeds: PoDataNeed[];
  /** model 卡的資料組成圖，每張卡最多一份 */
  compositions?: PoComposition[];
  rules: PoRule[];
  flows: PoFlow[];
  logic: PoLogic[];
  portNotes: PoPortNote[];
  copy: PoCopy[];
  scenarios: PoScenario[];
  stages: PoStage[];
  demo?: PoDemo;
  backend?: PoBackend;
}

export const PO_ID_PATTERNS = {
  screens: /^S\d{1,2}$/,
  entities: /^M\d{1,2}$/,
  dataNeeds: /^D\d{1,2}$/,
  rules: /^B\d{1,2}$/,
  flows: /^F\d{1,2}$/,
  logic: /^L\d{1,2}$/,
  scenarios: /^X\d{1,2}$/,
  stages: /^G\d{1,2}$/,
  copy: /^K\d{1,2}$/,
} as const;

const PO_ID_RE = /(^|[^A-Za-z0-9#.])([SMDBFLXGK]\d{1,2})(?![A-Za-z0-9])/g;
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** pseudocode 不能出現某一端的語法或路徑 */
const LANG_TOKENS: [RegExp, string][] = [
  [/\b(const|let|var|final|val|function|func|fun|def|interface|class|import|export)\b/, '宣告或模組關鍵字'],
  [/=>/, '箭頭函式'],
  [/:\s*(string|number|boolean|bool|int|double|void|String|Int|List|Map)\b/, '型別標註'],
  [/\bthis\.|\bsetState\b|\buse[A-Z]\w*\(/, '框架寫法'],
  [/\bsrc\/|\.tsx?\b|\.dart\b/, '檔案路徑'],
];

export const allFields = (e: PoEntity): PoField[] => [...(e.fields ?? []), ...(e.variants ?? []).flatMap((v) => v.fields ?? [])];
/** 只出現在前端狀態或平台既有資料裡的型別，不需要對到後端欄位 */
export function nonApiEntities(po: Pick<PoSection, 'dataNeeds'>): Set<string> {
  const ids = new Set<string>();
  const needs = Array.isArray(po.dataNeeds) ? po.dataNeeds : [];
  for (const id of new Set(needs.flatMap((d) => d?.entities ?? []))) {
    const using = needs.filter((d) => d?.entities?.includes(id));
    if (using.length && using.every((d) => d.origin === 'frontend' || d.origin === 'platform')) ids.add(id);
  }
  return ids;
}

export interface PoIssue {
  path: string;
  message: string;
  /** 只有警告有：固定代碼（見 PO_WARNING_CODES）與對象代號，合起來是這條警告的固定 id，不受陣列順序影響 */
  code?: PoWarningCode;
  subject?: string;
}

/**
 * 警告代碼。ask：多半要變成待確認問題；fix：多半是計畫本身要補；snapshot：重新擷取快照。
 * 對象（subject）是代號或代號加欄位，例如 D1、K2、M1.reward、F1.2（流程第 2 步）、i18n（情境類別）、po（整份）。
 */
export const PO_WARNING_CODES = {
  'data-error-undefined': 'ask',
  'failure-open': 'ask',
  'copy-key-pending': 'ask',
  'copy-text-pending': 'ask',
  'backend-unmapped': 'ask',
  'work-input-unverified': 'ask',
  'screen-no-data': 'fix',
  'data-plain-missing': 'fix',
  'data-origin-mismatch': 'fix',
  'push-not-ws': 'fix',
  'copy-reuse-differs': 'fix',
  'copy-change-same': 'fix',
  'copy-placeholder-mismatch': 'fix',
  'copy-empty': 'fix',
  'scenario-missing': 'fix',
  'note-all-screens': 'fix',
  'stage-screens-unverified': 'fix',
  'api-field-unverified': 'ask',
  'copy-owner-unverified': 'ask',
  'stage-no-real': 'fix',
  'composition-source-unused': 'fix',
  'snapshot-missing': 'snapshot',
  'snapshot-stale': 'snapshot',
} as const;
export type PoWarningCode = keyof typeof PO_WARNING_CODES;
export const warningId = (w: { code?: string; subject?: string }) => (w.code ? `${w.code}:${w.subject ?? 'po'}` : undefined);

export interface PoCheckPlan {
  ticket?: string;
  works?: { id: string; ports?: Port[]; screens?: string[] }[];
  apis?: { id: string; name: string; method?: string; spec?: string }[];
  po?: PoSection;
}

/** 後端文件快照（`<單號小寫>-api-snapshots.json`）：由擷取腳本寫，模型不填；這裡只讀、render 時再淨化。 */
export interface ApiSnapshot {
  /** 擷取當時的 Api.spec；和現在的 spec 不同代表連結換了 */
  spec: string;
  html: string;
  capturedAt: string;
  sourceVersion: string;
}
export type ApiSnapshots = Record<string, ApiSnapshot>;

export const snapshotFileName = (ticket: string) => `${ticket.toLowerCase()}-api-snapshots.json`;

/** 預設檔不存在時回傳空物件；明示版本化路徑時，必須能讀取指定檔。 */
export function loadApiSnapshots(dir: string, ticket: string, snapshotFile?: string): ApiSnapshots {
  const file = planJsonPath(dir, snapshotFile ?? snapshotFileName(ticket), 'API 快照');
  if (!existsSync(file)) {
    if (snapshotFile !== undefined) throw new Error('找不到指定的 API 快照');
    return {};
  }
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Partial<ApiSnapshot>>;
  if (snapshotFile !== undefined && (!raw || typeof raw !== 'object' || Array.isArray(raw))) throw new Error('指定的 API 快照格式不符');
  const out: ApiSnapshots = {};
  for (const [id, s] of Object.entries(raw ?? {})) {
    if (typeof s?.spec === 'string' && typeof s.html === 'string' && typeof s.capturedAt === 'string' && typeof s.sourceVersion === 'string') {
      out[id] = { spec: s.spec, html: s.html, capturedAt: s.capturedAt, sourceVersion: s.sourceVersion };
    }
  }
  return out;
}

const SNAP_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'code', 'pre', 'b', 'strong', 'i', 'em', 'del', 's', 'br', 'a', 'blockquote']);
const escText = (s: string) => s.replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * 快照淨化：只留白名單標籤；a 只留 http(s) 的 href，td／th 只留 colspan、rowspan，其餘屬性全拿掉。
 * script、style、iframe 這類連內容一起拿掉；圖片換成提示文字；殘留的 < > 一律轉成文字，避免沒關好的標籤被瀏覽器解讀。
 */
export function cleanSnapshot(html: string): string {
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|template|svg|math|noscript|textarea|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<img\b[^>]*>/gi, '\u0000IMG\u0000');
  const out = stripped
    .split(/(<\/?[a-zA-Z][a-zA-Z0-9]*\b[^<>]*>)/)
    .map((part, i) => {
      if (i % 2 === 0) return escText(part);
      const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^<>]*)>$/.exec(part)!;
      const [, close, tag, attrs] = m;
      const t = tag.toLowerCase();
      if (!SNAP_TAGS.has(t)) return '';
      if (close) return `</${t}>`;
      if (t === 'a') {
        const href = attrs.match(/\bhref\s*=\s*"(https?:\/\/[^"<>]*)"/i)?.[1];
        return href ? `<a href="${href.replace(/&(?!amp;|#\d+;|[a-z]+;)/gi, '&amp;')}" target="_blank" rel="noopener noreferrer">` : '<a>';
      }
      if (t === 'td' || t === 'th') {
        const span = [...attrs.matchAll(/\b(colspan|rowspan)\s*=\s*"(\d{1,3})"/gi)].map((x) => ` ${x[1].toLowerCase()}="${x[2]}"`).join('');
        return `<${t}${span}>`;
      }
      return `<${t}>`;
    })
    .join('');
  return out
    .replace(/\u0000IMG\u0000/g, '<span class="img">［圖片，請到原文件看］</span>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function stageCoverage(stage: PoStage, scenario: PoScenario, works: NonNullable<PoCheckPlan['works']>) {
  const members = (stage.works ?? []).map(id => works.find(work => work.id === id)?.screens);
  const covered = new Set(members.flat());
  const missing = (scenario.screens ?? []).filter(screen => !covered.has(screen));
  if (scenario.screens?.length && !missing.length) return { state: 'covered', missing } as const;
  const unknown = !scenario.screens?.length || !members.length || members.some(screens => !screens?.length);
  return { state: unknown ? 'unverified' : 'conflict', missing } as const;
}

/**
 * PO 篇幅的檢查。errors 擋產出；warnings 不擋，但多半要列成待確認問題。
 * manifest 用來核對 imageScreen；沒給就不核對。
 */
export function checkPo(plan: PoCheckPlan, opts: { manifest?: Pick<ImageEntry, 'screen'>[] } = {}): { errors: PoIssue[]; warnings: PoIssue[] } {
  const errors: PoIssue[] = [];
  const warnings: PoIssue[] = [];
  const po = plan.po;
  if (!po) return { errors, warnings };
  const err = (path: string, message: string) => errors.push({ path, message });
  const warn = (path: string, message: string, code: PoWarningCode, subject: string) => warnings.push({ path, message, code, subject });

  const arr = <T>(path: string, value: T[] | undefined, required = true): T[] => {
    if (value === undefined && !required) return [];
    if (!Array.isArray(value)) {
      err(path, '要是陣列；沒有就填 []');
      return [];
    }
    return value;
  };
  /** 正文：非空、不寫代號、沒有本機路徑 */
  const text = (path: string, value: unknown, opt: { optional?: boolean; ids?: boolean } = {}) => {
    if (value === undefined && opt.optional) return;
    if (typeof value !== 'string' || !value.trim()) return err(path, '要是非空字串');
    if (ABS_PATH_RE.test(value)) err(path, '出現本機絕對路徑');
    if (opt.ids === false) return;
    for (const id of idsIn(value)) err(path, `正文不用代號「${id}」；寫名稱`);
    for (const m of value.matchAll(PO_ID_RE)) err(path, `正文不用代號「${m[2]}」；寫名稱`);
  };
  const oneOf = <T extends string>(path: string, value: unknown, list: readonly T[]) => {
    if (!list.includes(value as T)) err(path, `只能是 ${list.join('、')}`);
  };
  const ids = (key: keyof typeof PO_ID_PATTERNS, list: { id: string }[]) => {
    const seen = new Set<string>();
    list.forEach((x, i) => {
      if (typeof x?.id !== 'string' || !PO_ID_PATTERNS[key].test(x.id)) err(`po.${key}[${i}].id`, `代號格式要符合 ${PO_ID_PATTERNS[key]}`);
      else if (seen.has(x.id)) err(`po.${key}[${i}].id`, `代號重複：${x.id}`);
      seen.add(x?.id);
    });
    return seen;
  };

  const ports = arr('po.ports', po.ports);
  if (ports.length < 1 || ports.length > 2) err('po.ports', 'PO 負責的端要有 1 到 2 個');
  ports.forEach((p, i) => oneOf(`po.ports[${i}]`, p, PORTS));
  if (new Set(ports).size !== ports.length) err('po.ports', '端重複');

  const premises = arr('po.premises', po.premises);
  const screensList = arr('po.screens', po.screens);
  const entitiesList = arr('po.entities', po.entities);
  const dataNeeds = arr('po.dataNeeds', po.dataNeeds);
  const rules = arr('po.rules', po.rules);
  const flows = arr('po.flows', po.flows);
  const logic = arr('po.logic', po.logic);
  const portNotes = arr('po.portNotes', po.portNotes);
  const copy = arr('po.copy', po.copy);
  const scenarios = arr('po.scenarios', po.scenarios);
  const stages = arr('po.stages', po.stages);

  const screens = ids('screens', screensList);
  const entities = new Map(entitiesList.map((e) => [e?.id, e]));
  ids('entities', entitiesList);
  ids('dataNeeds', dataNeeds);
  ids('rules', rules);
  ids('flows', flows);
  ids('logic', logic);
  const scenarioIds = ids('scenarios', scenarios);
  ids('stages', stages);
  ids('copy', copy);
  const works = new Map((plan.works ?? []).map((w) => [w.id, w]));
  const apis = new Map((plan.apis ?? []).map((a) => [a.id, a]));
  // 共用規格要分得出 HTTP 與 WS：每支 API 都要填 method（值的範圍由 plan-schema 檢查）
  (plan.apis ?? []).forEach((a, i) => !a.method && err(`apis[${i}].method`, `${a.name}要填 method（GET、POST、PUT、PATCH、DELETE 或 WS）`));
  const screenRefs = (path: string, list: unknown) => arr(path, list as string[]).forEach((x) => !screens.has(x) && err(path, `畫面 ${x} 不存在`));
  const fieldRef = (ref: string): boolean => {
    const [id, code] = String(ref).split('.');
    const e = entities.get(id);
    return !!e && allFields(e).some((f) => f?.code === code);
  };
  const typeError = (t: unknown): string | null => {
    const m = typeof t === 'string' ? /^(?:list:)?(?:(enum|ref):(M\d{1,2})|(string|int|number|bool|datetime|date|money|id))$/.exec(t) : null;
    if (!m) return `型別「${String(t)}」不在固定寫法裡（${BASE_TYPES.join('、')}、enum:M?、ref:M?，可加 list: 前綴）`;
    if (m[2]) {
      const target = entities.get(m[2]);
      if (!target) return `型別指向的模型 ${m[2]} 不存在`;
      if (m[1] === 'enum' && target.kind !== 'enum') return `${m[2]} 不是列舉`;
      if (m[1] === 'ref' && target.kind !== 'entity') return `${m[2]} 不是實體`;
    }
    return null;
  };
  const workRef = (path: string, id: unknown, optional = true) => {
    if (id === undefined && optional) return;
    if (!works.has(id as string)) err(path, `工作 ${String(id)} 不存在`);
  };

  // 工作卡：有 po 時每張都要寫做在哪一端
  (plan.works ?? []).forEach((w, i) => {
    if (!Array.isArray(w.ports) || !w.ports.length) return err(`works[${i}].ports`, '有 PO 篇幅時，每張工作卡都要寫做在哪一端（web、app）');
    w.ports.forEach((p) => !ports.includes(p) && err(`works[${i}].ports`, `${p} 不是 PO 負責的端`));
  });
  // 工作卡：有 po 時每張都要寫做哪些畫面；要改程式的畫面都要有卡負責
  const screenIds = new Set(screensList.map((x) => x?.id));
  (plan.works ?? []).forEach((w, i) => {
    if (!Array.isArray(w.screens)) return err(`works[${i}].screens`, '有 PO 篇幅時，每張工作卡都要寫做哪些畫面（po.screens 的代號）；整合或串接類沒有畫面就填 []');
    w.screens.forEach((id) => !screenIds.has(id) && err(`works[${i}].screens`, `畫面 ${id} 不存在`));
  });
  screensList.forEach((sc, i) => {
    const needs = ports.filter((p) => sc?.ports?.[p] && sc.ports[p]!.work !== 'none');
    if (!needs.length) return;
    if (!(plan.works ?? []).some((w) => w.screens?.includes(sc.id))) err(`po.screens[${i}]`, `畫面「${sc?.name}」要改程式，但沒有任何工作卡的 screens 包含它`);
  });

  premises.forEach((p, i) => {
    text(`po.premises[${i}].title`, p?.title);
    text(`po.premises[${i}].text`, p?.text);
    if (p?.mark !== undefined) oneOf(`po.premises[${i}].mark`, p.mark, PO_MARKS);
  });

  const registered = new Set((opts.manifest ?? []).map((m) => m.screen));
  screensList.forEach((sc, i) => {
    const at = `po.screens[${i}]`;
    text(`${at}.name`, sc?.name);
    text(`${at}.note`, sc?.note, { optional: true });
    text(`${at}.noDesign`, sc?.noDesign, { optional: true });
    arr(`${at}.states`, sc?.states).forEach((s) => oneOf(`${at}.states`, s, SCREEN_STATES));
    if (opts.manifest && sc?.imageScreen !== undefined && !registered.has(sc.imageScreen)) err(`${at}.imageScreen`, `images.json 沒有登記畫面「${sc.imageScreen}」；先用 plan.ts image add 登記`);
    for (const p of ports) {
      const pw = sc?.ports?.[p];
      if (!pw) err(`${at}.ports.${p}`, `${sc?.name ?? ''}沒寫 ${PORT_LABEL[p]} 要做什麼；不用改程式也要寫 verify`);
      else {
        oneOf(`${at}.ports.${p}.work`, pw.work, PORT_WORKS);
        if (pw.work === 'none' && !pw.note) err(`${at}.ports.${p}`, '不適用要寫原因');
        text(`${at}.ports.${p}.note`, pw.note, { optional: true });
      }
    }
  });

  entitiesList.forEach((e, i) => {
    const at = `po.entities[${i}]`;
    text(`${at}.name`, e?.name);
    text(`${at}.description`, e?.description);
    if (typeof e?.code !== 'string' || !IDENT_RE.test(e.code)) err(`${at}.code`, '要是英文識別字');
    oneOf(`${at}.kind`, e?.kind, ['entity', 'enum'] as const);
    if (e?.kind === 'enum') {
      if (!e.values?.length) err(at, '列舉要有值');
      (e.values ?? []).forEach((v, j) => {
        if (typeof v?.code !== 'string' || !v.code.trim()) err(`${at}.values[${j}].code`, '要是非空字串');
        text(`${at}.values[${j}].name`, v?.name);
        text(`${at}.values[${j}].note`, v?.note, { optional: true });
      });
    }
    if (e?.kind === 'entity' && !allFields(e).length) err(at, '實體要有欄位');
    (e?.variants ?? []).forEach((v, j) => text(`${at}.variants[${j}].when`, v?.when));
    const codes = new Set<string>();
    allFields(e ?? ({} as PoEntity)).forEach((f) => {
      const p = `${at}.${f?.code ?? '?'}`;
      if (typeof f?.code !== 'string' || !IDENT_RE.test(f.code)) err(p, '欄位 code 要是英文識別字');
      else if (codes.has(f.code)) err(p, `欄位重複：${f.code}`);
      codes.add(f?.code);
      text(`${p}.name`, f?.name);
      const t = typeError(f?.type);
      if (t) err(`${p}.type`, t);
      if (typeof f?.required !== 'boolean') err(`${p}.required`, '要是 true 或 false');
      if (f?.required === false && !f.missing) err(p, '選填欄位要寫缺值時怎麼處理（missing）');
      text(`${p}.missing`, f?.missing, { optional: true });
      text(`${p}.note`, f?.note, { optional: true });
      if (!Array.isArray(f?.screens) || !f.screens.length) err(p, '沒有畫面用到的欄位不放進模型');
      screenRefs(`${p}.screens`, f?.screens ?? []);
      arr(`${p}.sources`, f?.sources, false).forEach((source, index) => {
        const at = `${p}.sources[${index}]`;
        oneOf(at + '.kind', source?.kind, ['local', 'candidate'] as const);
        const scopes = arr(at + '.works', source?.works);
        if (!scopes.length || new Set(scopes).size !== scopes.length) err(at + '.works', '須列至少一張工作卡，且不得重複');
        scopes.forEach(id => workRef(at + '.works', id, false));
        if (source?.kind === 'candidate') {
          if (!apis.has(source.api)) err(at + '.api', `API ${source.api} 不存在`);
        } else if (source?.kind === 'local') {
          text(at + '.evidence.label', source.evidence?.label);
          const href = source.evidence?.href;
          const validWebLink = typeof href === 'string' && /^https?:\/\/[^\s/][^\s]*$/i.test(href);
          if (!validWebLink && !isPlanRelativeFile(href)) err(at + '.evidence.href', '要填可開啟的程式證據連結');
        }
      });
    });
    (e?.relations ?? []).forEach((r, j) => {
      if (!entities.has(r?.to)) err(`${at}.relations[${j}]`, `關聯對象 ${r?.to} 不存在`);
      oneOf(`${at}.relations[${j}].cardinality`, r?.cardinality, CARDINALITIES);
      text(`${at}.relations[${j}].label`, r?.label);
    });
  });

  dataNeeds.forEach((d, i) => {
    const at = `po.dataNeeds[${i}]`;
    for (const k of ['name', 'meaning', 'refresh', 'onError', 'limits'] as const) text(`${at}.${k}`, d?.[k]);
    arr(`${at}.entities`, d?.entities).forEach((x) => !entities.has(x) && err(`${at}.entities`, `模型 ${x} 不存在`));
    screenRefs(`${at}.screens`, d?.screens);
    const timing = arr(`${at}.timing`, d?.timing);
    if (!timing.length) err(`${at}.timing`, '至少一種取得時機');
    timing.forEach((t) => oneOf(`${at}.timing`, t, FETCH_TIMING));
    if (d?.works !== undefined) arr(`${at}.works`, d.works).forEach((x) => !works.has(x) && err(`${at}.works`, `工作卡 ${x} 不存在`));
    if (d?.plain !== undefined) {
      text(`${at}.plain`, d.plain);
      if (/\.model\b|\/api\//.test(d.plain)) err(`${at}.plain`, '白話說明不要寫模組名稱或接口路徑');
    }
    if (d?.example !== undefined) text(`${at}.example`, d.example);
    if (d?.origin !== undefined) oneOf(`${at}.origin`, d.origin, DATA_ORIGINS);
    if (d?.fields !== undefined) arr(`${at}.fields`, d.fields).forEach((ref) => {
      const [id, code] = String(ref).split('.');
      const e = entities.get(id);
      if (!e || !code || !allFields(e).some((f) => f.code === code)) err(`${at}.fields`, `欄位 ${ref} 不存在`);
      else if (!d.entities?.includes(id)) err(`${at}.fields`, `欄位 ${ref} 的模型不在 entities`);
    });
    if (d?.apis !== undefined) arr(`${at}.apis`, d.apis).forEach((x) => !(plan.apis ?? []).some((a) => a.id === x) && err(`${at}.apis`, `接口 ${x} 不存在`));
    if (d?.origin === 'frontend' && (po.backend?.mappings ?? []).some((m) => (d.fields ?? []).includes(m.field)))
      warn(`${at}.origin`, `「${d.name}」標成前端狀態，但欄位有接口對照`, 'data-origin-mismatch', d.id);
    if ((po as { presentationVersion?: number }).presentationVersion && (d?.screens?.length ?? 0) > 1 && !d?.plain) warn(`${at}.plain`, `「${d.name}」用在多個畫面，請補一句白話說明`, 'data-plain-missing', d.id);
    if (/(沒有|還沒|尚未|未)定義/.test(d?.onError ?? '')) warn(`${at}.onError`, `「${d.name}」取不到時畫面怎麼辦還沒定；列成待確認問題`, 'data-error-undefined', d.id);
  });
  const compWorks = new Set<string>();
  arr('po.compositions', po.compositions, false).forEach((c, i) => {
    const at = `po.compositions[${i}]`;
    if (!works.has(c?.work)) err(`${at}.work`, `工作卡 ${c?.work} 不存在`);
    else if (compWorks.has(c.work)) err(`${at}.work`, `${c.work} 已有資料組成`);
    compWorks.add(c?.work);
    text(`${at}.model`, c?.model);
    text(`${at}.note`, c?.note, { optional: true });
    const sources = arr(`${at}.sources`, c?.sources);
    if (!sources.length) err(`${at}.sources`, '至少一個資料來源');
    sources.forEach((src, j) => {
      const sp = `${at}.sources[${j}]`;
      text(`${sp}.name`, src?.name);
      oneOf(`${sp}.kind`, src?.kind, COMPOSITION_KINDS);
      const list = arr(`${sp}.apis`, src?.apis, false);
      list.forEach((x) => !apis.has(x) && err(`${sp}.apis`, `接口 ${x} 不存在`));
      if (src?.kind === 'api' && !list.length) err(`${sp}.apis`, '本 model 呼叫的接口要寫接口編號');
      if ((src?.kind === 'passed' || src?.kind === 'platform') && !src.from) err(`${sp}.from`, '要寫誰提供這份資料');
      text(`${sp}.from`, src?.from, { optional: true });
      const fields = arr(`${sp}.fields`, src?.fields);
      if (!fields.length) err(`${sp}.fields`, '至少一個欄位');
      fields.forEach((x, k) => text(`${sp}.fields[${k}]`, x, { ids: false }));
      if (!(c?.outputs ?? []).some((o) => o?.from?.includes(j + 1))) warn(sp, `「${src?.name}」沒有用在任何畫面資料`, 'composition-source-unused', `${c?.work}.${j + 1}`);
    });
    for (const k of ['keeps', 'derives'] as const) {
      const list = arr(`${at}.${k}`, c?.[k]);
      if (!list.length) err(`${at}.${k}`, '至少一項');
      list.forEach((x, n) => text(`${at}.${k}[${n}]`, x));
    }
    arr(`${at}.clears`, c?.clears).forEach((x, n) => text(`${at}.clears[${n}]`, x));
    const outputs = arr(`${at}.outputs`, c?.outputs);
    if (!outputs.length) err(`${at}.outputs`, '至少一項畫面資料');
    outputs.forEach((o, j) => {
      text(`${at}.outputs[${j}].name`, o?.name);
      const from = arr(`${at}.outputs[${j}].from`, o?.from);
      if (!from.length) err(`${at}.outputs[${j}].from`, '至少一個來源');
      from.forEach((n) => (!Number.isInteger(n) || n < 1 || n > sources.length) && err(`${at}.outputs[${j}].from`, `來源序號 ${n} 不存在`));
    });
  });
  for (const sc of screensList) if (!dataNeeds.some((d) => d?.screens?.includes(sc?.id))) warn('po.dataNeeds', `畫面「${sc?.name}」沒有任何資料需求`, 'screen-no-data', String(sc?.id));

  rules.forEach((r, i) => {
    const at = `po.rules[${i}]`;
    workRef(`${at}.work`, r?.work);
    text(`${at}.title`, r?.title);
    text(`${at}.statement`, r?.statement);
    oneOf(`${at}.owner`, r?.owner, RULE_OWNERS);
    arr(`${at}.basis`, r?.basis).forEach((b) => !fieldRef(b) && err(`${at}.basis`, `欄位 ${b} 不存在`));
    const ex = arr(`${at}.examples`, r?.examples);
    if (!ex.length) err(at, '規則要有可驗收的例子');
    ex.forEach((x, j) => {
      text(`${at}.examples[${j}].given`, x?.given);
      text(`${at}.examples[${j}].expect`, x?.expect);
    });
    if (r?.decision) {
      const cols = arr(`${at}.decision.columns`, r.decision.columns);
      cols.forEach((c, j) => text(`${at}.decision.columns[${j}]`, c));
      arr(`${at}.decision.rows`, r.decision.rows).forEach((row, j) => {
        if (!Array.isArray(row) || row.length !== cols.length) err(`${at}.decision.rows[${j}]`, `判斷表這一列有 ${Array.isArray(row) ? row.length : 0} 格，欄位有 ${cols.length} 個`);
        (Array.isArray(row) ? row : []).forEach((c, k) => text(`${at}.decision.rows[${j}][${k}]`, c));
      });
    }
  });

  flows.forEach((f, i) => {
    const at = `po.flows[${i}]`;
    workRef(`${at}.work`, f?.work);
    text(`${at}.name`, f?.name);
    const steps = arr(`${at}.steps`, f?.steps);
    if (!steps.length) err(`${at}.steps`, '流程至少一步');
    if (f.branchAfter !== undefined && (!Number.isInteger(f.branchAfter) || f.branchAfter < 1 ||
        f.branchAfter > steps.length || (f.branches?.length ?? 0) < 2))
      err(`${at}.branchAfter`, '分支點須對應有效的共同步驟，且至少有兩個分支');
    steps.forEach((st, j) => {
      oneOf(`${at}.steps[${j}].from`, st?.from, FLOW_ACTORS);
      oneOf(`${at}.steps[${j}].to`, st?.to, FLOW_ACTORS);
      text(`${at}.steps[${j}].text`, st?.text);
      arr(`${at}.steps[${j}].apis`, st?.apis, false).forEach((a) => {
        const api = apis.get(a);
        if (!api) return err(`${at}.steps[${j}].apis`, `API ${a} 不存在`);
        if (st?.from === 'push' && api.method && api.method !== 'WS') warn(`${at}.steps[${j}].apis`, `推播的步驟用了 ${api.name}，但它的 method 是 ${api.method}，不是 WS`, 'push-not-ws', `${f.id}.${j + 1}`);
      });
    });
    const failures = arr(`${at}.failures`, f?.failures);
    if (!failures.length && !f.branches?.length) err(at, '流程要寫失敗或刷新時怎麼處理，不能只有順利的路徑');
    failures.forEach((x, j) => {
      if (!Number.isInteger(x?.step) || x.step < 1 || x.step > steps.length) err(`${at}.failures[${j}].step`, `步驟 ${x?.step} 不存在`);
      text(`${at}.failures[${j}].what`, x?.what);
      text(`${at}.failures[${j}].handling`, x?.handling);
      if (x?.mark !== undefined) oneOf(`${at}.failures[${j}].mark`, x.mark, PO_MARKS);
      if (x?.mark === 'open') warn(`${at}.failures[${j}]`, `「${f.name}」第 ${x.step} 步「${x.what}」還沒定；列成待確認問題`, 'failure-open', `${f.id}.${x.step}`);
    });
  });

  logic.forEach((l, i) => {
    const at = `po.logic[${i}]`;
    workRef(`${at}.work`, l?.work);
    for (const k of ['name', 'purpose', 'output'] as const) text(`${at}.${k}`, l?.[k]);
    arr(`${at}.inputs`, l?.inputs).forEach((b) => !fieldRef(b) && err(`${at}.inputs`, `欄位 ${b} 不存在`));
    const steps = arr(`${at}.steps`, l?.steps);
    if (!steps.length) err(`${at}.steps`, '邏輯要先用中文步驟講清楚');
    steps.forEach((s, j) => text(`${at}.steps[${j}]`, s));
    arr(`${at}.examples`, l?.examples).forEach((x, j) => {
      text(`${at}.examples[${j}].input`, x?.input);
      text(`${at}.examples[${j}].output`, x?.output);
    });
    if (typeof l?.code !== 'string' || !l.code.trim()) err(`${at}.code`, '要是非空字串');
    else {
      if (ABS_PATH_RE.test(l.code)) err(`${at}.code`, '出現本機絕對路徑');
      for (const [re, what] of LANG_TOKENS) if (re.test(l.code)) err(`${at}.code`, `pseudocode 出現${what}；改成兩端都讀得懂的寫法`);
      if (/[一-鿿]/.test(l.code.replace(/\/\/.*$/gm, ''))) err(`${at}.code`, 'pseudocode 識別字用英文；中文說明寫在 // 註解');
    }
  });

  if (po.presentationVersion !== 1) for (const p of ports) if (!portNotes.some((n) => n?.port === p)) err('po.portNotes', `${PORT_LABEL[p]} 沒有任何注意事項；沒有特殊處理也要寫一條說明`);
  portNotes.forEach((n, i) => {
    const at = `po.portNotes[${i}]`;
    if (screensList.length > 1 && n?.screens?.length && screensList.every((sc) => n.screens!.includes(sc?.id))) warn(`${at}.screens`, '這條注意事項列了全部畫面；整頁通用的事項 screens 留空，才不會在每個畫面重複出現', 'note-all-screens', `${n.port}.${i + 1}`);
    if (!ports.includes(n?.port)) err(`${at}.port`, `${n?.port} 不是 PO 負責的端`);
    oneOf(`${at}.kind`, n?.kind, NOTE_KINDS);
    text(`${at}.text`, n?.text);
    if (n?.screens !== undefined) screenRefs(`${at}.screens`, n.screens);
  });

  const placeholders = (t: string) => [...t.matchAll(/\{+(\w+)\}+/g)].map((m) => m[1]).sort().join(',');
  copy.forEach((c, i) => {
    const at = `po.copy[${i}]`;
    workRef(`${at}.work`, c?.work, false);
    if (!screens.has(c?.screen)) err(`${at}.screen`, `畫面 ${c?.screen} 不存在`);
    text(`${at}.name`, c?.name);
    if (c?.after !== null) text(`${at}.after`, c?.after, { ids: false });
    text(`${at}.before`, c?.before, { optional: true, ids: false });
    text(`${at}.when`, c?.when, { optional: true, ids: false });
    text(`${at}.note`, c?.note, { optional: true });
    oneOf(`${at}.keyStatus`, c?.keyStatus, ['ready', 'pending'] as const);
    if (!c?.keys || typeof c.keys !== 'object' || Array.isArray(c.keys))
      err(at + '.keys', '要填各端 key，尚未取得時填空物件');
    // 文案只需寫所屬工作卡負責的端；單端卡（例如只有 Web 的代理後台）不必填另一端。
    const owner = (plan.works ?? []).find((w) => w.id === c?.work);
    const copyPorts = Array.isArray(owner?.ports) && owner.ports.length ? ports.filter((p) => owner.ports!.includes(p)) : ports;
    for (const p of copyPorts) {
      const ch = c?.change?.[p];
      if (!ch) err(`${at}.change.${p}`, `${c?.name ?? ''}沒寫 ${PORT_LABEL[p]} 要沿用、改文案還是新增 key`);
      else oneOf(`${at}.change.${p}`, ch, COPY_CHANGES);
      if (ch && ch !== 'new' && c?.after !== null && c?.before === undefined) err(at, `${c.name}在 ${PORT_LABEL[p]} 不是新增 key，要寫現況文案（before）`);
      const key = c?.keys?.[p];
      if (key !== undefined && !(c.keyStatus === 'pending' && key === ''))
        text(at + '.keys.' + p, key, { ids: false });
      if (c?.keyStatus === 'ready' && !c.keys?.[p]) err(`${at}.keys.${p}`, `${c.name}標了 key 已交付，但沒有 ${PORT_LABEL[p]} key`);
    }
    if (!c) return;
    if (c.keyStatus === 'pending') warn(at, `${c.name}的翻譯 key 還沒交付；列成待確認問題`, 'copy-key-pending', c.id);
    if (c.after === null) warn(at, c.name + '的畫面文案待確認', 'copy-text-pending', c.id);
    if (typeof c.after !== 'string') return;
    const changes = ports.map((p) => c.change?.[p]).filter(Boolean);
    if (c.before !== undefined && changes.every((x) => x === 'reuse') && c.before !== c.after) warn(at, `${c.name}標沿用，但現況和調整後文案不同`, 'copy-reuse-differs', c.id);
    if (c.before !== undefined && changes.includes('change') && c.before === c.after) warn(at, `${c.name}標改文案，但現況和調整後文案一樣`, 'copy-change-same', c.id);
    if (c.before !== undefined && changes.every((x) => x === 'reuse') && placeholders(c.before) !== placeholders(c.after)) warn(at, `${c.name}的插值名稱前後不同`, 'copy-placeholder-mismatch', c.id);
  });
  if (!copy.length) warn('po.copy', '沒有文案與翻譯 key；畫面有文字變動時要列出來，多語系才驗得到', 'copy-empty', 'po');

  scenarios.forEach((x, i) => {
    const at = `po.scenarios[${i}]`;
    text(`${at}.name`, x?.name);
    text(`${at}.data`, x?.data);
    text(`${at}.expect`, x?.expect);
    oneOf(`${at}.kind`, x?.kind, SCENARIO_KINDS);
    screenRefs(`${at}.screens`, x?.screens);
  });
  for (const k of ['normal', 'empty', 'boundary', 'failure'] as const) if (!scenarios.some((x) => x?.kind === k)) warn('po.scenarios', `沒有「${SCENARIO_KIND_LABEL[k]}」類的測試情境`, 'scenario-missing', k);
  if (!scenarios.some((x) => x?.kind === 'i18n')) warn('po.scenarios', '沒有多語系情境；多語系常漏驗', 'scenario-missing', 'i18n');

  stages.forEach((g, i) => {
    const at = `po.stages[${i}]`;
    text(`${at}.name`, g?.name);
    text(`${at}.notCovered`, g?.notCovered);
    oneOf(`${at}.evidence`, g?.evidence, EVIDENCE);
    arr(`${at}.works`, g?.works).forEach((w) => workRef(`${at}.works`, w, false));
    for (const id of arr(`${at}.scenarios`, g?.scenarios)) {
      const scenario = scenarios.find(s => s?.id === id);
      if (!scenario) { err(`${at}.scenarios`, `情境 ${id} 不存在`); continue; }
      if (!Array.isArray(g.works) || !Array.isArray(scenario.screens)) continue;
      const {state, missing} = stageCoverage(g, scenario, plan.works ?? []);
      const context = `${g.id} 情境 ${id}，工作卡 ${g.works.join('、') || '未指定'}`;
      if (state === 'conflict') err(`${at}.scenarios`, context + ' 未涵蓋畫面 ' + missing.join('、'));
      if (state === 'unverified') warn(at, context + ' 畫面歸屬未驗證 ' + missing.join('、'), 'stage-screens-unverified', g.id + ':' + id);
    }
  });
  if (!stages.some((g) => g?.evidence === 'real')) warn('po.stages', '沒有真資料的階段；假資料通過不等於串接通過', 'stage-no-real', 'po');

  if (po.demo) {
    const d = po.demo;
    for (const k of ['when', 'host', 'presenters'] as const) text(`po.demo.${k}`, d[k]);
    const order = arr('po.demo.order', d.order);
    if (!order.length) err('po.demo.order', '至少一段展示');
    order.forEach((o, i) => {
      text(`po.demo.order[${i}].title`, o?.title);
      text(`po.demo.order[${i}].text`, o?.text);
      arr(`po.demo.order[${i}].scenarios`, o?.scenarios, false).forEach((x) => !scenarioIds.has(x) && err(`po.demo.order[${i}].scenarios`, `情境 ${x} 不存在`));
    });
    arr('po.demo.prep', d.prep).forEach((x, i) => {
      text(`po.demo.prep[${i}].title`, x?.title);
      text(`po.demo.prep[${i}].text`, x?.text);
    });
  }

  if (po.backend) {
    arr('po.backend.mappings', po.backend.mappings).forEach((m, i) => {
      const at = `po.backend.mappings[${i}]`;
      workRef(at + '.work', m?.work);
      if (!fieldRef(m?.field)) err(at, `欄位 ${m?.field} 不存在`);
      if (!apis.has(m?.api)) err(at, `API ${m?.api} 不存在`);
      if (typeof m?.path !== 'string' || !m.path.trim()) err(`${at}.path`, '要寫後端欄位路徑');
      text(`${at}.note`, m?.note, { optional: true });
    });
    arr('po.backend.gaps', po.backend.gaps).forEach((g, i) => {
      oneOf(`po.backend.gaps[${i}].kind`, g?.kind, GAP_KINDS);
      text(`po.backend.gaps[${i}].text`, g?.text);
      text(`po.backend.gaps[${i}].question`, g?.question, { optional: true });
    });
    const offline = nonApiEntities(po);
    for (const e of entitiesList.filter((x) => x?.kind === 'entity' && !offline.has(x.id)))
      for (const f of allFields(e)) {
        const hasLocalSource = Array.isArray(f.sources) && f.sources.some(source => source?.kind === 'local');
        if (!hasLocalSource && !(po.backend.mappings ?? []).some(m => m?.field === `${e.id}.${f.code}`))
          warn('po.backend.mappings', `${e.code}.${f.code}（${e.name}的${f.name}）還沒對到後端欄位`, 'backend-unmapped', `${e.id}.${f.code}`);
      }
  }

  return { errors, warnings };
}

/** API 快照提醒（完整版也適用）：有 spec 沒快照、或快照的連結和現在不同。 */
export function checkApiSnapshots(apis: { id: string; name: string; spec?: string }[], snapshots: ApiSnapshots): PoIssue[] {
  const out: PoIssue[] = [];
  for (const a of apis) {
    const snap = snapshots[a.id];
    if (a.spec && !snap) out.push({ path: `apis[${a.id}]`, message: `${a.name}有後端文件連結，但還沒擷取快照`, code: 'snapshot-missing', subject: a.id });
    if (snap && snap.spec !== a.spec) out.push({ path: `apis[${a.id}]`, message: `${a.name}的後端文件連結換了，快照是舊連結的內容，要重新擷取`, code: 'snapshot-stale', subject: a.id });
  }
  return out;
}
