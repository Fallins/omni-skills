/**
 * 涵蓋檢查：原始資料裡可以逐字核對的片段，都要出現在計畫裡；沒放進去的，要在 coverage.omissions 寫理由。
 * 片段只取不需要判斷就能比對的東西：`程式碼`、「引用」、http 連結、帶單位的數字（96%、500ms、8px、24h）。
 * 程式碼區塊（```）裡的圖不取。比對時忽略空白。
 *
 * 引文核對：依賴與可同時做的依據裡「」框起來的原文，要能在原始資料裡找到。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plan, PlanIssue } from './plan-schema.ts';
import { quotesIn } from './plan-schema.ts';

const ATOM_PATTERNS: RegExp[] = [
  /`([^`\n]+)`/g,
  /「([^」\n]+)」/g,
  /\]\((https?:\/\/[^)\s]+)\)/g,
  /(?<![\w.])(\d+(?:\.\d+)?(?:%|ms|px|h))(?![\w])/g,
];

const squash = (s: string) => s.replace(/\s/g, '');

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
  const atoms = [...new Set(plan.coverage.sources.flatMap((src) => extractAtoms(readFileSync(join(planDir, src), 'utf8'))))];
  const output = squash(renderedMarkdown);
  const omitted = new Map(plan.coverage.omissions.map((o) => [o.item, o.reason]));
  const errors: PlanIssue[] = [];
  for (const atom of atoms) {
    if (output.includes(squash(atom)) || omitted.has(atom)) continue;
    errors.push({ path: 'coverage', message: `原始資料的「${atom}」沒出現在計畫裡；放進計畫，或在 coverage.omissions 寫省略理由` });
  }
  const warnings: PlanIssue[] = [];
  const atomSet = new Set(atoms);
  for (const o of plan.coverage.omissions) {
    if (!atomSet.has(o.item)) warnings.push({ path: 'coverage.omissions', message: `「${o.item}」不是原始資料裡的片段，不用列` });
    else if (output.includes(squash(o.item))) warnings.push({ path: 'coverage.omissions', message: `「${o.item}」已經在計畫裡，不用列成省略` });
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
