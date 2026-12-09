/**
 * 涵蓋檢查：原始資料裡可以逐字核對的片段，都要出現在計畫裡；沒放進去的，要在 coverage.omissions 寫理由。
 * 片段只取不需要判斷就能比對的東西：`程式碼`、「引用」、http 連結、帶單位的數字（96%、500ms、8px、24h）。
 * 程式碼區塊（```）裡的圖不取。比對時忽略空白。
 *
 * 引文核對：依賴與可同時做的依據裡「」框起來的原文，要能在原始資料裡找到。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DocIndex, Item, LedgerEntry, Plan, PlanIssue, SpecRule, Trace } from './plan-schema.ts';
import { planJsonPath } from './plan-files.ts';
import { isPlanRelativeFile, isRuleImage, quotesIn } from './plan-schema.ts';

const ATOM_PATTERNS: RegExp[] = [
  /`([^`\n]+)`/g,
  /「([^」\n]+)」/g,
  /\]\((https?:\/\/[^)\s]+)\)/g,
  /(?<![\w.])(\d+(?:\.\d+)?(?:%|ms|px|h))(?![\w])/g,
];

const squash = (s: string) => s.replace(/\s/g, '');

/** 讀本版指定的完整規則檔，省略時沿用固定檔名。格式錯誤與檔案缺失由 validate 回報。 */
export function loadLedgerRules(plan: Plan, dir: string): SpecRule[] {
  if (!/^[a-z0-9][a-z0-9_.-]*$/i.test(plan.ticket)) throw new Error('ticket 無法用來命名規則檔');
  const file = plan.coverage?.rules ?? plan.ticket.toLowerCase() + '-rules.json';
  const path = planJsonPath(dir, file, '規則檔');
  let rules: unknown;
  try {
    rules = JSON.parse(readFileSync(path, 'utf8'))?.rules;
  } catch {
    throw new Error('找不到或無法讀取規則檔 ' + file);
  }
  if (!Array.isArray(rules)) throw new Error(file + ' 缺少 rules 陣列');
  const ids = new Set<string>();
  for (const [i, r] of rules.entries()) {
    if (!r || typeof r.id !== 'string' || !/^S[1-9]\d*-\d{4,}$/.test(r.id) ||
        !isPlanRelativeFile(r.doc) || typeof r.heading !== 'string' || !r.heading.trim() ||
        typeof r.text !== 'string' || !r.text.trim() || typeof r.hash !== 'string' || !/^[0-9a-f]{12}$/.test(r.hash) ||
        (r.parent !== undefined && typeof r.parent !== 'string') ||
        (r.display !== undefined && (!Array.isArray(r.display) || r.display.some((part: {text?:unknown;link?:Record<string,unknown>}) =>
          !part || (typeof part.text === 'string' ? part.link !== undefined : !part.link || typeof part.link.label !== 'string' ||
          ['href','doc','heading','status'].some(key => part.link![key] !== undefined && typeof part.link![key] !== 'string'))))) ||
        (r.displayText !== undefined && typeof r.displayText !== 'string') ||
        (r.media !== undefined && (!Array.isArray(r.media) || r.media.some((m: {src?: string; label?: string} | null) =>
          !isRuleImage(m?.src) || typeof m?.label !== 'string' || !m.label.trim()))) ||
        (r.groups !== undefined && (!Array.isArray(r.groups) || r.groups.some((g: {key?: string; title?: string} | null) =>
          typeof g?.key !== 'string' || !g.key.trim() || typeof g.title !== 'string' || !g.title.trim())))) throw new Error(file + ' 的 rules[' + i + '] 格式有誤');
    if (ids.has(r.id)) throw new Error(file + ' 有重複規則編號：' + r.id);
    ids.add(r.id);
  }
  return rules;
}

const headingKey = ({doc, heading}: {doc: string; heading: string}) => doc + '\u0000' + heading;

/** 入口傳完整 rules。分批只選精確的文件與標題，保留真正的來源順序與編號。 */
export function selectReviewRules(plan: Plan, all: SpecRule[]): SpecRule[] {
  if (!plan.coverage?.reviewHeadings) return all;
  const scope = new Set(plan.coverage.reviewHeadings.map(headingKey));
  return all.filter(rule => scope.has(headingKey(rule)));
}

