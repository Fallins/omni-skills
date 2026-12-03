/**
 * 完整版計畫的結構（plan.json）與檢查。模型只填這份結構；字數、代號、關聯、路徑、圖片都由這裡把關。
 * 同一份 plan.json 換模型重跑，檢查結果一樣。規則說明見 ../references/plan-format.md。
 */
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, normalize } from 'node:path';
import { ABS_PATH_RE, LIMITS, displayWidth, idsIn, length } from './lint-plan.ts';
import type { Dependency } from './plan-graph.ts';
import { findCycles, isHard } from './plan-graph.ts';
import type { PoSection, Port } from './plan-po.ts';
import { checkPo } from './plan-po.ts';

/** 狀態標記：定案、建議、待確認。 */
export const MARKS = ['done', 'suggest', 'open'] as const;
export type Mark = (typeof MARKS)[number];

/** 正文一項。text 可用 `code`、**粗體**、[文字](連結)。 */
export interface Item {
  text: string;
  mark?: Mark;
  children?: Item[];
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
  canDoNow: string;
}

export interface Work {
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

export interface Plan {
  schemaVersion: 1;
  ticket: string;
  title: string;
  status: string;
  revision?: { label: string; changes: string };
  guide?: Source;
  crossTeamDraft?: Source;
  questions: Question[];
  scope: { doing: Item[]; notDoing: Item[]; rationale: Item[]; sources: Source[] };
  settled: { items: Item[]; sources: Source[] };
  criticalPath: Item[];
  works: Work[];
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
  coverage?: { sources: string[]; omissions: { item: string; reason: string }[] };
  /** PO 篇幅（選填）：跨端共用規格，見 plan-po.ts */
  po?: PoSection;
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
} as const;

export const COUNTS = { keyPoints: [1, 6], acceptance: [1, 10], children: [0, 8] } as const;

export const ID_PATTERNS = { work: /^T\d{1,2}$/, question: /^Q\d{1,2}$/, requirement: /^R\d{1,2}$/, api: /^#\d{1,2}$/ } as const;

/** 去掉標點與空白，用來判斷兩段文字是否重複。 */
const squash = (s: string) => s.replace(/[。、，；：,.;:\s]/g, '');

export interface PlanIssue {
  path: string;
  message: string;
  /** 共用規格的警告才有：固定代碼與對象（例如 backend-unmapped、M1.reward），合起來當這條警告的固定 id */
  code?: string;
  subject?: string;
}

/** 依據裡的引文：「」框起來、去掉空白後至少 4 個字的片段。 */
export function quotesIn(text: string): string[] {
  return [...text.matchAll(/「([^」]+)」/g)].map((m) => m[1]).filter((q) => [...q.replace(/\s/g, '')].length >= 4);
}

export function validatePlan(plan: Plan, planDir: string): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const fail = (path: string, message: string) => issues.push({ path, message });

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
      if (item?.children !== undefined) {
        if (depth > 0) fail(`${path}[${i}].children`, '子清單只能一層');
        else items(`${path}[${i}].children`, item.children, 1, COUNTS.children[1], limit, depth + 1);
      }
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
  if (plan?.crossTeamDraft) sources('crossTeamDraft', [plan.crossTeamDraft]);

  const workIds = uniqueIds('works', (plan?.works ?? []).map((w) => w.id), ID_PATTERNS.work);
  const questionIds = uniqueIds('questions', (plan?.questions ?? []).map((q) => q.id), ID_PATTERNS.question);
  uniqueIds('requirements', (plan?.requirements ?? []).map((r) => r.id), ID_PATTERNS.requirement);
  uniqueIds('apis', (plan?.apis ?? []).map((a) => a.id), ID_PATTERNS.api);
  if (!plan?.works?.length) fail('works', '至少一項工作');

  (plan?.questions ?? []).forEach((q, i) => {
    const p = `questions[${i}]`;
    text(`${p}.title`, q.title, FIELD_LIMITS.questionTitle);
    text(`${p}.ask`, q.ask, FIELD_LIMITS.questionAsk);
    text(`${p}.who`, q.who, FIELD_LIMITS.who);
    text(`${p}.blocksNote`, q.blocksNote, FIELD_LIMITS.short, true);
    text(`${p}.impactNote`, q.impactNote, FIELD_LIMITS.note, true);
    text(`${p}.background`, q.background, FIELD_LIMITS.paragraph, true);
    text(`${p}.canDoNow`, q.canDoNow, FIELD_LIMITS.canDoNow);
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
    items(`${p}.keyPoints`, w.keyPoints, COUNTS.keyPoints[0], COUNTS.keyPoints[1]);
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

  items('scope.doing', plan?.scope?.doing, 1);
  items('scope.notDoing', plan?.scope?.notDoing, 0);
  items('scope.rationale', plan?.scope?.rationale, 0);
  sources('scope.sources', plan?.scope?.sources ?? []);
  items('settled.items', plan?.settled?.items, 0);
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
  if (plan?.po !== undefined) {
    const manifestPath = join(planDir, 'images.json');
    const manifest = existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as { screen: string }[]) : [];
    issues.push(...checkPo(plan, { manifest }).errors);
  }
  if (plan?.coverage !== undefined) {
    const c = plan.coverage;
    if (!Array.isArray(c.sources) || c.sources.length === 0) fail('coverage.sources', '至少列一份原始資料');
    (c.sources ?? []).forEach((src, i) => {
      if (typeof src !== 'string' || /^https?:/.test(src)) return fail(`coverage.sources[${i}]`, '要是計畫旁的相對路徑');
      checkHref(`coverage.sources[${i}]`, src);
    });
    if (!Array.isArray(c.omissions)) fail('coverage.omissions', '要是陣列；沒有省略就填 []');
    (c.omissions ?? []).forEach((o, i) => {
      if (typeof o?.item !== 'string' || !o.item.trim()) fail(`coverage.omissions[${i}].item`, '要填原始資料裡的片段');
      text(`coverage.omissions[${i}].reason`, o?.reason, FIELD_LIMITS.short);
    });
  }
  return issues;
}
