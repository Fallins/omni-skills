import assert from 'node:assert/strict';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { checkPlanData, renderPlan } from '../../skills/plan-change/scripts/plan.ts';
import { workResourceTables } from '../../skills/plan-change/scripts/plan-work-tables.ts';
import { checkWorkResources } from '../../skills/plan-change/scripts/plan-work-resources.ts';
import { UI_TOKENS } from '../../skills/plan-change/scripts/plan-ui.ts';
import { poPages } from '../../skills/plan-change/scripts/plan-po-render.ts';
import { uiCheck } from '../../skills/plan-change/scripts/plan-ui-check.ts';
import { poPlan, poFixtureDir } from './fixtures/po-plan.ts';

function fixture(t: TestContext) {
  const dir = poFixtureDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const plan = poPlan();
  const check = () => checkWorkResources(plan, [], dir).map((x) => x.message);
  return { dir, plan, work: plan.works[0], other: plan.works[1], check };
}

test('validate and render require two decisions on every PO work, including the second card', (t) => {
  const { dir, plan, other } = fixture(t);
  delete other.resourceReview;
  const errors = checkPlanData(plan, dir).errors;
  assert.deepEqual(
    errors.map((e) => e.path),
    ['works[1].resourceReview.translations', 'works[1].resourceReview.apis'],
  );
  const path = join(dir, 'review.json');
  writeFileSync(path, JSON.stringify(plan));
  assert.equal(renderPlan(path).ok, false);
  assert.equal(existsSync(join(dir, 'review.html')), false);
});