/** 每條規則恰有一個結論；子孫可繼承祖先的 covers，但不可再寫第二個結論。 */
export function resolveLedger(rules: readonly SpecRule[], ledger: readonly LedgerEntry[], outsideBatch?: ReadonlySet<string>): { entries: Map<string, LedgerEntry>; errors: PlanIssue[] } {
  const entries = new Map<string, LedgerEntry>();
  const errors: PlanIssue[] = [];
  const byId = new Map<string, SpecRule>();
  for (const rule of rules) {
    if (byId.has(rule.id)) errors.push({ path: 'rules', message: '規則編號重複：' + rule.id });
    byId.set(rule.id, rule);
  }
  const explicit = new Map<string, LedgerEntry>();
  for (const [i, entry] of ledger.entries()) {
    const at = 'ledger[' + i + '].rule';
    if (!byId.has(entry.rule)) errors.push({ path: at, message: (outsideBatch?.has(entry.rule) ? '規則不在本批指定的章節：' : '規則檔沒有 ') + entry.rule });
    if (explicit.has(entry.rule)) errors.push({ path: at, message: '同一條規則有多筆結論：' + entry.rule });
    explicit.set(entry.rule, entry);
  }
  for (const rule of rules) {
    let owner = explicit.get(rule.id);
    let ancestor = rule.parent;
    const seen = new Set([rule.id]);
    while (ancestor !== undefined) {
      const parent = byId.get(ancestor);
      if (!parent || parent.doc !== rule.doc || parent.heading !== rule.heading || seen.has(ancestor)) {
        errors.push({ path: 'rules.' + rule.id + '.parent', message: '母規則不存在、跨節或形成循環：' + ancestor });
        break;
      }
      seen.add(ancestor);
      const inherited = explicit.get(ancestor);
      if (inherited?.covers === 'children') {
        if (owner) errors.push({ path: 'ledger.' + rule.id, message: '結論重疊：' + owner.rule + ' 與 ' + ancestor });
        else owner = inherited;
      }
      ancestor = parent.parent;
    }
    if (owner) entries.set(rule.id, owner);
    else errors.push({ path: 'ledger.' + rule.id, message: rule.id + ' 缺少規則結論' });
  }
  return { entries, errors };
}

export const LEDGER_WARNING_CODES = { 'ledger-legacy-copy': 'fix', 'ledger-handoff': 'fix', 'ledger-large-work': 'fix', 'ledger-questions': 'ask', 'ledger-many-works': 'fix', 'ledger-keep-no-pseudo': 'fix' } as const;

export function checkLedger(plan: Plan, all: SpecRule[]): { errors: PlanIssue[]; warnings: PlanIssue[] } {
  const rules = selectReviewRules(plan, all);
  const { entries, errors } = resolveLedger(rules, plan.ledger ?? [], rules !== all ? new Set(all.map(r => r.id)) : undefined);
  if (plan.coverage?.reviewHeadings) {
    if (!plan.coverage.reviewHeadings.length) errors.push({path: 'coverage.reviewHeadings', message: '至少選擇一個原文章節'});
    const populated = new Set(rules.map(headingKey));
    for (const [i, ref] of plan.coverage.reviewHeadings.entries()) {
      if (!populated.has(headingKey(ref))) errors.push({path: 'coverage.reviewHeadings[' + i + ']', message: '完整規則檔中此章節不存在或沒有規則：' + ref.doc + ' › ' + ref.heading});
    }
  }
  const warnings: PlanIssue[] = [];
  const kept = new Map<string, number>();
  const hasPseudo = new Set<string>();
  const ruleCounts = new Map<string, number>();
  for (const e of plan.ledger ?? []) {
    for (const [index, annotation] of (e.annotations ?? []).entries()) {
      const target = annotation.ruleRef?.id;
      if (target && !entries.has(target))
        errors.push({ path: 'ledger.' + e.rule + '.annotations[' + index + '].ruleRef',
          message: e.rule + ' 引用的 ' + target + ' 在本版規格對照中無可定位的條目' });
    }
  }
  // Report legacy prose for human review only. It never supplies IDs or ownership.
  for (const e of plan.ledger ?? []) {
    for (const field of ['note', 'change'] as const) {
      if (!/\bK\d+\b/.test(e[field] ?? '')) continue;
      warnings.push({ path: 'ledger.' + e.rule + '.' + field, code: 'ledger-legacy-copy',
        subject: e.rule + '.' + field, message: e.rule + ' 請核對本版文案並遷移到 annotations.copyIds · ' + e[field] });
    }
  }
  let questions = 0;
  for (const [id, e] of entries) {
    if (e.status === 'question') questions++;
    for (const work of new Set(e.works)) {
      ruleCounts.set(work, (ruleCounts.get(work) ?? 0) + 1);
      if (e.keep) kept.set(work, (kept.get(work) ?? 0) + 1);
      if (e.pseudo || e.decision) hasPseudo.add(work);
    }
    if ((e.works?.length ?? 0) > 3) warnings.push({ path: 'ledger.' + id + '.works', code: 'ledger-many-works', subject: id, message: id + ' 掛了超過三張工作卡，請確認分工' });
  }
  const handoffs = plan.works.flatMap(w => w.dependsOn ?? []);
  if (handoffs.length && handoffs.every(d => d.later) &&
      new Set(plan.works.map(w => w.start?.trim())).size === 1) {
    warnings.push({ path: 'works', code: 'ledger-handoff', subject: 'works',
      message: '所有卡的開工條件相同，且依賴全在串接時才需要。請逐卡核對共用介面、檔案分工與交付時點。' });
  }
  if (questions) warnings.push({ path: 'ledger', code: 'ledger-questions', subject: 'ledger', message: String(questions) + ' 條規則仍待確認' });
  for (const [work, count] of kept) if (count >= 3 && !hasPseudo.has(work)) {
    warnings.push({ path: 'ledger', code: 'ledger-keep-no-pseudo', subject: work, message: work + ' 有 ' + count + ' 條要保留的行為，卡上沒有虛擬碼；請確認有無要調整的邏輯' });
  }
  for (const [i, w] of plan.works.entries()) {
    const count = ruleCounts.get(w.id) ?? 0;
    if (count > 40) warnings.push({ path: 'works[' + i + ']', code: 'ledger-large-work', subject: w.id, message: w.name + ' 對應 ' + count + ' 條規則，請依可獨立驗收的規格區塊拆卡' });
    const checkItem = (item: Item, path: string) => {
      if (!Array.isArray(item.rules) || !item.rules.length || item.rules.some((id) => !entries.get(id)?.works?.includes(w.id))) {
        errors.push({ path: path + '.rules', message: '手寫重點要掛這張工作卡的規則代號' });
      }
      item.children?.forEach((child, j) => checkItem(child, path + '.children[' + j + ']'));
    };
    for (const [j, point] of w.keyPoints.entries()) checkItem(point, 'works[' + i + '].keyPoints[' + j + ']');
  }
  return { errors, warnings };
}

