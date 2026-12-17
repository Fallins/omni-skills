import { reviewProblems, reviewVersion } from './plan-po-review.ts';
import { copyAuditCsv, copyCsvName } from './plan-po-review-render.ts';
import {loadUpdateSummary} from './plan-update-summary.ts';
import {checkWorkResources} from './plan-work-resources.ts';
import {developmentProblems, developmentReceiptProblems} from './plan-development.ts';
import {poSubtasks} from './plan-po-render.ts';
export {completeAnalysisProblems,developmentBasis,developmentProblems,developmentReceiptProblems,plannedTeams} from './plan-development.ts';
export {poSubtasks} from './plan-po-render.ts';
import { browserCheck, uiCheck } from './plan-ui-check.ts';
/**
 * 完整版計畫的入口。模型只寫 plan.json；這支腳本檢查並產出 Markdown、分頁 HTML，必要時加 PDF。
 *
 *   node plan.ts ui-check <html> [--browser]
  node plan.ts validate <plan.json>
 *   node plan.ts render <plan.json> [--pdf]
 *   node plan.ts image add <plan.json> --file <相對路徑> --screen <畫面> --device mobile|pc|tablet|fold
 *                          --origin figma|spec|capture|other --version <版本> [--source <連結或節點>] [--replace <理由>]
 *
 * 檢查結果分成 errors 與 warnings：只有 errors 會擋下產出；warnings 照樣回報，請評估能否改善。
 * 輸出放在 plan.json 旁邊，檔名相同、副檔名不同。同名檔已存在、但不是本腳本產生的（沒有產出標記），一律拒絕，不覆寫。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {attachReport, publishCopy} from './plan-tracking.ts';
import { isMain, lintPlan } from './lint-plan.ts';
import { checkCoverage, checkLedger, checkQuotes, checkSections, checkTraces, loadIndex, loadLedgerRules } from './plan-coverage.ts';
import {hasPoDeliveryPolicy, planJsonPath} from './plan-files.ts';
import {isDeepStrictEqual} from 'node:util';
import {resolveLedger} from './plan-coverage.ts';
import type {RuleUpdates} from './plan-schema.ts';
import type { Origin } from './plan-images.ts';
import { addImage, checkImages, loadManifest } from './plan-images.ts';
import { checkApiSnapshots, checkPo, loadApiSnapshots } from './plan-po.ts';
import { GENERATED_MARK, renderHtml, renderMarkdown, reviewImageFiles } from './plan-render.ts';
import type { Device, Plan, PlanIssue, SpecRule } from './plan-schema.ts';
import { isRuleImage, validatePlan } from './plan-schema.ts';

export interface CheckResult {
  ok: boolean;
  errors: PlanIssue[];
  warnings: PlanIssue[];
  /** 涵蓋檢查比對的原始片段數；沒有設定 coverage 時為 0 */
  coverageTotal: number;
}

export interface RenderResult extends CheckResult {
  files: string[];
}

function reviewRecord(plan:Plan, dir:string, rules:SpecRule[]):RuleUpdates | undefined {
  if (!plan.coverage?.updates) return;
  const record = JSON.parse(readFileSync(planJsonPath(dir,plan.coverage.updates,'規則更新紀錄'),'utf8')).ruleUpdates as RuleUpdates;
  if (!Array.isArray(record?.changes) || !Array.isArray(record.versions)) throw new Error('規則更新紀錄格式不符');
  if (record.versions.some(v => typeof v?.doc !== 'string' || typeof v.title !== 'string'))
    throw new Error('規則更新紀錄缺少來源版本');
  const current = new Map(rules.map(rule=>[rule.id,rule]));
  // Reader labels and link resolution can change when an unrelated source is refreshed.
  const source = (rule?: SpecRule) => rule && [rule.id, rule.doc, rule.heading, rule.parent, rule.hash, rule.text, rule.media ?? []];
  const ledger = resolveLedger(rules,plan.ledger ?? []).entries;
  const ids=new Set<string>();
  for (const change of record.changes) {
    if (!change || !/^S[1-9]\d*-\d{4,}$/.test(change.id) || ids.has(change.id) ||
        !['added','changed','removed'].includes(change.kind) || !Number.isFinite(Date.parse(change.reviewedAt ?? '')) ||
        !!change.before !== (change.kind!=='added') || !!change.after !== (change.kind!=='removed'))
      throw new Error('缺少複核或更新紀錄格式不符：'+change?.id);
    ids.add(change.id);
    if (change.before && (!change.before.rule?.text || !change.before.conclusion?.status)) throw new Error('缺少原規則或原結論：'+change.id);
    if (change.after ? !isDeepStrictEqual(source(change.after.rule),source(current.get(change.id))) || !isDeepStrictEqual(change.after.conclusion,ledger.get(change.id)) : current.has(change.id))
      throw new Error('規則或結論與複核紀錄不符：'+change.id);
  }
  return record;
}

