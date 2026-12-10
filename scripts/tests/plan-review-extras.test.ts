import assert from 'node:assert/strict';
import test from 'node:test';
import { renderBatchFlow } from '../../skills/plan-change/scripts/plan-batch-flow.ts';
import { backendPage, poSubtasks } from '../../skills/plan-change/scripts/plan-po-render.ts';
import { poPlan } from './fixtures/po-plan.ts';

test('new review format folds field mappings into the model page and keeps the backend page only for open gaps', () => {
  const plan = poPlan();
  assert.equal(backendPage(plan), true, 'legacy format keeps the page');
  plan.po!.presentationVersion = 1;
  assert.equal(backendPage(plan), true, 'an open gap still needs the page');
  plan.po!.backend!.gaps = [];
  assert.equal(backendPage(plan), false);
  const model = poSubtasks(plan).find(([name]) => name === 'model／interface');
  assert.ok(model && !model[1].includes('後端對照'));
});

test('a work subtask lists shared specs it must follow even when another card owns them', () => {
  const plan = poPlan();
  const second = { ...structuredClone(plan.works[0]), id: 'T9', name: '第二張卡' };
  plan.works.push(second);
  plan.po!.rules[0].use = { works: [{ id: 'T9', scope: '按鈕也照這條判斷' }] };
  const items = poSubtasks(plan).find(([name]) => name === 'T9 第二張卡')![1];
  assert.ok(items.includes('適用規則：按鈕狀態（主責 T1）'));
  const owner = poSubtasks(plan).find(([name]) => name.startsWith('T1 '))![1];
  assert.ok(owner.includes('規則：按鈕狀態') && !owner.some((x) => x.startsWith('適用規則')));
});

