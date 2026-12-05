/**
 * 計畫排版檢查。只看呈現，不判斷內容對錯；同一份輸入永遠得到同樣結果。
 *
 * 用法：node lint-plan.ts --mode simple|full <plan.md>
 * 輸出 JSON；有 error 時 exit 1，只有 warning 時 exit 0。
 *
 * 規則與上限的說明見 ../references/plan-format.md。
 */
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export type Mode = 'simple' | 'full';

export interface Finding {
  line: number;
  rule: string;
  message: string;
}

export interface LintResult {
  ok: boolean;
  mode: Mode;
  errors: Finding[];
  warnings: Finding[];
}

/** 字數上限（字元）。超過就拆段、改清單或改表格，不是調高上限。 */
export const LIMITS = { paragraph: 150, bullet: 120, cell: 60, codeWidth: 72 } as const;

/** 完整版必須依序出現的第二層標題關鍵字。 */
export const FULL_SECTIONS = ['怎麼讀', '決策', '工作總覽', '工作卡', '附錄'] as const;

/** 完整版每張工作卡必須有的欄位。 */
export const FULL_CARD_FIELDS = ['負責與開工', '重點', '驗收', '風險'] as const;

/** 簡化版保留的第二層標題；其餘第二層標題都視為一張單的卡片。 */
export const SIMPLE_RESERVED = ['一覽', '先確認', '順序與共用', '附錄'] as const;

/** 計畫內部代號：需求 R、任務 T、驗收 A、問題 Q、證據 E、矛盾 C，以及 API 編號 #n。 */
const ID_RE = /(^|[^A-Za-z0-9#])([RTAQEC]\d{1,2}[a-z]?|#\d{1,2})(?![A-Za-z0-9])/g;
export const ABS_PATH_RE = /(\/Users\/|\/home\/[A-Za-z]|[A-Za-z]:\\|file:\/\/)/;
const LIST_RE = /^\s*([-*+]|\d+\.)\s+/;
/** 只有 HTML 標籤的一行（<details>、<summary>…</summary>、<img …>）不算正文。 */
const HTML_LINE_RE = /^\s*<\/?(details|summary|img|br|div|p)\b[^]*>\s*$/i;

interface Line {
  no: number;
  text: string;
  inCode: boolean;
}

/** 讀者看到的文字：連結只留文字，去掉粗體與 checkbox 標記。 */
export function visibleText(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/^\s*([-*+]|\d+\.)\s+(\[[ xX]\]\s+)?/, '')
    .replace(/^>\s?/, '')
    .trim();
}

export function length(text: string): number {
  return [...visibleText(text)].length;
}

/** 等寬字型下的顯示寬度：中日韓全形字算 2。 */
export function displayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    const wide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe4f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6);
    width += wide ? 2 : 1;
  }
  return width;
}