/** 依出現順序取出可核對的片段，去重。 */
export function extractAtoms(markdown: string): string[] {
  const text = markdown.replace(/```[\s\S]*?```/g, '');
  const found: { at: number; atom: string }[] = [];
  for (const re of ATOM_PATTERNS) for (const m of text.matchAll(re)) found.push({ at: m.index ?? 0, atom: m[1] });
  found.sort((a, b) => a.at - b.at);
  return [...new Set(found.map((f) => f.atom))];
}

export interface CoverageResult {
  errors: PlanIssue[];
  warnings: PlanIssue[];
  /** 原始資料的片段總數，方便回報 */
  total: number;
}

/** renderedMarkdown 是這份 plan.json 產出的 Markdown；片段出現在這裡才算放進計畫。 */
export function checkCoverage(plan: Plan, planDir: string, renderedMarkdown: string): CoverageResult {
  if (!plan.coverage) return { errors: [], warnings: [], total: 0 };
  const errors: PlanIssue[] = [];
  const { sources, reviewHeadings } = plan.coverage;
  let passages: string[];
  if (reviewHeadings) {
    if (!reviewHeadings.length) return {errors: [{path: 'coverage.reviewHeadings', message: '至少選擇一個原文章節'}], warnings: [], total: 0};
    const selected = loadDocs(plan, planDir);
    passages = reviewHeadings.flatMap((ref, i) => {
      const heading = selected.get(ref.doc)?.headings.get(ref.heading);
      if (heading) return [heading.text + '\n' + heading.body];
      errors.push({path: 'coverage.reviewHeadings[' + i + ']', message: ref.doc + ' 的原文找不到章節「' + ref.heading + '」'});
      return [];
    });
  } else passages = sources.map(src => readFileSync(join(planDir, src), 'utf8'));
  const atoms = [...new Set(passages.flatMap(extractAtoms))];
  const output = squash(renderedMarkdown);
  const renderedText = plan.ledger === undefined ? output :
    output.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&');
  const omitted = new Map(plan.coverage.omissions.map((o) => [o.item, o.reason]));
  for (const atom of atoms) {
    if (renderedText.includes(squash(atom)) || omitted.has(atom)) continue;
    errors.push({ path: 'coverage', message: `原始資料的「${atom}」沒出現在計畫裡；放進計畫，或在 coverage.omissions 寫省略理由` });
  }
  const warnings: PlanIssue[] = [];
  const atomSet = new Set(atoms);
  for (const o of plan.coverage.omissions) {
    if (reviewHeadings && !atomSet.has(o.item)) continue;
    if (!atomSet.has(o.item)) warnings.push({ path: 'coverage.omissions', message: `「${o.item}」不是原始資料裡的片段，不用列` });
    else if (renderedText.includes(squash(o.item))) warnings.push({ path: 'coverage.omissions', message: `「${o.item}」已經在計畫裡，不用列成省略` });
  }
  return { errors, warnings, total: atoms.length };
}