// Pin all inputs of a published version while preserving existing callers' ordinary output paths.
function publishedPlanPath(path:string):string {
  if(existsSync(join(dirname(resolve(path)),'.po-updates',basename(path),'pending.json')))
    throw new Error('此版仍有待收復的提交，請先執行 update recover');
  const resolved=realpathSync(path);
  return /\/\.po-updates\/[^/]+\/versions\/[a-f0-9]{64}\/files\//.test(resolved)?resolved:path;
}
export function loadPlan(path: string): Plan {
  return JSON.parse(readFileSync(path, 'utf8')) as Plan;
}

/**
 * 檢查 plan.json：欄位、圖片清單、涵蓋檢查，以及產出的 Markdown 排版。
 * 有 po（共用規格）時另跑 PO 檢查；排版檢查只看完整版本身，PO 欄位的長度與格式由 plan-po.ts 把關。
 */
export function checkPlan(path: string, beforeDevelopment=false): CheckResult {
  path=publishedPlanPath(path);
  const plan=loadPlan(path);
  if(beforeDevelopment && plan.po)delete plan.po.development;
  return checkPlanData(plan, dirname(resolve(path)));
}

/**
 * 檢查已讀進記憶體的計畫，規則與 checkPlan 完全相同。
 * dir 是計畫所在資料夾：圖片清單、涵蓋來源與 API 快照都從這裡讀。給編輯器這類不先寫檔的呼叫端用。
 */
export function checkPlanData(plan: Plan, dir: string): CheckResult {
  const fieldErrors = validatePlan(plan, dir);
  if (fieldErrors.length) return { ok: false, errors: fieldErrors, warnings: [], coverageTotal: 0 };
  let rules: SpecRule[] = [];
  if (plan.ledger !== undefined) {
    try { rules = loadLedgerRules(plan, dir); }
    catch (e) { return { ok: false, errors: [{ path: 'rules', message: (e as Error).message }], warnings: [], coverageTotal: 0 }; }
  }
  const reviewErrors = reviewProblems(plan, rules);
  if (reviewErrors.length) return { ok: false, errors: reviewErrors, warnings: [], coverageTotal: 0 };
  if(plan.po?.development!==undefined){
    const problems=developmentProblems(plan,poSubtasks(plan).map(([name])=>name));
    if(!problems.length)problems.push(...developmentReceiptProblems(plan,dir));
    if(problems.length)return {ok:false,errors:problems.map(message=>({path:'po.development',message})),warnings:[],coverageTotal:0};
  }
  try { reviewRecord(plan,dir,rules); }
  catch (e) { return {ok:false,errors:[{path:'coverage.updates',message:(e as Error).message}],warnings:[],coverageTotal:0}; }
  let apiSnapshots;
  try { apiSnapshots = loadApiSnapshots(dir, plan.ticket, plan.apiSnapshots); }
  catch (error) { return {ok:false,errors:[{path:'apiSnapshots',message:(error as Error).message}],warnings:[],coverageTotal:0}; }
  const resourceWarnings: PlanIssue[] = [];
  const resources = checkWorkResources(plan, rules, dir, resourceWarnings, apiSnapshots);
  if (resources.length) return { ok: false, errors: resources, warnings: resourceWarnings, coverageTotal: 0 };
  const ledger = plan.ledger === undefined ? { errors: [], warnings: [] } : checkLedger(plan, rules);
  const manifest = loadManifest(dir, plan.imageManifest);
  const images = checkImages(plan, dir, manifest);
  const markdown = renderMarkdown(plan, { manifest, rules });
  const coverage = checkCoverage(plan, dir, markdown);
  const lint = lintPlan(renderMarkdown(plan, { manifest, rules, forLint: true }), 'full', {
    allowIds: true,
    hasReviewImage: () => plan.ledger !== undefined && reviewImageFiles(plan, rules, manifest).some(src => !!readReviewImage(dir, src)),
  });
  const po = checkPo(plan, { manifest }).warnings;
  const snapshots = checkApiSnapshots(plan.apis, apiSnapshots);
  const asIssue = (f: { line: number; rule: string; message: string }): PlanIssue => ({ path: `輸出的 Markdown 第 ${f.line} 行`, message: `${f.rule}：${f.message}` });
  const traces = checkTraces(plan, dir, rules);
  const errors = [...ledger.errors, ...images.errors, ...coverage.errors, ...checkQuotes(plan, dir), ...checkSections(plan, dir), ...traces.errors, ...lint.errors.map(asIssue)];
  const warnings = [...ledger.warnings, ...images.warnings, ...coverage.warnings, ...traces.warnings, ...lint.warnings.map(asIssue), ...po, ...snapshots, ...resourceWarnings];
  return { ok: errors.length === 0, errors, warnings, coverageTotal: coverage.total };
}

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
/** 內嵌前可以壓縮的格式；同一張圖每次轉出來都一樣。 */
const COMPRESSIBLE = new Set(['.png', '.jpg', '.jpeg']);
export const IMAGE_QUALITY = 82;
/** 內嵌圖的最大寬度（px）；更寬的圖縮到這個寬度，閱讀與燈箱放大都夠用。 */
export const IMAGE_MAX_WIDTH = 1600;