test('empty, partial and unknown resources fail and a shared key used by a second card is mandatory', (t) => {
  const { work, other, check } = fixture(t);
  assert.deepEqual(check(), []);
  other.summary += ' 使用既有 checkin.button。';
  assert.match(check().join(), /T2 翻譯.*K1/);
  other.resourceReview!.translations = ['K1'];
  assert.deepEqual(check(), []);
  work.resourceReview!.translations = [];
  work.resourceReview!.apis = [{ id: '#2', use: '送出', fields: [] }];
  const errors = check().join();
  assert.match(errors, /空清單/);
  assert.match(errors, /契約欄位/);
  assert.match(errors, /遺漏.*#3/);
  work.resourceReview!.translations = ['K999'];
  assert.match(check().join(), /找不到文案 K999/);
});

test('verified absence is scoped to the card and category, with contradictory evidence taking precedence', (t) => {
  const { dir, plan, work, other, check } = fixture(t);
  plan.po!.logic = [];
  const quote = '只計算數字，沒有文案，不呼叫 API。';
  const proof = { source: 'guide.md', quote, reason: '只計算本地傳入的數字。' };
  writeFileSync(join(dir, 'guide.md'), '## 另一個功能\n' + quote);
  other.resourceReview = { translations: proof, apis: proof };
  assert.equal(check().length, 2);
  writeFileSync(join(dir, 'guide.md'), '## ' + other.name + '\n' + quote);
  assert.deepEqual(check(), []);
  other.resourceReview.apis = { ...proof, quote: '只計算數字，沒有文案' };
  assert.match(check().join(), /T2 API/);
  other.resourceReview.apis = { ...proof, source: 'other.md' };
  assert.match(check().join(), /T2 API/);
  other.resourceReview.apis = proof;
  other.keyPoints = [{ text: 'GET /shared/days' }];
  assert.match(check().join(), /GET \/shared\/days/);
  work.resourceReview!.translations = proof;
  assert.match(check().join(), /T1 翻譯.*K1/);
});

test('absence of new wording or a reused endpoint is not evidence that a category is unused', (t) => {
  const { dir, plan, other, check } = fixture(t);
  plan.po!.logic = [];
  for (const [kind, quote] of [
    ['translations', '沒有文案變動，沿用舊文案。'],
    ['apis', '不呼叫 API，但沿用既有推播。'],
  ] as const) {
    writeFileSync(join(dir, 'guide.md'), '## ' + other.name + '\n' + quote);
    other.resourceReview![kind] = { reason: '處理本地資料。', source: 'guide.md', quote };
    assert.match(check().join(), new RegExp(kind === 'apis' ? 'T2 API' : 'T2 翻譯'));
  }
  const quote = '沒有文案。';
  writeFileSync(join(dir, 'guide.md'), '## ' + other.name + '\n' + quote);
  other.resourceReview!.translations = { reason: '只計算日期。', source: 'guide.md', quote };
  other.acceptance = ['按鈕顯示「查看詳情」。'];
  assert.match(check().join(), /T2 翻譯.*文案變動/);
});

test('one local rule cannot exempt the other rules on the same card', (t) => {
  const { dir, plan, other } = fixture(t);
  const quote = '只處理格線，沒有文案，不呼叫 API。';
  const doc = 'guide.md';
  writeFileSync(join(dir, doc), '## 測量尺寸\n' + quote + '\n## 完成操作\n請提供結果回饋。');
  const rules = [quote, '請提供結果回饋。'].map((text, i) => ({
    id: 'S1-000' + (i + 1),
    text,
    doc,
    heading: i ? '完成操作' : '測量尺寸',
    hash: 'a'.repeat(12),
  }));
  plan.ledger = rules.map((rule) => ({ rule: rule.id, status: 'same', works: [other.id] }));
  plan.po!.logic = [];
  const proof = { source: doc, quote, reason: '只負責版面。' };
  other.resourceReview = { translations: proof, apis: proof };
  assert.equal(checkWorkResources(plan, rules, dir).length, 2);
  writeFileSync(join(dir, doc), '## ' + other.name + '\n' + quote);
  other.summary = '呼叫後端 API 讀取新的日期。';
  assert.match(
    checkWorkResources(plan, rules, dir)
      .map((x) => x.message)
      .join(),
    /須確認對應 API/,
  );
  other.summary = '只負責格線，不需呼叫後端 API。';
  assert.deepEqual(checkWorkResources(plan, rules, dir), []);
});

test('the card shows actual copy, per-port keys, method, path, used fields and verified absence', (t) => {
  const { plan, work, other } = fixture(t);
  const markup = workResourceTables(plan, work);
  for (const value of [
    '簽到領 {amount}',
    '開啟本日簽到頁時',
    'checkin.button',
    'checkin_button',
    'GET /checkin/list',
    'data.list[].dayIndex',
    'data-api="#1"',
  ])
    assert.ok(markup.includes(value), value);
  assert.deepEqual(uiCheck(markup), []);
  assert.match(markup, /<details class="work-resource work-copy-fold"><summary>文案與翻譯（1 筆）<\/summary>/);
  assert.match(markup, /<details class="work-resource work-api-fold"><summary>API（3 筆）<\/summary>/);
  assert.doesNotMatch(markup, /本卡使用的 API/);
  assert.ok(
    uiCheck('<section data-page="work" id="T1"><h2 data-review-resources>Example</h2></section>').some(
      (i) => i.rule === 'work-resources',
    ),
  );
  assert.ok(uiCheck(markup.replace('文案與翻譯（1 筆）', '資源（1 筆）')).some((i) => i.rule === 'work-resources'));
  assert.ok(uiCheck(markup.replace('work-copy-fold">', 'work-copy-fold" open>')).some((i) => i.rule === 'work-resources'));
  assert.ok(uiCheck(markup.replace('API（3 筆）', '本卡使用的 API（3 筆）')).some((i) => i.rule === 'work-resources'));
  assert.ok(uiCheck(markup.replace('work-api-fold">', 'work-api-fold" open>')).some((i) => i.rule === 'work-resources'));
  assert.ok(uiCheck(markup.replace('API（3 筆）', 'API（2 筆）')).some((i) => i.rule === 'work-resources'));
  assert.ok(uiCheck(markup.replace('<details class="work-resource work-api-fold">', '<section class="work-resource work-api-fold">'))
    .some((i) => i.rule === 'work-resources'));
  assert.match(workResourceTables(plan, work, false, '', true), /work-copy-fold" open>/);
  const printed = workResourceTables(plan, work, false, '', true);
  assert.match(printed, /work-api-fold" open>/);
  assert.deepEqual(uiCheck(printed,{print:true}),[]);
  assert.ok(uiCheck(printed.replace('work-api-fold" open>','work-api-fold">'),{print:true}).some(i=>i.rule==='work-resources'));
  assert.match(workResourceTables(plan, work, true), /<summary>API（3 筆）<\/summary>/);
  assert.ok(workResourceTables(plan, other).includes('href="guide.md"'));
  other.resourceReview!.apis = { source: 'guide.md', reason: '只調整外觀。', quote: '不呼叫 API。' };
  const none = workResourceTables(plan, other);
  assert.match(none, /<summary>API（0 筆）<\/summary>/);
  assert.deepEqual(uiCheck(none), []);
});

test('all reader pages share a compact type scale', () => {
  const { page, section, group, body, small } = UI_TOKENS;
  assert.deepEqual([page, section, group, body, small], ['22px', '18px', '15px', '14px', '12px']);
  assert.ok(uiCheck('<style>:root{--body:16px}</style>').some(i => i.rule === 'reader-type'));
});

test('unchanged translations are queryable separately, pending and changed wording stay visible', () => {
  const plan = poPlan(), po = plan.po!, work = plan.works[0];
  const reused = { ...po.copy[0], id: 'K2', before: '今天', after: '今天',
    change: { web: 'reuse', app: 'reuse' } as const };
  po.copy.push(reused, { ...reused, id: 'K3', after: '今日' },
    { ...reused, id: 'K4', keyStatus: 'pending' },
    { ...reused, id: 'K5', change: { web: 'reuse', app: 'new' } });
  work.resourceReview!.translations = po.copy.map(x => x.id);
  const card = () => workResourceTables(plan, work, false, '', false, []);
  const shared = () => poPages(plan, {inline: x => x, print: false}).find(x => x.id === 'po-copy')!.body;
  for (const html of [card(), shared()]) {
    const [action, reference] = html.split('沿用原 key（1 筆）');
    assert.ok(reference?.includes('po-K2'));
    assert.ok(!action.includes('po-K2'));
    for (const id of ['K1','K3','K4','K5']) assert.ok(action.includes('po-'+id));
    assert.ok(!reference.includes('class="old"'));
    assert.ok(!uiCheck(html).some(i => ['fold-depth','work-resources','copy-reuse'].includes(i.rule)));
    assert.ok(uiCheck(html.replace('沿用原 key（1 筆）','沿用原 key（2 筆）')).some(i=>i.rule==='copy-reuse'));
  }
  work.ports=['web'];
  assert.match(card(), /沿用原 key（2 筆）/);
  assert.match(shared(), /沿用原 key（1 筆）/);
  work.resourceReview!.translations = ['K2'];
  assert.match(card(), /文案與翻譯 · 全部沿用（1 筆）/);
  assert.doesNotMatch(card(), /文案與翻譯（0 筆）/);
  assert.ok(!uiCheck(card()).some(i=>i.rule==='work-resources'));
  const uncertain = workResourceTables(plan, work, false, '', false, [
    { path: '', subject:'T1:K2',code:'copy-owner-unverified', message:'未驗證歸屬' },
  ]);
  assert.match(uncertain,/未驗證歸屬/);
  assert.doesNotMatch(uncertain,/全部沿用/);
});