function splitLines(markdown: string): Line[] {
  let inCode = false;
  return markdown.split(/\r?\n/).map((text, i) => {
    const fence = /^\s*```/.test(text);
    const line = { no: i + 1, text, inCode: inCode || fence };
    if (fence) inCode = !inCode;
    return line;
  });
}

function cells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());
}

function isSeparator(row: string): boolean {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(row);
}

interface Section {
  title: string;
  start: number;
  end: number;
}

/** 指定層級的章節；章節在下一個同層或更上層標題前結束。start／end 是 lines 的索引。 */
function sections(lines: Line[], level: 2 | 3): Section[] {
  const result: Section[] = [];
  lines.forEach((line, i) => {
    const m = line.inCode ? null : /^(#{1,6}) (.*)$/.exec(line.text);
    if (!m) return;
    const depth = m[1].length;
    const open = result[result.length - 1];
    if (open && open.end === lines.length && depth <= level) open.end = i;
    if (depth === level) result.push({ title: m[2].trim(), start: i, end: lines.length });
  });
  return result;
}

/** 文字裡的內部代號（連結目標不算）。 */
export function idsIn(text: string): string[] {
  const plain = text.replace(/\]\([^)]*\)/g, ']');
  return [...plain.matchAll(ID_RE)].map((m) => m[2]);
}

/**
 * allowIds 允許產生器在表格與標題列出代號。若 Markdown 沒有圖片，
 * 產生器可以用 hasReviewImage 核對同份 HTML 是否真的有可顯示的規格或設計圖。
 */
export function lintPlan(markdown: string, mode: Mode, opts: { allowIds?: boolean; hasReviewImage?: () => boolean } = {}): LintResult {
  const lines = splitLines(markdown);
  const errors: Finding[] = [];
  const warnings: Finding[] = [];
  const error = (line: number, rule: string, message: string) => errors.push({ line, rule, message });
  const warn = (line: number, rule: string, message: string) => warnings.push({ line, rule, message });

  // 開頭：標題與狀態列
  const first = lines.find((l) => l.text.trim() !== '');
  if (!first || !first.text.startsWith('# ')) error(first?.no ?? 1, 'header', '第一行要是 # 標題');
  if (!lines.slice(0, 8).some((l) => l.text.startsWith('>') && l.text.includes('狀態'))) error(1, 'header', '標題下方要有 > 狀態列');

  // 長度、路徑、表格
  let paragraph: Line[] = [];
  const flush = () => {
    if (!paragraph.length) return;
    const text = paragraph.map((l) => l.text.trim()).join('');
    const n = length(text);
    if (n > LIMITS.paragraph) error(paragraph[0].no, 'paragraph', `段落 ${n} 字，上限 ${LIMITS.paragraph}；拆段或改成清單`);
    paragraph = [];
  };
  let tableColumns = 0;
  let previousItem: { indent: number; label: string | undefined } | undefined;
  for (const line of lines) {
    if (ABS_PATH_RE.test(line.text)) error(line.no, 'local-path', '出現本機絕對路徑；改成相對路徑或 repo 內路徑');
    if (line.inCode) {
      flush();
      continue;
    }
    const text = line.text;
    if (HTML_LINE_RE.test(text)) {
      flush();
      previousItem = undefined;
      continue;
    }
    if (text.trim() === '' || /^#{1,6} /.test(text) || /^\s*(---|\*\*\*)\s*$/.test(text)) {
      flush();
      tableColumns = 0;
      if (text.trim() !== '') previousItem = undefined;
      continue;
    }
    if (text.trim().startsWith('|')) {
      flush();
      if (isSeparator(text)) continue;
      const row = cells(text);
      if (tableColumns === 0) tableColumns = row.length;
      else if (row.length !== tableColumns) error(line.no, 'table-columns', `表格欄數 ${row.length}，表頭是 ${tableColumns}`);
      row.forEach((cell, i) => {
        const n = length(cell);
        if (n > LIMITS.cell) error(line.no, 'cell', `表格第 ${i + 1} 欄 ${n} 字，上限 ${LIMITS.cell}；拆成清單或卡片`);
      });
      continue;
    }
    tableColumns = 0;
    if (LIST_RE.test(text)) {
      flush();
      const n = length(text);
      if (n > LIMITS.bullet) error(line.no, 'bullet', `清單項目 ${n} 字，上限 ${LIMITS.bullet}；一條只寫一件事`);
      const indent = text.length - text.trimStart().length;
      const label = /^([^：:]{1,8})[：:]/.exec(visibleText(text))?.[1];
      if (label && previousItem?.indent === indent && previousItem.label === label) {
        warn(line.no, 'split-item', `連續兩條都以「${label}：」開頭；同一件事合成一條，同類多項改成子清單`);
      }
      if (/^(上一條|上面|上述|前一條)/.test(visibleText(text))) warn(line.no, 'split-item', '這條在指前一條；把它併回前一條');
      previousItem = { indent, label };
      continue;
    }
    previousItem = undefined;
    if (text.startsWith('>')) {
      flush();
      const n = length(text);
      if (n > LIMITS.paragraph) error(line.no, 'paragraph', `引言 ${n} 字，上限 ${LIMITS.paragraph}`);
      continue;
    }
    paragraph.push(line);
  }
  flush();

  // 程式碼區塊：寬度與框線
  let block: Line[] = [];
  for (const line of lines) {
    if (!line.inCode) continue;
    if (/^\s*```/.test(line.text)) {
      if (block.length) {
        const body = block.map((l) => l.text).join('\n');
        if (/\|--/.test(body) && /[├└]/.test(body)) warn(block[0].no, 'diagram-style', '同一張圖混用 |-- 與 ├─ 框線');
        block = [];
      }
      continue;
    }
    block.push(line);
    const width = displayWidth(line.text);
    if (width > LIMITS.codeWidth) warn(line.no, 'code-width', `圖或程式碼寬 ${width}，超過 ${LIMITS.codeWidth} 會在窄視窗折行`);
  }

  // 章節結構
  const h2 = sections(lines, 2);
  const legend = h2.find((s) => s.title.includes('代號對照'));
  if (mode === 'full') {
    let cursor = -1;
    for (const key of FULL_SECTIONS) {
      const found = h2.findIndex((s) => s.title.includes(key));
      if (found < 0) error(1, 'sections', `完整版缺少「${key}」章節`);
      else if (found < cursor) error(lines[h2[found].start].no, 'sections', `「${key}」章節順序不對`);
      else cursor = found;
    }
    const cardSection = h2.find((s) => s.title.includes('工作卡'));
    if (cardSection) {
      const cards = sections(lines, 3).filter((s) => s.start > cardSection.start && s.start < cardSection.end);
      if (cards.length === 0) error(lines[cardSection.start].no, 'cards', '工作卡章節沒有任何 ### 卡片');
      for (const card of cards) {
        const body = lines.slice(card.start, Math.min(card.end, cardSection.end)).map((l) => l.text).join('\n');
        for (const field of FULL_CARD_FIELDS) {
          if (!body.includes(`**${field}`)) error(lines[card.start].no, 'card-field', `工作卡「${card.title}」缺少 **${field}**`);
        }
        if (body.includes('**驗收') && !/^\s*- \[ \]/m.test(body)) error(lines[card.start].no, 'card-field', `工作卡「${card.title}」的驗收要寫成 - [ ] 清單`);
      }
    }
    if (!/<img\b|!\[[^\]]*\]\(/.test(markdown) && !opts.hasReviewImage?.()) warn(1, 'no-image', '完整版沒有任何圖片；有畫面的工作卡要附設計稿');
  } else {
    const cards = h2.filter((s) => !SIMPLE_RESERVED.some((k) => s.title.includes(k)) && !s.title.includes('代號對照'));
    if (cards.length === 0) error(1, 'cards', '簡化版至少要有一張單的卡片（## 單號 名稱）');
    if (cards.length >= 2) {
      if (!h2.some((s) => s.title.includes('一覽'))) error(1, 'sections', '多張單時要有「一覽」章節');
      if (!h2.some((s) => s.title.includes('順序與共用'))) error(1, 'sections', '多張單時要有「順序與共用」章節');
    }
    if (!h2.some((s) => s.title.includes('附錄'))) error(1, 'sections', '簡化版缺少「附錄：來源」章節');
    for (const card of cards) {
      const body = lines.slice(card.start, card.end).map((l) => l.text).join('\n');
      if (!body.includes('**驗收')) error(lines[card.start].no, 'card-field', `卡片「${card.title}」缺少 **驗收**`);
      else if (!/^\s*- \[ \]/m.test(body)) error(lines[card.start].no, 'card-field', `卡片「${card.title}」的驗收要寫成 - [ ] 清單`);
    }
  }

  // 代號：正文一律寫名稱；代號只能出現在「代號對照」（給追蹤用）
  const reported = new Set<string>();
  lines.forEach((line, i) => {
    if (opts.allowIds) return;
    if (legend && i >= legend.start && i < legend.end) return;
    for (const id of idsIn(line.text)) {
      if (reported.has(id)) continue;
      reported.add(id);
      error(line.no, 'internal-id', `正文不用內部代號「${id}」；寫名稱，代號只放在「代號對照」`);
    }
  });

  const byLine = (a: Finding, b: Finding) => a.line - b.line || a.rule.localeCompare(b.rule);
  errors.sort(byLine);
  warnings.sort(byLine);
  return { ok: errors.length === 0, mode, errors, warnings };
}

function main(): void {
  const args = process.argv.slice(2);
  const modeIndex = args.indexOf('--mode');
  const mode = modeIndex >= 0 ? args[modeIndex + 1] : undefined;
  const file = args.find((a, i) => !a.startsWith('--') && i !== modeIndex + 1);
  if ((mode !== 'simple' && mode !== 'full') || !file) {
    process.stderr.write('用法：node lint-plan.ts --mode simple|full <plan.md>\n');
    process.exit(2);
  }
  const result = lintPlan(readFileSync(file, 'utf8'), mode);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exit(result.ok ? 0 : 1);
}

/** 直接執行這支腳本時為 true；經由符號連結執行（例如裝在 ~/.claude/skills 下）也算。 */
export function isMain(metaUrl: string): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
}

if (isMain(import.meta.url)) main();