/** 從 WebP 檔頭讀寬度；讀不出來回傳 0。 */
export function webpWidth(bytes: Buffer): number {
  if (bytes.length < 30 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') return 0;
  const chunk = bytes.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return 1 + bytes.readUIntLE(24, 3);
  if (chunk === 'VP8 ') return bytes.readUInt16LE(26) & 0x3fff;
  if (chunk === 'VP8L') return (bytes.readUInt32LE(21) & 0x3fff) + 1;
  return 0;
}

/**
 * 壓縮工具：回傳壓縮後的內容與 MIME 類型；沒有 ImageMagick 時 findCompressor 回傳 undefined，圖片照原檔內嵌。
 * HTML 用 WebP（保留透明、最小）。PDF 的印刷版用 JPEG（透明處補白）：Chrome 印 PDF 會把 WebP 解開改存無損，JPEG 則原樣放進去。
 */
export type Compressor = (path: string) => { data: Buffer; type: string };

export function findCompressor(target: 'html' | 'print' = 'html'): Compressor | undefined {
  try {
    execFileSync('magick', ['-version'], { stdio: 'ignore' });
  } catch {
    return undefined;
  }
  const run = (args: string[]) => execFileSync('magick', args, { maxBuffer: 256 * 1024 * 1024 });
  // 只縮不放大：比 IMAGE_MAX_WIDTH 寬的圖等比例縮到這個寬度。
  const resize = ['-resize', `${IMAGE_MAX_WIDTH}x>`];
  return target === 'html'
    ? (path) => ({ data: run([path, '-strip', ...resize, '-quality', String(IMAGE_QUALITY), 'webp:-']), type: 'image/webp' })
    : (path) => ({ data: run([path, '-strip', ...resize, '-background', 'white', '-flatten', '-quality', String(IMAGE_QUALITY), 'jpeg:-']), type: 'image/jpeg' });
}

/** 規格附圖經過外部文件匯入；只接受檔頭與副檔名一致的點陣圖。 */
function rasterHeader(bytes: Buffer, type: string): boolean {
  if (type === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (type === 'image/jpeg') return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (type === 'image/gif') return ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6));
  return type === 'image/webp' && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
}

function readReviewImage(dir: string, src: string): {path: string; bytes: Buffer} | undefined {
  if (!isRuleImage(src)) return;
  try {
    const path = realpathSync(join(dir, src));
    if (!isRuleImage(relative(realpathSync(dir), path)) || !statSync(path).isFile()) return;
    const bytes = readFileSync(path);
    if (rasterHeader(bytes, IMAGE_TYPES[extname(src).toLowerCase()])) return {path, bytes};
  } catch {
    // 無法讀取的來源圖在規格對照顯示缺圖。
  }
}