/** 比對引文時忽略空白與 Markdown 的粗體、行內程式碼記號。 */
const plain = (s: string) => s.replace(/[\s*`]/g, '');

/** 引文可用「…」接起同一份原始資料裡、依序出現的前後片段。 */
function quoteFound(quote: string, source: string): boolean {
  const pieces = quote.split(/…|\.\.\./).map(plain).filter(Boolean);
  let from = 0;
  for (const piece of pieces) {
    const at = source.indexOf(piece, from);
    if (at < 0) return false;
    from = at + piece.length;
  }
  return pieces.length > 0;
}

/** 依據裡的引文都要在 coverage.sources 找得到；沒設原始資料就無從核對，一律擋下。 */
export function checkQuotes(plan: Plan, planDir: string): PlanIssue[] {
  const bases: { path: string; text: string }[] = [];
  plan.works.forEach((w, i) => {
    w.dependsOn.forEach((d, j) => d.basis && bases.push({ path: `works[${i}].dependsOn[${j}].basis`, text: d.basis }));
    if (w.parallelBasis) bases.push({ path: `works[${i}].parallelBasis`, text: w.parallelBasis });
  });
  if (!bases.length) return [];
  if (!plan.coverage) return [{ path: 'coverage', message: '依據的引文要能核對：在 coverage.sources 列出原始資料（規格摘錄、上一版計畫、證據整理）' }];
  const sources = plan.coverage.sources.map((src) => plain(readFileSync(join(planDir, src), 'utf8')));
  const errors: PlanIssue[] = [];
  for (const { path, text } of bases) {
    for (const quote of quotesIn(text)) {
      if (!sources.some((src) => quoteFound(quote, src))) errors.push({ path, message: `引文「${quote}」在原始資料裡找不到；照原文逐字引用，或改引找得到的句子` });
    }
  }
  return errors;
}

/* ───────────── 章節對照 ───────────── */

/** 標題層級上限：#### 以下太細，不要求逐一對照 */
export const SECTION_MAX_LEVEL = 4;

/** 章節對照可以用的特殊代號：對到整頁而不是某一條 */
export const SECTION_SPECIAL_REFS = { scope: '決策頁的範圍', premises: '核心前提與端口', ports: '各端注意事項' } as const;

export interface SpecHeading {
  level: number;
  /** 標題文字（拿掉粗體記號與跳脫字元） */
  text: string;
  /** 標題路徑：上層標題用 › 接起來；同一路徑重複時加（2）、（3） */
  path: string;
  /** 標題到下一個標題之間的內文 */
  body: string;
}

const cleanHeading = (t: string) =>
  t
    .replace(/\s+#+\s*$/, '')
    .replace(/\*\*|__/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

/** 從 Markdown 取出標題（程式碼區塊裡的不算），附上路徑與各段內文。 */
export function extractHeadings(markdown: string, maxLevel = SECTION_MAX_LEVEL, includePreface = false): SpecHeading[] {
  const lines = markdown.split('\n');
  const found: { level: number; text: string; line: number }[] = [];
  let fence = false;
  lines.forEach((line, i) => {
    if (/^\s*```/.test(line)) fence = !fence;
    if (fence) return;
    const m = line.match(/^(#{1,6})\s+(.+)$/);
    if (!m || m[1].length > maxLevel) return;
    const text = cleanHeading(m[2]);
    if (text) found.push({ level: m[1].length, text, line: i });
  });
  const stack: { level: number; text: string }[] = [];
  const seen = new Map<string, number>();
  const headings = found.map((h, i) => {
    while (stack.length && stack[stack.length - 1].level >= h.level) stack.pop();
    stack.push({ level: h.level, text: h.text });
    const base = stack.map((x) => x.text).join(' › ');
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const end = found[i + 1]?.line ?? lines.length;
    return { level: h.level, text: h.text, path: n > 1 ? `${base}（${n}）` : base, body: lines.slice(h.line + 1, end).join('\n') };
  });
  const preface = includePreface && lines.slice(0, found[0]?.line ?? lines.length).join('\n');
  if (preface && preface.trim()) headings.unshift({level: 0, text: '（前言）', path: '（前言）', body: preface});
  return headings;
}

/** 章節對照可以指的代號 */
export function sectionRefIds(plan: Plan): Set<string> {
  const ids = new Set<string>(Object.keys(SECTION_SPECIAL_REFS));
  for (const x of [...plan.works, ...plan.requirements, ...plan.questions, ...plan.apis]) ids.add(x.id);
  const po = plan.po;
  if (po) {
    for (const list of [po.screens, po.entities, po.dataNeeds, po.rules, po.flows, po.logic, po.copy, po.scenarios, po.stages]) {
      for (const x of list ?? []) ids.add(x.id);
    }
  }
  return ids;
}