test('the batch flow offers milestone and Demo views that keep only their cards', () => {
  const nodes = [
    { id: 'T1', name: '資料', stars: 3 as const, dependsOn: [] },
    { id: 'T2', name: '畫面', stars: 3 as const, dependsOn: [{ id: 'T1', note: '資料' }] },
  ];
  const groups = [
    { id: 'M1', kind: 'milestone' as const, short: 'M1', label: 'M1 資料層', works: ['T1', 'T404'] },
    { id: 'M2', kind: 'milestone' as const, short: 'M2', label: 'M2 空的', works: ['T404'] },
    { id: 'demo-1', kind: 'demo' as const, short: 'Demo 1', label: 'Demo 1 全部', works: ['T1', 'T2'] },
  ];
  const html = renderBatchFlow(nodes, { id: 'f', stars: false, groups });
  assert.match(html, /<div class="bf-views" role="group"[^>]*><span>檢視<\/span><button type="button" data-view="" aria-pressed="true" data-ui="filter">全部（2）<\/button>/);
  assert.match(html, /data-view="M1" title="M1 資料層" aria-pressed="false" data-ui="filter">M1（1）<\/button><i aria-hidden="true"><\/i><button type="button" data-view="demo-1"/);
  assert.doesNotMatch(html, /data-view="M2"/, 'a view with no known card is dropped');
  assert.match(html, /"groups":\[\{"id":"M1","kind":"milestone","short":"M1","label":"M1 資料層","works":\["T1"\]\}/);
  assert.doesNotMatch(renderBatchFlow(nodes, { id: 'f', stars: false, groups, print: true }), /bf-views/);
  assert.doesNotMatch(renderBatchFlow(nodes, { id: 'f', stars: false }), /bf-views/);
});

test('a source heading fold on a work card wraps at least two groups so its title is not repeated (render names direct rules 本節規則)', async () => {
  const { uiCheck } = await import('../../skills/plan-change/scripts/plan-ui-check.ts');
  const group = (id: string) => '<section data-source-group="' + id + '" data-source-parent=""></section>';
  const card = (ids: string[]) => '<section data-page="work"><div data-card-rule-tree data-source-order="' + ids.join(' ') + '">' +
    '<details class="po-report-fold" data-report-fold="rule-scope"><summary>通則 › 1-a. 判斷方式</summary><div class="ui-fold-body">' +
    ids.map(group).join('') + '</div></details></div></section>';
  const order = (html: string) => uiCheck(html).filter(x => x.rule === 'source-group-order');
  assert.ok(order(card(['a'])).some(x => x.text.includes('只有一個分組')));
  assert.deepEqual(order(card(['a', 'b'])), []);
});

test('a model card lists the data it implements, each model interface and the field sources on this card', async () => {
  const { poPlan } = await import('./fixtures/po-plan.ts');
  const { workModelHtml, workModelMarkdown } = await import('../../skills/plan-change/scripts/plan-po-render.ts');
  const plan = poPlan();
  const work = plan.works[0];
  const need = plan.po!.dataNeeds[0];
  assert.equal(workModelHtml(plan, work, { inline: (t: string) => t, print: false }), '');
  need.works = [work.id];
  const html = workModelHtml(plan, work, { inline: (t: string) => t, print: false });
  const entity = plan.po!.entities.find(e => e.id === need.entities[0])!;
  assert.match(html, /本卡負責的資料/);
  assert.ok(html.includes('data-card-model="' + entity.id + '"'));
  assert.ok(html.includes(entity.kind === 'enum' ? 'type ' + entity.code : 'interface ' + entity.code));
  assert.ok(workModelMarkdown(plan, work).includes('#### model 規格'));
});

test('the model page puts each screen\'s data, field sources, timing and failure handling together, with plain notes and examples', async () => {
  const { poPlan } = await import('./fixtures/po-plan.ts');
  const { modelPageHtml, modelPageMarkdown } = await import('../../skills/plan-change/scripts/plan-po-model.ts');
  const plan = poPlan();
  const po = plan.po!;
  po.presentationVersion = 1;
  Object.assign(po.dataNeeds[0], { plain: '簽到頁上每一天的狀態與獎勵。', example: '第三天簽到後，第三格變成已簽並顯示獎勵。', fields: ['M1.day', 'M1.status'], apis: ['#1', '#2'] });
  Object.assign(po.dataNeeds[1], { plain: '彈窗顯示這次拿到多少。', origin: 'frontend' });
  const html = modelPageHtml(plan, { prefix: 'po-', chip: (id: string) => '<b data-chip="' + id + '">' + id + '</b>', p: (t: string) => t });
  const screen = html.slice(html.indexOf('id="po-screen-S1"'), html.indexOf('</section>', html.indexOf('id="po-screen-S1"')));
  assert.ok(screen.includes('簽到頁上每一天的狀態與獎勵。'), 'plain note on the screen card');
  assert.ok(screen.includes('data-chip="#1"') && screen.includes('<code>list[].dayIndex</code>'), 'field source on the screen card');
  assert.ok(screen.includes('另用 <b data-chip="#2">'), 'an API without field mappings is listed once');
  assert.match(screen, /待確認：[^<]*狀態/);
  const popup = html.slice(html.indexOf('id="po-D2"'));
  assert.ok(popup.includes('前端狀態，不呼叫接口'));
  assert.ok(html.includes('<b>舉例</b>　第三天簽到後'));
  assert.ok(html.includes('interface ') && html.indexOf('附錄：') > html.indexOf('型別參考'));
  assert.ok(!html.slice(0, html.indexOf('附錄：')).includes('<details'));
  const md = modelPageMarkdown(plan, 'po-').join('\n');
  assert.ok(md.includes('> 舉例：第三天簽到後') && md.includes('前端狀態，不呼叫接口'));
});

test('data need validation checks the new fields and skips backend mapping for frontend or platform data', async () => {
  const { poPlan } = await import('./fixtures/po-plan.ts');
  const { checkPo } = await import('../../skills/plan-change/scripts/plan-po.ts');
  const plan = poPlan();
  Object.assign(plan.po!.dataNeeds[0], { fields: ['M1.nope', 'M2.amount'], origin: 'cloud', apis: ['#9'], plain: '用 checkin.model 取資料' });
  const { errors } = checkPo(plan as never);
  const messages = errors.map(e => e.path + ' ' + e.message).join('\n');
  for (const text of ['欄位 M1.nope 不存在', '欄位 M2.amount 的模型不在 entities', '接口 #9 不存在', '白話說明不要寫模組名稱', 'origin']) assert.ok(messages.includes(text), text);
  const clean = poPlan();
  clean.po!.dataNeeds[1].origin = 'frontend';
  const unmapped = checkPo(clean as never).warnings.filter(w => w.code === 'backend-unmapped').map(w => w.subject);
  assert.ok(!unmapped.some(s => s?.startsWith('M2.')), 'M2 only appears in frontend data');
});