// Retain the same path, extension, signature and containment checks as embedded rasters.
export function localReviewImages(dir: string, fallback: ReturnType<typeof embedImage>) {
  const files = new Map<string, string>();
  return (src: string, rasterOnly = false): string => {
    if (!isRuleImage(src)) return rasterOnly ? '' : fallback(src, false);
    if (!files.has(src)) files.set(src, readReviewImage(dir, src) ? src.split('/').map(encodeURIComponent).join('/') : '');
    return files.get(src)!;
  };
}

/**
 * 把計畫旁的圖片換成 data URI，HTML 單檔就看得到圖（預覽器常用 srcdoc 載入，相對路徑會失效）。
 * 有 compress 時，PNG／JPEG 先壓縮再內嵌；WebP 已壓縮過，只有比 IMAGE_MAX_WIDTH 寬時才重轉縮小。轉完比較大就用原檔。
 */
export function embedImage(dir: string, compress?: Compressor): (src: string, rasterOnly?: boolean) => string {
  const cache = new Map<string, string>();
  return (src, rasterOnly = false) => {
    if (rasterOnly && !isRuleImage(src)) return '';
    const ext = extname(src).toLowerCase();
    const type = IMAGE_TYPES[ext];
    if (!type) return src;
    const cacheKey = (rasterOnly ? 'raster:' : 'image:') + src;
    const hit = cache.get(cacheKey);
    if (hit) return hit;
    let path = join(dir, src);
    let original: Buffer;
    if (rasterOnly) {
      const image = readReviewImage(dir, src);
      if (!image) return '';
      path = image.path;
      original = image.bytes;
    } else {
      original = readFileSync(path);
    }
    let small: { data: Buffer; type: string } | undefined;
    try {
      const wide = ext === '.webp' && webpWidth(original) > IMAGE_MAX_WIDTH;
      small = compress && (COMPRESSIBLE.has(ext) || wide) ? compress(path) : undefined;
    } catch {
      // 轉不了（檔案壞掉或格式不支援）就用原檔
    }
    const uri = small && small.data.length < original.length ? `data:${small.type};base64,${small.data.toString('base64')}` : `data:${type};base64,${original.toString('base64')}`;
    cache.set(cacheKey, uri);
    return uri;
  };
}

/**
 * 同一張內嵌圖在 HTML 出現兩次以上時只留一份：重複的 <img> 改用 data-plan-img 指向共用清單，
 * 頁尾互動腳本之前的一段腳本再補回 src。燈箱等互動是點擊時才讀 src，不受影響。印 PDF 的版本不套用。
 */
export function shareRepeatedImages(html: string): string {
  const pattern = /<img src="(data:image\/[a-z+]+;base64,[A-Za-z0-9+/]+=*)"/g;
  const counts = new Map<string, number>();
  for (const m of html.matchAll(pattern)) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  const shared: string[] = [];
  const index = new Map<string, number>();
  for (const [uri, n] of counts) if (n > 1) index.set(uri, shared.push(uri) - 1);
  if (!shared.length) return html;
  let last = -1;
  const out = html.replace(pattern, (whole, uri: string, offset: number) => {
    const i = index.get(uri);
    if (i === undefined) return whole;
    last = offset;
    return `<img data-plan-img="${i}"`;
  });
  if (last < 0) return html;
  // 放在最後一張共用圖之後的第一個 <script> 前（頁尾互動腳本在它之後才綁定），沒有就放在 </body> 前；
  // 不緊貼在圖後面，避免落進縮圖按鈕等有固定結構的元素裡。
  const after = out.indexOf('>', out.lastIndexOf('<img data-plan-img="')) + 1;
  const next = out.indexOf('<script', after);
  const at = next >= 0 ? next : (out.lastIndexOf('</body>') >= after ? out.lastIndexOf('</body>') : out.length);
  // 嵌入頁（data-plan-embed）的圖在 shadow root 裡，一併補上。
  const script = `<script>(function(m){const roots=[document,...Array.from(document.querySelectorAll('[data-plan-embed]'),h=>h.shadowRoot||h.querySelector(':scope>template')?.content).filter(Boolean)];for(const r of roots)for(const i of r.querySelectorAll('img[data-plan-img]'))i.src=m[+i.dataset.planImg]})(${JSON.stringify(shared)});</script>`;
  return out.slice(0, at) + script + out.slice(at);
}