export interface SectionView {
  source: string;
  headings: (SpecHeading & { refs: string[]; omit?: string; mapped: boolean; atoms: { atom: string; status: 'in' | 'omitted' | 'missing'; reason?: string }[] })[];
}

/** 給「規格對照」頁用：每份原始資料的標題、對到的代號、段落裡的片段放進計畫沒有 */
export function sectionViews(plan: Plan, texts: Record<string, string>, renderedMarkdown: string): SectionView[] {
  if (!plan.coverage) return [];
  const output = squash(renderedMarkdown);
  const renderedText = plan.ledger === undefined ? output :
    output.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&');
  const omitted = new Map(plan.coverage.omissions.map((o) => [o.item, o.reason]));
  return plan.coverage.sources.map((source) => {
    const entries = new Map((plan.coverage?.sections ?? []).filter((x) => x.source === source).map((x) => [x.heading, x]));
    return {
      source,
      headings: extractHeadings(texts[source] ?? '').map((h) => {
        const e = entries.get(h.path);
        return {
          ...h,
          refs: e?.refs ?? [],
          ...(e?.omit ? { omit: e.omit } : {}),
          mapped: !!e,
          atoms: extractAtoms(h.body).map((atom) =>
            renderedText.includes(squash(atom)) ? { atom, status: 'in' as const } : omitted.has(atom) ? { atom, status: 'omitted' as const, reason: omitted.get(atom) } : { atom, status: 'missing' as const },
          ),
        };
      }),
    };
  });
}

/** 有填 coverage.sections 時檢查：每個標題都要對到，代號要存在，沒有代號就要寫 omit。 */
export function checkSections(plan: Plan, planDir: string): PlanIssue[] {
  if (plan.ledger !== undefined) return [];
  const sections = plan.coverage?.sections;
  if (!plan.coverage || sections === undefined) return [];
  if (!Array.isArray(sections)) return [{ path: 'coverage.sections', message: '要是陣列' }];
  const ids = sectionRefIds(plan);
  const issues: PlanIssue[] = [];
  const headingsOf = new Map(plan.coverage.sources.map((src) => [src, extractHeadings(readFileSync(join(planDir, src), 'utf8'))]));
  const seen = new Set<string>();
  sections.forEach((x, i) => {
    const at = `coverage.sections[${i}]`;
    const heads = headingsOf.get(x?.source);
    if (!heads) return issues.push({ path: `${at}.source`, message: `「${x?.source}」不在 coverage.sources` });
    if (!heads.some((h) => h.path === x.heading)) return issues.push({ path: `${at}.heading`, message: `${x.source} 沒有標題「${x.heading}」；照 extractHeadings 的路徑寫` });
    const key = `${x.source}\u0000${x.heading}`;
    if (seen.has(key)) issues.push({ path: `${at}.heading`, message: `「${x.heading}」重複對照` });
    seen.add(key);
    const refs = Array.isArray(x.refs) ? x.refs : [];
    for (const r of refs) if (!ids.has(r)) issues.push({ path: `${at}.refs`, message: `「${r}」不是計畫裡的代號` });
    if (!refs.length && !(typeof x.omit === 'string' && x.omit.trim())) issues.push({ path: at, message: `「${x.heading}」沒有對到任何代號；對到計畫內容，或在 omit 寫為什麼不放` });
  });
  for (const [src, heads] of headingsOf) {
    for (const h of heads) {
      if (!seen.has(`${src}\u0000${h.path}`)) issues.push({ path: 'coverage.sections', message: `${src} 的標題「${h.path}」還沒對照：列出對到的代號，或寫 omit 理由` });
    }
  }
  return issues;
}

/* ───────────── 依據鏈 ───────────── */

