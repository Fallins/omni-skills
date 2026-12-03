/**
 * 完整版計畫的入口。模型只寫 plan.json；這支腳本檢查並產出 Markdown、分頁 HTML，必要時加 PDF。
 *
 *   node plan.ts validate <plan.json>
 *   node plan.ts render <plan.json> [--pdf]
 *   node plan.ts image add <plan.json> --file <相對路徑> --screen <畫面> --device mobile|pc|tablet|fold
 *                          --origin figma|spec|capture|other --version <版本> [--source <連結或節點>] [--replace <理由>]
 *
 * 檢查結果分成 errors 與 warnings：只有 errors 會擋下產出；warnings 照樣回報，請評估能否改善。
 * 輸出放在 plan.json 旁邊，檔名相同、副檔名不同。同名檔已存在、但不是本腳本產生的（沒有產出標記），一律拒絕，不覆寫。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMain, lintPlan } from './lint-plan.ts';
import { checkCoverage, checkQuotes } from './plan-coverage.ts';
import type { Origin } from './plan-images.ts';
import { addImage, checkImages, loadManifest } from './plan-images.ts';
import { checkApiSnapshots, checkPo, loadApiSnapshots } from './plan-po.ts';
import { GENERATED_MARK, renderHtml, renderMarkdown } from './plan-render.ts';
import type { Device, Plan, PlanIssue } from './plan-schema.ts';
import { validatePlan } from './plan-schema.ts';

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

export function loadPlan(path: string): Plan {
  return JSON.parse(readFileSync(path, 'utf8')) as Plan;
}

/**
 * 檢查 plan.json：欄位、圖片清單、涵蓋檢查，以及產出的 Markdown 排版。
 * 有 po（共用規格）時另跑 PO 檢查；排版檢查只看完整版本身，PO 欄位的長度與格式由 plan-po.ts 把關。
 */
export function checkPlan(path: string): CheckResult {
  return checkPlanData(loadPlan(path), dirname(resolve(path)));
}

/**
 * 檢查已讀進記憶體的計畫，規則與 checkPlan 完全相同。
 * dir 是計畫所在資料夾：圖片清單、涵蓋來源與 API 快照都從這裡讀。給編輯器這類不先寫檔的呼叫端用。
 */
export function checkPlanData(plan: Plan, dir: string): CheckResult {
  const fieldErrors = validatePlan(plan, dir);
  if (fieldErrors.length) return { ok: false, errors: fieldErrors, warnings: [], coverageTotal: 0 };
  const manifest = loadManifest(dir);
  const images = checkImages(plan, dir, manifest);
  const markdown = renderMarkdown(plan, { manifest });
  const coverage = checkCoverage(plan, dir, markdown);
  const lint = lintPlan(renderMarkdown(plan, { manifest, forLint: true }), 'full', { allowIds: true });
  const po = checkPo(plan, { manifest }).warnings;
  const snapshots = checkApiSnapshots(plan.apis, loadApiSnapshots(dir, plan.ticket));
  const asIssue = (f: { line: number; rule: string; message: string }): PlanIssue => ({ path: `輸出的 Markdown 第 ${f.line} 行`, message: `${f.rule}：${f.message}` });
  const errors = [...images.errors, ...coverage.errors, ...checkQuotes(plan, dir), ...lint.errors.map(asIssue)];
  const warnings = [...images.warnings, ...coverage.warnings, ...lint.warnings.map(asIssue), ...po, ...snapshots];
  return { ok: errors.length === 0, errors, warnings, coverageTotal: coverage.total };
}

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
/** 內嵌前可以壓縮的格式；同一張圖每次轉出來都一樣。 */
const COMPRESSIBLE = new Set(['.png', '.jpg', '.jpeg']);
export const IMAGE_QUALITY = 82;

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
  return target === 'html'
    ? (path) => ({ data: run([path, '-strip', '-quality', String(IMAGE_QUALITY), 'webp:-']), type: 'image/webp' })
    : (path) => ({ data: run([path, '-strip', '-background', 'white', '-flatten', '-quality', String(IMAGE_QUALITY), 'jpeg:-']), type: 'image/jpeg' });
}

/**
 * 把計畫旁的圖片換成 data URI，HTML 單檔就看得到圖（預覽器常用 srcdoc 載入，相對路徑會失效）。
 * 有 compress 時，PNG／JPEG 先壓縮再內嵌，轉完比較大就用原檔。
 */
