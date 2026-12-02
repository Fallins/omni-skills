import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LIMITS, displayWidth, length, lintPlan } from '../../skills/plan-change/scripts/lint-plan.ts';

const FULL = `# DEMO-1｜示範需求

> **狀態：**待審 · 審閱版 1

## 0. 怎麼讀這份

PM 看第 1 節，RD 看第 3 節自己的工作卡。

## 1. 決策頁

| 問題 | 問誰 | 卡住哪些工作 |
|---|---|---|
| 側欄去哪 | PM | 路由 |

## 2. 工作總覽

| 工作 | 難度 | 開工條件 |
|---|---|---|
| 路由 | ★★ | 無 |

## 3. 工作卡

### 路由 ★★

<img src="design/home.png" width="320" alt="首頁設計稿">

**負責與開工**

- 負責：前端導覽。開工條件：無。

**重點**

- 舊網址用 replace 歸位，返回鍵才能離開。

<details>
<summary>完整規則</summary>

- 舊獎池四條路徑都導回首頁。

</details>

**驗收**

- [ ] 直接開舊網址，按返回能離開。

**風險**

導錯會進不去首頁。

## 附錄 A　來源

- 規格：已讀。

## 附錄 B　代號對照

| 代號 | 名稱 |
|---|---|
| T1 | 路由 |
`;

const SIMPLE = `# BUG-7｜登入按鈕沒反應

> **狀態：**待審

## BUG-7 登入按鈕沒反應

**現象：**按登入沒反應。

**驗收：**

- [ ] 輸入帳密按登入 → 進首頁

**風險：**無。

## 附錄：來源

- 工單：已讀。
`;

type Mode = 'simple' | 'full';
const errorsOf = (md: string, mode: Mode) => lintPlan(md, mode).errors;
const rules = (md: string, mode: Mode) => errorsOf(md, mode).map((e) => e.rule);

test('the sample full and simple plans pass without warnings', () => {
  assert.deepEqual(lintPlan(FULL, 'full'), { ok: true, mode: 'full', errors: [], warnings: [] });
  assert.deepEqual(lintPlan(SIMPLE, 'simple'), { ok: true, mode: 'simple', errors: [], warnings: [] });
});

test('the same input gives the same result every run', () => {
  const broken = FULL.replace('導錯會進不去首頁。', '字'.repeat(200));
  assert.deepEqual(lintPlan(broken, 'full'), lintPlan(broken, 'full'));
});

test('long paragraphs, bullets and table cells are rejected', () => {
  assert.ok(rules(FULL.replace('PM 看第 1 節，RD 看第 3 節自己的工作卡。', '字'.repeat(LIMITS.paragraph + 1)), 'full').includes('paragraph'));
  assert.ok(rules(FULL.replace('- 規格：已讀。', `- ${'字'.repeat(LIMITS.bullet + 1)}`), 'full').includes('bullet'));
  assert.ok(rules(FULL.replace('| 側欄去哪 | PM | 路由 |', `| ${'字'.repeat(LIMITS.cell + 1)} | PM | 路由 |`), 'full').includes('cell'));
});

test('content inside a collapsed block is still checked', () => {
  assert.ok(rules(FULL.replace('- 舊獎池四條路徑都導回首頁。', `- ${'字'.repeat(LIMITS.bullet + 1)}`), 'full').includes('bullet'));
});

test('html-only lines such as details, summary and img are not prose', () => {
  const longAlt = FULL.replace('alt="首頁設計稿"', `alt="${'字'.repeat(200)}"`);
  assert.deepEqual(errorsOf(longAlt, 'full'), []);
});

test('link targets do not count toward length', () => {
  const link = `[規格](https://example.com/${'x'.repeat(300)})`;
  assert.equal(length(link), 2);
  assert.deepEqual(errorsOf(FULL.replace('- 規格：已讀。', `- ${link}：已讀。`), 'full'), []);
});

test('table rows must keep the header column count', () => {
  assert.ok(rules(FULL.replace('| 側欄去哪 | PM | 路由 |', '| 側欄去哪 | PM |'), 'full').includes('table-columns'));
});

test('local absolute paths are rejected, even in code blocks', () => {
  for (const path of ['/Users/someone/plan.md', '/home/dev/x', 'C:\\work\\x', 'file:///tmp/a']) {
    assert.ok(rules(FULL.replace('- 規格：已讀。', `- 規格：${path}`), 'full').includes('local-path'), path);
  }
  assert.ok(rules(`${FULL}\n\`\`\`text\n/Users/someone/x\n\`\`\`\n`, 'full').includes('local-path'));
});

test('internal ids are only allowed in the id appendix', () => {
  assert.deepEqual(errorsOf(FULL, 'full'), []);
  for (const id of ['T3', 'Q13', 'A2a', '#17', 'R1']) {
    const errors = errorsOf(FULL.replace('導錯會進不去首頁。', `導錯會進不去首頁，見 ${id}。`), 'full');
    assert.ok(errors.some((e) => e.rule === 'internal-id' && e.message.includes(id)), id);
  }
  assert.ok(errorsOf(SIMPLE.replace('按登入沒反應。', '按登入沒反應，見 T3。'), 'simple').some((e) => e.rule === 'internal-id'));
});

