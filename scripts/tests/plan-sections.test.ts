import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { checkPlan, renderPlan } from '../../skills/plan-change/scripts/plan.ts';
import { checkSections, extractHeadings, sectionViews } from '../../skills/plan-change/scripts/plan-coverage.ts';
import { renderMarkdown } from '../../skills/plan-change/scripts/plan-render.ts';
import type { Plan } from '../../skills/plan-change/scripts/plan-schema.ts';
import { validatePlan } from '../../skills/plan-change/scripts/plan-schema.ts';
import { poFixtureDir, poPlan } from './fixtures/po-plan.ts';

const SPEC = `# 簽到活動

## 活動頁
說明文字。

### 簽到按鈕
按下後呼叫 \`/checkin/submit\`，顯示「簽到領 {amount}」。

\`\`\`
# 這行在程式碼區塊裡，不是標題
\`\`\`

## App
### 推薦
App 的推薦。

## PC
### 推薦
PC 的推薦，最多 **6 個**。

## 附錄：版本紀錄
`;

/** 帶規格原文與完整章節對照的 PO 範例 */
function setup(mutate: (p: Plan) => void = () => {}) {
  const dir = poFixtureDir();
  writeFileSync(join(dir, 'spec.md'), SPEC);
  const p = poPlan();
  p.coverage = {
    sources: ['spec.md'],
    omissions: [{ item: '/checkin/submit', reason: '後端路徑放在 API 清單' }],
    sections: [
      { source: 'spec.md', heading: '簽到活動', refs: ['scope'] },
      { source: 'spec.md', heading: '簽到活動 › 活動頁', refs: ['S1', 'T1'] },
      { source: 'spec.md', heading: '簽到活動 › 活動頁 › 簽到按鈕', refs: ['K1', '#2'] },
      { source: 'spec.md', heading: '簽到活動 › App', refs: [], omit: 'App 另開單' },
      { source: 'spec.md', heading: '簽到活動 › App › 推薦', refs: [], omit: 'App 另開單' },
      { source: 'spec.md', heading: '簽到活動 › PC', refs: ['ports'] },
      { source: 'spec.md', heading: '簽到活動 › PC › 推薦', refs: ['R1'] },
      { source: 'spec.md', heading: '簽到活動 › 附錄：版本紀錄', refs: [], omit: '只有改版紀錄' },
    ],
  };
  mutate(p);
  const file = join(dir, 'plan.json');
  writeFileSync(file, JSON.stringify(p));
  return { dir, p, file };
}

test('extractHeadings: paths join parents, skip code fences, clean markup and number repeats', () => {
  const h = extractHeadings(SPEC);
  assert.deepEqual(
    h.map((x) => x.path),
    ['簽到活動', '簽到活動 › 活動頁', '簽到活動 › 活動頁 › 簽到按鈕', '簽到活動 › App', '簽到活動 › App › 推薦', '簽到活動 › PC', '簽到活動 › PC › 推薦', '簽到活動 › 附錄：版本紀錄'],
  );
  assert.match(h[2].body, /簽到領/);
  const dup = extractHeadings('# A\n## **B**\n## B\n### C \\#1\n');
  assert.deepEqual(dup.map((x) => x.path), ['A', 'A › B', 'A › B（2）', 'A › B › C #1']);
  assert.equal(extractHeadings('# A\n##### too deep\n').length, 1);
});

test('checkSections: a full ledger passes', () => {
  const { dir, p } = setup();
  assert.deepEqual(checkSections(p, dir), []);
});

test('checkSections: every heading must be mapped, refs must exist, and empty refs need a reason', () => {
  const msgs = (m: (p: Plan) => void) => {
    const { dir, p } = setup(m);
    return checkSections(p, dir).map((i) => i.message).join('\n');
  };
  assert.match(msgs((p) => p.coverage!.sections!.splice(6, 1)), /PC › 推薦」還沒對照/);
  assert.match(msgs((p) => (p.coverage!.sections![1].refs = ['S9'])), /「S9」不是計畫裡的代號/);
  assert.match(msgs((p) => delete p.coverage!.sections![3].omit), /沒有對到任何代號/);
  assert.match(msgs((p) => (p.coverage!.sections![2].heading = '簽到按鈕')), /沒有標題「簽到按鈕」/);
  assert.match(msgs((p) => p.coverage!.sections!.push({ ...p.coverage!.sections![0] })), /重複對照/);
  assert.match(msgs((p) => (p.coverage!.sections![0].source = 'other.md')), /不在 coverage\.sources/);
});