/** 發布版的圖片改放外部檔案並以內容命名：同一張圖只存一份，改版時沒變的圖不會重複佔空間。SVG 維持內嵌。 */
export function externalizeImages(html: string): { html: string; images: Map<string, Buffer> } {
  const images = new Map<string, Buffer>();
  const out = html.replace(/<img src="data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+=*)"/g, (_whole, type: string, data: string) => {
    const bytes = Buffer.from(data, 'base64');
    const name = 'img/' + createHash('sha256').update(bytes).digest('hex').slice(0, 20) + '.' + (type === 'jpeg' ? 'jpg' : type);
    images.set(name, bytes);
    return `<img loading="lazy" src="${name}"`;
  });
  return { html: out, images };
}

/** 開頁時把共用清單與收合鈕放回原位。內容和瘦身前逐字相同。 */
const RESTORE = `(()=>{const t=JSON.parse(document.getElementById('shared-quotes').textContent);
for(const u of document.querySelectorAll('ul[data-quotes]')){u.innerHTML=u.dataset.quotes.split(' ').map(i=>t[i]).join('');u.removeAttribute('data-quotes')}
for(const i of document.querySelectorAll('i[data-fold]')){const b=document.createElement('button');b.type='button';b.dataset.collapse='';b.setAttribute('aria-controls',i.parentElement.id);b.setAttribute('aria-expanded','true');b.dataset.ui='secondary';b.textContent='收合';i.replaceWith(b)}})()`;

/**
 * 發布檔瘦身：同一條規則原文在「引用原文」「整節其他規則」重複數十次，改成全頁共用一份，開頁時還原。
 * 腳本裡的 </pre> 不縮寫：發布端的憑證檢查靠它認出 API 範例的佔位文字。
 * GitLab 單檔上限 5 MiB；清單含本機連結時不動，讓收錄工具照常檢查。
 */
export function shareRepeatedQuotes(html: string): string {
  const shared = new Map<string, number>();
  const item = '<li><a href="#rule-[^"]+" class="chip">(?:(?!</li>|<ul)[\\s\\S])*</li>';
  const lists = html.replace(new RegExp('<ul>((?:' + item + ')+)</ul>', 'g'), (whole, body: string) => {
    if (/(?:href|src)="(?!#|https?:)/.test(body)) return whole;
    const ids = [...body.matchAll(new RegExp(item, 'g'))].map(([li]) => {
      if (!shared.has(li)) shared.set(li, shared.size);
      return shared.get(li);
    });
    return `<ul data-quotes="${ids.join(' ')}"></ul>`;
  });
  if (!shared.size || !lists.includes('</body>')) return html;
  const folded = lists.replace(/(<div class="ui-panel" id="([^"]+)"[^>]*>(?:(?!<div class="ui-panel")[\s\S])*?)<button type="button" data-collapse="" aria-controls="([^"]+)" aria-expanded="true" data-ui="secondary">收合<\/button><\/div>/g,
    (whole, before: string, id: string, controls: string) => id === controls ? before + '<i data-fold></i></div>' : whole);
  const compact = folded.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, (script) => script.replace(/\\u003c\/(?!pre>)/g, '<\\/').replace(/\\u003c(?=[a-z])(?!script)/gi, '<'));
  const data = JSON.stringify([...shared.keys()]).replace(/<\//g, '<\\/').replace(/<(?=!|script)/gi, '\\u003c');
  const at = compact.lastIndexOf('</body>');
  return compact.slice(0, at) + `<script type="application/json" id="shared-quotes">${data}</script><script>${RESTORE}</script>` + compact.slice(at);
}

const LOCAL_LINK = /<a\b[^>]*\shref="(?!#|https?:|mailto:|tel:)([^"]+)"[^>]*>/g;

/**
 * 產出發布用的資料夾：待審核的卡只留標題，圖片放 img/，並帶上主檔直接連到的附件。
 * 附件裡再連出去的本機檔案不收，只留文字。本機的完整版不會被改動。
 */