test('anchor links and ordinary words are not mistaken for ids', () => {
  assert.deepEqual(errorsOf(FULL.replace('導錯會進不去首頁。', '見[決策頁](#1-決策頁)；GMT-4、E2E、IN-1364、v27 都不是代號。'), 'full'), []);
});

test('full plans need every section in order and complete work cards', () => {
  assert.ok(errorsOf(FULL.replace('## 2. 工作總覽', '## 2. 總表'), 'full').some((e) => e.message.includes('工作總覽')));
  assert.ok(errorsOf(FULL.replace('## 0. 怎麼讀這份', '## 0. 工作卡預告\n\n## 0b. 怎麼讀這份'), 'full').some((e) => e.rule === 'sections'));
  for (const field of ['負責與開工', '重點', '風險']) {
    const errors = errorsOf(FULL.replace(`**${field}**`, ''), 'full');
    assert.ok(errors.some((e) => e.rule === 'card-field' && e.message.includes(field)), field);
  }
  assert.ok(errorsOf(FULL.replace('- [ ] 直接開舊網址', '- 直接開舊網址'), 'full').some((e) => e.message.includes('- [ ]')));
});

test('a full plan without any image gets a warning', () => {
  const result = lintPlan(FULL.replace(/<img[^>]*>\n/, ''), 'full');
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings.map((w) => w.rule), ['no-image']);
});

test('simple plans need checklists, and an overview when there are several tickets', () => {
  assert.ok(rules(SIMPLE.replace('- [ ] 輸入帳密按登入 → 進首頁', '- 輸入帳密按登入 → 進首頁'), 'simple').includes('card-field'));
  const two = SIMPLE.replace('## 附錄：來源', '## BUG-8 登出失效\n\n**驗收：**\n\n- [ ] 按登出 → 回登入頁\n\n## 附錄：來源');
  const errors = errorsOf(two, 'simple');
  assert.ok(errors.some((e) => e.message.includes('一覽')));
  assert.ok(errors.some((e) => e.message.includes('順序與共用')));
});

test('a plan without a title or status line is rejected', () => {
  assert.ok(rules(SIMPLE.replace('# BUG-7｜登入按鈕沒反應', 'BUG-7'), 'simple').includes('header'));
  assert.ok(rules(SIMPLE.replace('> **狀態：**待審', ''), 'simple').includes('header'));
});

test('wide diagrams and mixed box styles are warnings, not errors', () => {
  const diagram = `${SIMPLE}\n\`\`\`text\n${'中'.repeat(40)}\nA |-- B\nC ├─ D\n\`\`\`\n`;
  const result = lintPlan(diagram, 'simple');
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings.map((w) => w.rule).sort(), ['code-width', 'diagram-style']);
  assert.equal(displayWidth('中a'), 3);
});

test('over-split bullets are warned, nested lists are fine', () => {
  const split = FULL.replace('- 規格：已讀。', '- 解除：PM 回覆去向。\n- 解除：平台給樣本。\n- 上一條要在週五前回。');
  const result = lintPlan(split, 'full');
  assert.equal(result.ok, true);
  assert.equal(result.warnings.filter((w) => w.rule === 'split-item').length, 2);
  const nested = FULL.replace('- 規格：已讀。', '- 解除：\n  - PM：回覆去向。\n  - 平台：給樣本。');
  assert.deepEqual(lintPlan(nested, 'full').warnings, []);
});

test('plan-change points to the two presentation versions and the lint script', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const skill = read('../../skills/plan-change/SKILL.md');
  const format = read('../../skills/plan-change/references/plan-format.md');
  const template = read('../../skills/large-task-orchestrator/references/plan-template.md');
  assert.match(skill, /## 呈現版本與排版/);
  assert.match(skill, /一張或多張小單建議簡化版，一個大需求建議完整版/);
  assert.match(skill, /light 任務卡一律用簡化版/);
  assert.match(skill, /scripts\/lint-plan\.ts --mode simple/);
  assert.match(skill, /scripts\/plan\.ts validate/);
  assert.match(skill, /scripts\/plan\.ts render/);
  assert.match(template, /plan-format/);
  for (const heading of ['## 選哪個版本', '## 寫作規則', '## 簡化版', '## 完整版', '## 交付前檢查']) assert.ok(format.includes(heading), heading);
  for (const limit of [LIMITS.paragraph, LIMITS.bullet, LIMITS.cell, LIMITS.codeWidth]) assert.ok(format.includes(String(limit)), `plan-format 寫明上限 ${limit}`);
  assert.match(format, /<details>/);
  assert.match(format, /分頁/);
  assert.doesNotMatch(format, /\/Users\//);
});