/** 比對原句時忽略空白、Markdown 的粗體與程式碼記號、跳脫字元與連結網址。 */
export const normQuote = (s: string) =>
  s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/g, '$1')
    .replace(/[\s*`]/g, '');

function normFound(quote: string, body: string): boolean {
  const pieces = quote.split(/…|\.\.\./).map(normQuote).filter(Boolean);
  const text = normQuote(body);
  let from = 0;
  for (const piece of pieces) {
    const at = text.indexOf(piece, from);
    if (at < 0) return false;
    from = at + piece.length;
  }
  return pieces.length > 0;
}

/** 計畫裡帶依據鏈的地方：path 是 JSON 路徑（HTML 用它當錨點），text 是給人看的那句。 */
export interface TraceUse {
  path: string;
  text: string;
  trace: Trace[];
}

/** 找出計畫裡所有帶 trace 的條目與範圍表列（coverage 本身不算）。 */
export function collectTraces(plan: Plan): TraceUse[] {
  const out: TraceUse[] = [];
  const walk = (v: unknown, path: string) => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}[${i}]`));
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.trace) && o.trace.length) {
      const text = typeof o.text === 'string' ? o.text : typeof o.area === 'string' ? `${o.area}：${String(o.change ?? '')}` : '';
      out.push({ path, text, trace: o.trace as Trace[] });
    }
    for (const [k, x] of Object.entries(o)) if (k !== 'trace' && !(path === '' && k === 'coverage')) walk(x, path ? `${path}.${k}` : k);
  };
  if (plan.ledger === undefined) walk(plan, '');
  else for (const field of ['scope', 'settled', 'questions', 'criticalPath'] as const) walk(plan[field], field);
  return out;
}

/** HTML 錨點：JSON 路徑換成只含英數與 - 的 id */
export const traceAnchor = (path: string) => `at-${path.replace(/[^A-Za-z0-9]+/g, '-').replace(/-+$/, '')}`;

export interface LoadedDoc {
  text: string;
  headings: Map<string, SpecHeading>;
}

/** 讀 coverage.sources 與 coverage.linked 的全文與章節；索引列了前言的文件也讀前言 */
export function loadDocs(plan: Plan, planDir: string, index?: DocIndex): Map<string, LoadedDoc> {
  const docs = new Map<string, LoadedDoc>();
  for (const file of [...(plan.coverage?.sources ?? []), ...(plan.coverage?.linked ?? [])]) {
    if (docs.has(file) || !existsSync(join(planDir, file))) continue;
    const text = readFileSync(join(planDir, file), 'utf8');
    const preface = !!plan.coverage?.reviewHeadings || !!index?.docs[file]?.headings.some((h) => h.path === '（前言）');
    docs.set(file, { text, headings: new Map(extractHeadings(text, SECTION_MAX_LEVEL, preface).map(h => [h.path, h])) });
  }
  return docs;
}

export function loadIndex(plan: Plan, planDir: string): DocIndex | undefined {
  const file = plan.coverage?.index;
  if (!file || !existsSync(join(planDir, file))) return undefined;
  return JSON.parse(readFileSync(join(planDir, file), 'utf8')) as DocIndex;
}

const key3 = (doc: string, heading: string, target: string) => `${doc}\u0000${heading}\u0000${target}`;
/** 沒抓下來的連結用網址當對象，沒有網址就用連結文字 */
export const linkTarget = (l: { target?: string; url?: string; text: string }) => l.target ?? l.url ?? l.text;

/**
 * 依據鏈核對：
 * - 每一步的文件、章節存在，原句逐字在那一節裡找得到。
 * - 第二步之後的文件，一定是上一步那一節的連結連過去的（照文件索引）。
 * - 沿著連結往下追：主要規格的每一節、引用文件裡被依據鏈引到的每一節，裡面連到別份文件的連結，
 *   要嘛有依據鏈沿著它走下去，要嘛在 coverage.follows 寫不展開的理由。
 */
/** Read the source link before looking at the conclusion. Section fragments can point outside this batch. */
function sectionLinks(rule: SpecRule, index: DocIndex | undefined, rules: readonly SpecRule[]) {
  const links = rule.display?.flatMap(part => 'link' in part ? [part.link] : []) ??
    [...rule.text.matchAll(/\[[^\n]*?\]\(([^)\s]+)\)/g)].map(m => ({href:m[1], label:m[1]}));
  const source = index?.docs[rule.doc];
  return links.flatMap(link => {
    const href = link.href ?? '';
    const known = 'doc' in link && typeof link.doc === 'string' ? link.doc : undefined;
    const stated = 'heading' in link && typeof link.heading === 'string' ? link.heading : undefined;
    if (known && stated) return [{href,doc:known,heading:stated,group:undefined as string | undefined,label:stated}];
    const url = URL.parse(href,source?.url || 'https://example.invalid/' + rule.doc);
    if (!url?.hash) return [];
    const indexed = source?.links.find(l => l.url === href && l.target)?.target;
    const doc = known ?? indexed ?? (href.startsWith('#') ? rule.doc : Object.entries(index?.docs ?? {}).find(([,d]) => {
      const base = d.url && URL.parse(d.url);
      return base && base.origin === url.origin && (base.pathname === url.pathname
        ? base.search === url.search : /\/\d+$/.test(base.pathname) && url.pathname.startsWith(base.pathname + '/'));
    })?.[0]);
    if (!doc) return [];
    let fragment = url.hash.slice(1);
    try { fragment = decodeURIComponent(fragment); } catch { /* keep opaque anchors for manual resolution */ }
    const headings = index?.docs[doc]?.headings ?? [];
    const matches = headings.filter(h => h.path === fragment || h.path.split(' › ').at(-1) === fragment);
    const local = matches.filter(h => h.path.split(' › ')[0] === rule.heading.split(' › ')[0]);
    const slug = (value:string) => value.trim().replace(/[\s_-]+/gu,'-');
    const bySlug = headings.filter(h => slug(h.path.split(' › ').at(-1)!) === slug(fragment));
    const localSlug = bySlug.filter(h => h.path.split(' › ')[0] === rule.heading.split(' › ')[0]);
    const groupTargets = !fragment || matches.length || bySlug.length ? [] : rules.filter(r => r.doc === doc && r.text.startsWith(fragment+'**') && r.groups?.some(g => g.key === r.id));
    const group = groupTargets.length === 1 ? groupTargets[0] : undefined;
    const heading = headings.find(h => h.anchor === fragment)?.path ??
      (local.length === 1 ? local[0].path : matches.length === 1 ? matches[0].path : localSlug.length === 1 ? localSlug[0].path
        : !localSlug.length && bySlug.length === 1 ? bySlug[0].path : undefined) ?? group?.heading;
    return [{href,doc,heading,group:group?.id,label:heading ?? fragment}];
  });
}