export function embedImage(dir: string, compress?: Compressor): (src: string) => string {
  const cache = new Map<string, string>();
  return (src) => {
    const ext = extname(src).toLowerCase();
    const type = IMAGE_TYPES[ext];
    if (!type) return src;
    const hit = cache.get(src);
    if (hit) return hit;
    const original = readFileSync(join(dir, src));
    let small: { data: Buffer; type: string } | undefined;
    try {
      small = compress && COMPRESSIBLE.has(ext) ? compress(join(dir, src)) : undefined;
    } catch {
      // 轉不了（檔案壞掉或格式不支援）就用原檔
    }
    const uri = small && small.data.length < original.length ? `data:${small.type};base64,${small.data.toString('base64')}` : `data:${type};base64,${original.toString('base64')}`;
    cache.set(src, uri);
    return uri;
  };
}

export function renderPlan(
  path: string,
  opts: { pdf?: boolean; browser?: (args: string[]) => void; compress?: Compressor | null; printCompress?: Compressor | null } = {},
): RenderResult {
  const check = checkPlan(path);
  if (!check.ok) return { ...check, files: [] };
  const plan = loadPlan(path);
  const dir = dirname(resolve(path));
  const manifest = loadManifest(dir);
  const base = join(dir, basename(path).replace(/\.json$/, ''));
  const files = [`${base}.md`, `${base}.html`];
  const foreign = files.filter((f) => existsSync(f) && !readFileSync(f, 'utf8').includes(GENERATED_MARK));
  const htmlOurs = existsSync(files[1]) && readFileSync(files[1], 'utf8').includes(GENERATED_MARK);
  if (opts.pdf && existsSync(`${base}.pdf`) && !htmlOurs) foreign.push(`${base}.pdf`);
  if (foreign.length) {
    const errors = foreign.map((f) => ({ path: f, message: '同名檔已存在且不是 plan.ts 產生的；換一個 plan.json 檔名，或先自行移開' }));
    return { ...check, ok: false, errors, files: [] };
  }
  writeFileSync(files[0], renderMarkdown(plan, { manifest }));
  // null 表示刻意不壓縮（測試用）；沒指定就找 ImageMagick
  const compress = opts.compress === null ? undefined : (opts.compress ?? findCompressor());
  const image = embedImage(dir, compress);
  const notes = opts.compress === undefined && !compress ? [{ path: 'images', message: '沒有找到 ImageMagick（magick），圖片照原檔內嵌，HTML 與 PDF 會比較大' }] : [];
  const snapshots = loadApiSnapshots(dir, plan.ticket);
  writeFileSync(files[1], renderHtml(plan, { image, manifest, snapshots }));
  if (opts.pdf) {
    const printPath = `${base}.print.html`;
    const printCompress = opts.printCompress === null ? undefined : (opts.printCompress ?? (compress ? findCompressor('print') : undefined));
    writeFileSync(printPath, renderHtml(plan, { print: true, image: embedImage(dir, printCompress), manifest }));
    const browser = opts.browser ?? ((args: string[]) => void execFileSync('agent-browser', ['--session', 'plan-pdf', ...args], { stdio: 'ignore', timeout: 120_000 }));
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
  node plan.ts validate <plan.json>
  node plan.ts render <plan.json> [--pdf]
  node plan.ts image add <plan.json> --file <相對路徑> --screen <畫面> --device mobile|pc|tablet|fold --origin figma|spec|capture|other --version <版本> [--source <連結或節點>] [--replace <理由>]
`;

function main(): void {
  const [command, ...rest] = process.argv.slice(2);
  const print = (value: unknown) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
  if (command === 'image' && rest[0] === 'add' && rest[1]) {
    const flags = parseFlags(rest.slice(2));
    try {
      const entry = addImage(dirname(resolve(rest[1])), {
        file: flags.file,
        screen: flags.screen,
        device: flags.device as Device,
        origin: flags.origin as Origin,
        version: flags.version,
        ...(flags.source ? { source: flags.source } : {}),
      }, flags.replace);
      print({ ok: true, entry });
    } catch (error) {
      print({ ok: false, error: (error as Error).message });
      process.exit(1);
    }
    return;
  }
  const file = rest[0];
  if (!file || (command !== 'validate' && command !== 'render')) {
    process.stderr.write(USAGE);
    process.exit(2);
  }
  const result = command === 'validate' ? checkPlan(file) : renderPlan(file, { pdf: rest.includes('--pdf') });
  print(result);
  process.exit(result.ok ? 0 : 1);
}

if (isMain(import.meta.url)) main();
