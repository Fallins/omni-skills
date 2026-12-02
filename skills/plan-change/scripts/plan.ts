/**
 * 完整版計畫的入口。模型只寫 plan.json；這支腳本檢查並產出 Markdown、分頁 HTML，必要時加 PDF。
 *
 *   node plan.ts validate <plan.json>
 *   node plan.ts render <plan.json> [--pdf]
 *
 * 輸出放在 plan.json 旁邊，檔名相同、副檔名不同。有錯時 exit 1，不產出任何檔案。
 * 同名檔已存在、但不是本腳本產生的（沒有產出標記），一律拒絕，不覆寫。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lintPlan } from './lint-plan.ts';
import { GENERATED_MARK, renderHtml, renderMarkdown } from './plan-render.ts';
import type { Plan, PlanIssue } from './plan-schema.ts';
import { validatePlan } from './plan-schema.ts';

export interface RenderResult {
  ok: boolean;
  issues: PlanIssue[];
  files: string[];
}

export function loadPlan(path: string): Plan {
  return JSON.parse(readFileSync(path, 'utf8')) as Plan;
}

/** 檢查 plan.json；也確認產出的 Markdown 符合排版檢查，避免版型與上限脫節。 */
export function checkPlan(path: string): PlanIssue[] {
  const plan = loadPlan(path);
  const issues = validatePlan(plan, dirname(resolve(path)));
  if (issues.length) return issues;
  const lint = lintPlan(renderMarkdown(plan), 'full', { allowIds: true });
  return [...lint.errors, ...lint.warnings].map((f) => ({ path: `輸出的 Markdown 第 ${f.line} 行`, message: `${f.rule}：${f.message}` }));
}

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

/** 把計畫旁的圖片換成 data URI，HTML 單檔就看得到圖（預覽器常用 srcdoc 載入，相對路徑會失效）。 */
export function embedImage(dir: string): (src: string) => string {
  return (src) => {
    const type = IMAGE_TYPES[extname(src).toLowerCase()];
    if (!type) return src;
    return `data:${type};base64,${readFileSync(join(dir, src)).toString('base64')}`;
  };
}

export function renderPlan(path: string, opts: { pdf?: boolean; browser?: (args: string[]) => void } = {}): RenderResult {
  const issues = checkPlan(path);
  if (issues.length) return { ok: false, issues, files: [] };
  const plan = loadPlan(path);
  const dir = dirname(resolve(path));
  const base = join(dir, basename(path).replace(/\.json$/, ''));
  const files = [`${base}.md`, `${base}.html`];
  const foreign = files.filter((f) => existsSync(f) && !readFileSync(f, 'utf8').includes(GENERATED_MARK));
  const htmlOurs = existsSync(files[1]) && readFileSync(files[1], 'utf8').includes(GENERATED_MARK);
  if (opts.pdf && existsSync(`${base}.pdf`) && !htmlOurs) foreign.push(`${base}.pdf`);
  if (foreign.length) {
    return { ok: false, issues: foreign.map((f) => ({ path: f, message: '同名檔已存在且不是 plan.ts 產生的；換一個 plan.json 檔名，或先自行移開' })), files: [] };
  }
  writeFileSync(files[0], renderMarkdown(plan));
  const image = embedImage(dir);
  writeFileSync(files[1], renderHtml(plan, { image }));
  if (opts.pdf) {
    const printPath = `${base}.print.html`;
    writeFileSync(printPath, renderHtml(plan, { print: true, image }));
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
  return { ok: true, issues: [], files };
}

function main(): void {
  const [command, file, ...rest] = process.argv.slice(2);
  if (!file || (command !== 'validate' && command !== 'render')) {
    process.stderr.write('用法：node plan.ts validate|render <plan.json> [--pdf]\n');
    process.exit(2);
  }
  if (command === 'validate') {
    const issues = checkPlan(file);
    process.stdout.write(`${JSON.stringify({ ok: issues.length === 0, issues }, null, 2)}\n`);
    process.exit(issues.length ? 1 : 0);
  }
  const result = renderPlan(file, { pdf: rest.includes('--pdf') });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