export function checkTraces(plan: Plan, planDir: string, rules: SpecRule[] = []): { errors: PlanIssue[]; warnings: PlanIssue[] } {
  const uses = collectTraces(plan);
  const c = plan.coverage;
  const errors: PlanIssue[] = [];
  const warnings: PlanIssue[] = [];
  if (!c) {
    if (uses.length) errors.push({ path: 'coverage', message: '有依據鏈就要有 coverage：在 coverage.sources 列出規格原文' });
    if (plan.ledger?.some((e) => e.references?.length) || rules.some(rule => sectionLinks(rule,undefined,rules).length)) errors.push({ path: 'coverage', message: '規則引用需要來源文件與章節索引' });
    return { errors, warnings };
  }
  const sources = new Set(c.sources);
  const linked = new Set(c.linked ?? []);
  const index = loadIndex(plan, planDir);
  const docs = loadDocs(plan, planDir, index);
  const batch = c.reviewHeadings;
  const involved = batch ? new Set([
    ...batch.map(ref => ref.doc),
    ...uses.flatMap(use => use.trace.flatMap(chain => chain.map(step => step.doc))),
    ...(plan.ledger ?? []).flatMap(e => (e.references ?? []).map(ref => ref.doc)),
  ]) : new Set([...sources, ...linked]);
  if ([...linked].some(file => involved.has(file)) && !index) errors.push({ path: 'coverage.index', message: '有引用文件（coverage.linked）就要有文件索引，依據鏈才能核對連結' });
  if (index) {
    for (const file of involved) if (!index.docs[file]) errors.push({ path: 'coverage.index', message: `文件索引裡沒有 ${file}；重新產生索引` });
  }
  const inPlay = new Set(batch?.map(headingKey));
  if (!batch) for (const [file, d] of docs) if (sources.has(file)) for (const h of d.headings.keys()) inPlay.add(`${file}\u0000${h}`);
  const followed = new Set<string>();
  const allById = new Map(rules.map(r => [r.id,r]));
  const ruleById = new Map(selectReviewRules(plan, rules).map(rule => [rule.id, rule]));
  const resolved = resolveLedger([...ruleById.values()],plan.ledger ?? []).entries;
  for (const rule of ruleById.values()) {
    const entry = resolved.get(rule.id);
    if (!entry) continue;
    const targets = sectionLinks(rule,index,rules);
    for (const target of new Map(targets.map(t => [t.href || t.doc + t.heading,t])).values()) {
      const applied = target.heading && entry.references?.some(ref => ref.doc === target.doc &&
        (!target.group || ref.rules.some(id => allById.get(id)?.groups?.some(g => g.key === target.group))) &&
        (ref.heading === target.heading || ref.heading.startsWith(target.heading + ' › ')));
      if (!applied && !entry.referenceExceptions?.some(x => x.href === target.href) && !(entry.status === 'question' && entry.question))
        errors.push({path:'ledger.'+rule.id+'.references',message:rule.id+' 引用了「'+target.label+'」；請列適用規則，或按原文連結列出待確認問題／不適用理由'});
    }
    if (entry.rule === rule.id) for (const x of entry.referenceExceptions ?? []) {
      if (!targets.some(t => t.href === x.href))
        errors.push({path:'ledger.'+rule.id+'.referenceExceptions',message:'找不到對應的原文章節連結 '+x.href});
    }
  }
  for (const entry of plan.ledger ?? []) {
    const rule = ruleById.get(entry.rule);
    if (!rule) continue;
    inPlay.add(rule.doc + '\u0000' + rule.heading);
    for (const ref of entry.references ?? []) {
      const at = 'ledger.' + entry.rule + '.references';
      if (!docs.get(ref.doc)?.headings.has(ref.heading) ||
          !(index?.docs[rule.doc]?.links.some((l) => l.heading === rule.heading && l.target === ref.doc) ||
            sectionLinks(rule,index,rules).some(t => t.doc === ref.doc && t.heading &&
              (ref.heading === t.heading || ref.heading.startsWith(t.heading + ' › '))))) {
        errors.push({ path: at, message: '來源章節沒有連到這份文件，或引用的章節不存在：' + ref.doc + ' › ' + ref.heading });
      }
      for (const id of Array.isArray(ref.rules) ? ref.rules : []) {
        const original = allById.get(id);
        if (!original || original.doc !== ref.doc || !(original.heading === ref.heading || original.heading.startsWith(ref.heading + ' › ')))
          errors.push({path:at + '.rules', message:id + ' 不在引用文件的指定章節或子章節'});
      }
      followed.add(key3(rule.doc, rule.heading, ref.doc));
      inPlay.add(ref.doc + '\u0000' + ref.heading);
    }
  }
  for (const use of uses) {
    use.trace.forEach((chain, i) => {
      if (!Array.isArray(chain)) return;
      chain.forEach((step, j) => {
        const at = `${use.path}.trace[${i}][${j}]`;
        const allowed = j === 0 ? sources.has(step.doc) : sources.has(step.doc) || linked.has(step.doc);
        if (!allowed) {
          errors.push({ path: at, message: j === 0 ? `依據鏈要從主要規格（coverage.sources）開始，${step.doc} 不是` : `${step.doc} 不在 coverage.sources 或 coverage.linked` });
          return;
        }
        const head = docs.get(step.doc)?.headings.get(step.heading);
        if (!head) return void errors.push({ path: at, message: `${step.doc} 沒有「${step.heading}」這一節；照 extractHeadings 的標題路徑寫` });
        if (!normFound(step.quote, head.body)) errors.push({ path: at, message: `「${step.quote}」在 ${step.doc} 的「${step.heading}」裡找不到；照原文逐字引用` });
        inPlay.add(`${step.doc}\u0000${step.heading}`);
        if (j === 0) return;
        const prev = chain[j - 1];
        followed.add(key3(prev.doc, prev.heading, step.doc));
        const ok = index?.docs[prev.doc]?.links.some((l) => l.heading === prev.heading && l.target === step.doc);
        if (!ok) errors.push({ path: at, message: `「${prev.heading}」這一節沒有連到 ${step.doc}；依據鏈只能沿著原文的連結往下走` });
      });
    });
  }
  if (!index) return { errors, warnings };
  const reasons = new Set((c.follows ?? []).map((f) => key3(f.doc, f.heading, f.target)));
  const seen = new Set<string>();
  for (const [file, d] of Object.entries(index.docs)) {
    const heads = docs.get(file)?.headings;
    if (heads) {
      const invalid = new Set(d.links.map(l => l.heading).filter(h => (!batch || inPlay.has(headingKey({doc: file, heading: h}))) && !heads.has(h)));
      for (const h of invalid) errors.push({ path: 'coverage.index', message: `文件索引說 ${file} 有「${h}」這一節，原文找不到；重新產生索引` });
    }
    for (const l of d.links) {
      if (!inPlay.has(`${file}\u0000${l.heading}`)) continue;
      if (l.target === file || (l.target && sources.has(l.target))) continue;
      const k = key3(file, l.heading, linkTarget(l));
      if (seen.has(k)) continue;
      seen.add(k);
      if (followed.has(k) || reasons.has(k)) continue;
      errors.push({
        path: 'coverage.follows',
        message: l.target
          ? `${file} 的「${l.heading}」連到「${l.text}」（${l.target}）：沿著連結把依據寫進 trace，或在 coverage.follows 寫不展開的理由`
          : `${file} 的「${l.heading}」連到「${l.text}」，這份沒抓下來（target 寫 ${linkTarget(l)}）：要展開就先抓下來，不展開就在 coverage.follows 寫理由`,
      });
    }
  }
  (c.follows ?? []).forEach((f, i) => {
    if ((!batch || inPlay.has(headingKey(f))) && !seen.has(key3(f.doc, f.heading, f.target))) warnings.push({ path: `coverage.follows[${i}]`, message: `${f.doc} 的「${f.heading}」沒有連到 ${f.target}，或那一節不在依據鏈裡；這條不用列` });
  });
  return { errors, warnings };
}