export function writePublication(dir: string, base: string, out: string, html: string, anchors: Map<string, string>): string[] {
  const target = resolve(out), entry = join(target, base + '.html');
  if (!relative(target, resolve(dir)).startsWith('..')) throw new Error('發布資料夾不能是計畫所在的資料夾或它的上層');
  if (existsSync(target) && readdirSync(target).length && !(existsSync(entry) && readFileSync(entry, 'utf8').includes(GENERATED_MARK))) throw new Error('發布資料夾已有其他檔案，請換一個空資料夾：' + out);
  const linked = html.replace(/href="#([^"]+)"/g, (whole, id: string) => anchors.has(id) ? 'href="#' + anchors.get(id) + '"' : whole);
  const page = externalizeImages(shareRepeatedQuotes(linked));
  const files = new Map<string, Buffer>([[base + '.html', Buffer.from(page.html)], ...page.images]);
  for (const m of page.html.matchAll(LOCAL_LINK)) {
    const name = decodeURIComponent(m[1].replace(/[?#].*$/, ''));
    if (files.has(name)) continue;
    const source = resolve(dir, name);
    if (relative(resolve(dir), source).startsWith('..')) throw new Error('附件不在計畫資料夾內：' + name);
    const bytes = readFileSync(source);
    files.set(name, /\.html$/i.test(name) ? Buffer.from(bytes.toString('utf8').replace(/<a\b[^>]*\shref="(?!#|https?:|mailto:|tel:)[^"]+"[^>]*>([\s\S]*?)<\/a>/g, '$1')) : bytes);
  }
  rmSync(target, { recursive: true, force: true });
  for (const [name, bytes] of files) {
    const path = join(target, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
  return [...files.keys()].map((name) => join(target, name));
}

/**
 * 印 PDF 用的瀏覽器 session。帶上輸出路徑的短雜湊：兩份計畫同時印 PDF 時（例如不同 clone 跑同一張單），不會共用、互相關掉同一個 session。
 */
export function pdfSession(base: string): string {
  return `plan-pdf-${createHash('sha256').update(resolve(base)).digest('hex').slice(0, 8)}`;
}

export function renderPlan(
  path: string,
  opts: { pdf?: boolean; publish?: string; browser?: (args: string[]) => void; compress?: Compressor | null; printCompress?: Compressor | null } = {},
): RenderResult {
  path=publishedPlanPath(path);
  const immutable=/\/\.po-updates\/[^/]+\/versions\/[a-f0-9]{64}\/files\//.test(path);
  const input = readFileSync(path);
  const plan = JSON.parse(input.toString('utf8')) as Plan;
  const dir = dirname(resolve(path));
  const check = checkPlanData(plan, dir);
  if (!check.ok) return { ...check, files: [] };
  const referenceAppendix = hasPoDeliveryPolicy(dir, path, plan.ticket);
  const fullPoDelivery = referenceAppendix && plan.coverage?.reviewHeadings === undefined;
  if (fullPoDelivery && !plan.po?.development) {
    return { ...check, ok: false, files: [], errors: [
      { path: 'po.development', message: '全案審閱需有開發計畫；先跑 po-plan check --development 並完成編排' },
    ] };
  }
  const manifest = loadManifest(dir, plan.imageManifest);
  const base = join(dir, basename(path).replace(/\.json$/, ''));
  const files = [`${base}.md`, `${base}.html`];
  const digest = createHash('sha256').update(input).digest('hex');
  if (process.env.PLAN_TRACKING_REPORT) attachReport(plan,digest,JSON.parse(readFileSync(process.env.PLAN_TRACKING_REPORT,'utf8')));
  const csvName = reviewVersion(plan) && plan.po?.copy.length ? copyCsvName(plan, basename(path)) : undefined;
  const csv = csvName ? {file:join(dir, csvName), text:copyAuditCsv(plan, digest)} : undefined;
  const foreign = files.filter((f) => existsSync(f) && !readFileSync(f, 'utf8').includes(GENERATED_MARK));
  if (csv && existsSync(csv.file) && !readFileSync(csv.file, 'utf8').startsWith('\uFEFF"文案 ID","端","版本",')) foreign.push(csv.file);
  const htmlOurs = existsSync(files[1]) && readFileSync(files[1], 'utf8').includes(GENERATED_MARK);
  if (opts.pdf && existsSync(`${base}.pdf`) && !htmlOurs) foreign.push(`${base}.pdf`);
  if (foreign.length) {
    const errors = foreign.map((f) => ({ path: f, message: '同名檔已存在且不是 plan.ts 產生的；換一個 plan.json 檔名，或先自行移開' }));
    return { ...check, ok: false, errors, files: [] };
  }
  plan.updateSummary=loadUpdateSummary(path);
  const rules = plan.ledger ? loadLedgerRules(plan, dir) : undefined;
  if (referenceAppendix && rules) {
    const docs = new Set([...(plan.coverage?.sources ?? []), ...(plan.coverage?.linked ?? [])]);
    const unknown = [...new Set(rules.filter(rule => !docs.has(rule.doc)).map(rule => rule.doc))];
    if (unknown.length) {
      return { ...check, ok: false, files: [], errors: unknown.map(doc => ({
        path: 'coverage', message: '拆條來源未列為主規格或引用文件：' + doc,
      })) };
    }
  }
  plan.ruleUpdates = reviewRecord(plan,dir,rules ?? []);
  const deliveryMark = fullPoDelivery
    ? '<!-- po-plan-delivery: ' + digest + ' -->' : '';
  const markdown = renderMarkdown(plan, { manifest, rules, referenceAppendix, resourceWarnings:check.warnings, copyCsv:csvName, planHref: encodeURIComponent(basename(files[1])) }) +
    (deliveryMark ? deliveryMark + '\n' : '');
  const docs = plan.coverage && (plan.ledger || plan.coverage.sections)
    ? [...plan.coverage.sources, ...(plan.coverage.linked ?? [])]
    : undefined;
  const texts = docs && Object.fromEntries(docs.map((src) => [src, readFileSync(join(dir, src), 'utf8')]));
  const coverage = texts && {
    texts, markdown, index: loadIndex(plan, dir),
    sourceHashes: Object.fromEntries(Object.entries(texts).map(([src, text]) => [src, createHash('sha256').update(text).digest('hex')])),
  };
  // null 表示刻意不壓縮（測試用）；沒指定就找 ImageMagick
  const compress = plan.updateSummary || opts.compress === null ? undefined : (opts.compress ?? findCompressor());
  const embedded = embedImage(dir, compress);
  const image = plan.imageMode === 'local' ? localReviewImages(dir, embedded) : embedded;
  const notes = !plan.imageMode && opts.compress === undefined && !compress ? [{ path: 'images', message: '沒有找到 ImageMagick（magick），圖片照原檔內嵌，HTML 與 PDF 會比較大' }] : [];
  const snapshots = loadApiSnapshots(dir, plan.ticket, plan.apiSnapshots);
  const embeds = Object.fromEntries([...(plan.workGroups ?? []).map((g) => g.page?.file), ...plan.works.map((w) => w.reading?.file)]
    .filter((file): file is string => !!file).map((file) => [file, readFileSync(join(dir, file), 'utf8')]));
  if (opts.publish) {
    const copy = publishCopy(plan);
    const html = renderHtml(copy.plan, { image: embedded, manifest, snapshots, coverage, rules, referenceAppendix, copyCsv:csvName, head: deliveryMark, resourceWarnings:check.warnings, embeds });
    const issues = uiCheck(html).map(issue => ({...issue, path:'html#'+issue.page+' '+issue.selector, message:issue.rule+' · '+issue.text}));
    if (issues.length) return {...check, ok:false, errors:issues, files:[]};
    return {...check, files: writePublication(dir, basename(base), opts.publish, html, copy.anchors)};
  }
  const html = renderHtml(plan, { image, manifest, snapshots, coverage, rules, referenceAppendix, copyCsv:csvName, head: deliveryMark, resourceWarnings:check.warnings, embeds });
  const printCompress = opts.pdf && opts.printCompress !== null ? (opts.printCompress ?? (compress ? findCompressor('print') : undefined)) : undefined;
  const printed = opts.pdf ? renderHtml(plan, { print:true, image:embedImage(dir,printCompress),manifest,rules,coverage,referenceAppendix,copyCsv:csvName,resourceWarnings:check.warnings,embeds }) : undefined;
  const violations = [html, ...(printed ? [printed] : [])].flatMap((candidate,i) =>
    uiCheck(candidate, {print: i === 1}).map(issue => ({...issue, path:(i?'print':'html')+'#'+issue.page+' '+issue.selector,message:issue.rule+' · '+issue.text})));
  if (violations.length) return {...check,ok:false,errors:violations,files:[]};
  const output = shareRepeatedImages(html);
  if (csv) files.push(csv.file);
  if(immutable) {
    if(opts.pdf || readFileSync(files[0],'utf8')!==markdown || readFileSync(files[1],'utf8')!==output || (csv && (!existsSync(csv.file) || readFileSync(csv.file,'utf8')!==csv.text)))
      return {...check,ok:false,errors:[{path,message:'封存版本與渲染結果不符；請在隔離目錄核對'}],files:[]};
    return {...check,files};
  }
  if (fullPoDelivery && !input.equals(readFileSync(path))) {
    return { ...check, ok: false, files: [], errors: [{ path, message: '計畫內容在產出期間已變動，請重跑 render' }] };
  }
  writeFileSync(files[0], markdown);
  writeFileSync(files[1], output);
  if (csv) writeFileSync(csv.file, csv.text);
  if (printed !== undefined) {
    const printPath = `${base}.print.html`;
    writeFileSync(printPath, printed);
    const browser = opts.browser ?? ((args: string[]) => void execFileSync('agent-browser', ['--session', pdfSession(base), ...args], { stdio: 'ignore', timeout: 120_000 }));
    try {
      browser(['open', pathToFileURL(printPath).href]);
      browser(['wait', '1500']);
      browser(['pdf', `${base}.pdf`]);
    } finally {
      try {
        browser(['close']);
      } catch {
        // session 已關
      }
      rmSync(printPath, { force: true });
    }
    files.push(`${base}.pdf`);
  }
  return { ...check, warnings: [...check.warnings, ...notes], files };
}

/** 解析 --key value 參數。 */
export function parseFlags(args: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 1) {
    if (args[i].startsWith('--')) {
      flags[args[i].slice(2)] = args[i + 1] ?? '';
      i += 1;
    }
  }
  return flags;
}

const USAGE = `用法：
  node plan.ts ui-check <html> [--browser]
  node plan.ts validate <plan.json>
  node plan.ts render <plan.json> [--pdf]
  node plan.ts render <plan.json> --publish <資料夾>　待審核的卡只留標題，圖片另存
  node plan.ts image add <plan.json> --file <相對路徑> --screen <畫面> --device mobile|pc|tablet|fold --origin figma|spec|capture|other --version <版本> [--source <連結或節點>] [--replace <理由>]
`;

function main(): void {
  const [command, ...rest] = process.argv.slice(2);
  const print = (value: unknown) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
  if (command === 'image' && rest[0] === 'add' && rest[1]) {
    const flags = parseFlags(rest.slice(2));
    try {
      if(publishedPlanPath(rest[1]).includes('/.po-updates/')) throw new Error('封存計畫的換圖請在更新預覽執行');
      const entry = addImage(dirname(resolve(rest[1])), {
        file: flags.file,
        screen: flags.screen,
        device: flags.device as Device,
        origin: flags.origin as Origin,
        version: flags.version,
        ...(flags.source ? { source: flags.source } : {}),
      }, flags.replace, loadPlan(rest[1]).imageManifest);
      print({ ok: true, entry });
    } catch (error) {
      print({ ok: false, error: (error as Error).message });
      process.exit(1);
    }
    return;
  }
  const file = rest[0];
  if (command==='ui-check' && file && (rest.length===1 || (rest.length===2 && rest[1]==='--browser'))) {
    const issues=uiCheck(readFileSync(file,'utf8'));
    if(rest[1]==='--browser') issues.push(...browserCheck(file));
    print(issues);
    process.exitCode = issues.length ? 1 : 0;
    return;
  }
  if (!file || (command !== 'validate' && command !== 'render')) {
    process.stderr.write(USAGE);
    process.exit(2);
  }
  const publish = rest.includes('--publish') ? parseFlags(rest.slice(1)).publish : undefined;
  if (publish !== undefined && (!publish || publish.startsWith('--') || rest.includes('--pdf'))) {
    process.stderr.write('--publish 要接一個資料夾，且不能和 --pdf 同用\n');
    process.exit(2);
  }
  const result = command === 'validate' ? checkPlan(file) : renderPlan(file, { pdf: rest.includes('--pdf'), publish });
  print(result);
  process.exitCode = result.ok ? 0 : 1;
}

if (isMain(import.meta.url)) main();