test('checkSections: no sections means no ledger check (opt-in for plans without po-plan)', () => {
  const { dir, p } = setup((q) => delete q.coverage!.sections);
  assert.deepEqual(checkSections(p, dir), []);
});

test('validatePlan: section entries need the right shape', () => {
  const { dir, p } = setup((q) => ((q.coverage!.sections as unknown[])[0] = { source: 'spec.md', heading: '', refs: 'S1' }));
  const paths = validatePlan(p, dir).map((i) => i.path);
  assert.ok(paths.includes('coverage.sections[0].heading'));
  assert.ok(paths.includes('coverage.sections[0].refs'));
});

test('checkPlan reports ledger errors', () => {
  const { file } = setup((p) => p.coverage!.sections!.pop());
  const r = checkPlan(file);
  assert.ok(r.errors.some((e) => /附錄：版本紀錄」還沒對照/.test(e.message)));
});

test('sectionViews: fragments of each heading are marked in plan, omitted with reason, or missing', () => {
  const { p } = setup();
  // 另加一個計畫沒有的片段，看它被標成漏掉
  const text = SPEC.replace('PC 的推薦', 'PC 的推薦用 `pcRecommend`');
  const views = sectionViews(p, { 'spec.md': text }, renderMarkdown(p));
  const byPath = new Map(views[0].headings.map((h) => [h.path, h]));
  const button = byPath.get('簽到活動 › 活動頁 › 簽到按鈕')!;
  assert.deepEqual(
    button.atoms.map((a) => [a.atom, a.status]),
    [
      ['/checkin/submit', 'in'],
      ['簽到領 {amount}', 'in'],
    ],
  );
  const pc = byPath.get('簽到活動 › PC › 推薦')!;
  assert.deepEqual(pc.atoms.map((a) => a.status), ['missing']);
  assert.equal(byPath.get('簽到活動 › App')!.omit, 'App 另開單');
});

test('render: spec-map page lists headings with links into the plan, only when sections are filled', () => {
  const { file, dir } = setup();
  const r = renderPlan(file, { compress: null });
  assert.deepEqual(r.errors, []);
  const html = readFileSync(r.files[1], 'utf8');
  assert.match(html, /<section class="page" id="spec-map" data-page="spec-map">/);
  assert.match(html, /href="#po-S1"/);
  assert.match(html, /<tr id="po-S1">/);
  assert.match(html, /href="#po-K1"/);
  assert.match(html, /href="#decisions"[^>]*>決策頁的範圍/);
  assert.match(html, /沒放進計劃書<\/span>App 另開單/);
  assert.doesNotMatch(html, /看片段/);
  assert.match(html, /<details class="sm-record"><summary>檢查紀錄（\d+ 份來源）<\/summary>/);
  assert.match(html, /PO 審閱/);
  // 規格對照只在 HTML；Markdown 是涵蓋檢查的比對對象，不能把原文片段帶進去
  assert.doesNotMatch(readFileSync(r.files[0], 'utf8'), /規格對照/);
  const plain = setup((q) => delete q.coverage!.sections);
  const html2 = readFileSync(renderPlan(plain.file, { compress: null }).files[1], 'utf8');
  assert.doesNotMatch(html2, /id="spec-map"/);
  void dir;
});

test('render: anchors exist for every PO item kind the ledger can point to', () => {
  const { file } = setup();
  const html = readFileSync(renderPlan(file, { compress: null }).files[1], 'utf8');
  for (const id of ['S1', 'M1', 'D1', 'B1', 'F1', 'L1', 'K1', 'X1', 'G1']) assert.match(html, new RegExp(`id="po-${id}"`), id);
});
