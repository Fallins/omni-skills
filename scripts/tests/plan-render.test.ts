import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { lintPlan } from '../../skills/plan-change/scripts/lint-plan.ts';
import { uiCheck } from '../../skills/plan-change/scripts/plan-ui-check.ts';
import { checkPlan, IMAGE_MAX_WIDTH, pdfSession, renderPlan, shareRepeatedImages, webpWidth } from '../../skills/plan-change/scripts/plan.ts';
import {
  BLOCK_KINDS,
  compressCodes,
  inline,
  renderHtml,
  renderMarkdown,
  renderSharedMarkdown,
  renderWorkMarkdown,
} from '../../skills/plan-change/scripts/plan-render.ts';
import type { Plan } from '../../skills/plan-change/scripts/plan-schema.ts';
import { validatePlan } from '../../skills/plan-change/scripts/plan-schema.ts';
import { addImage, checkImages, loadManifest } from '../../skills/plan-change/scripts/plan-images.ts';
import { checkCoverage, checkQuotes, extractAtoms } from '../../skills/plan-change/scripts/plan-coverage.ts';
import { computeFinishStages } from '../../skills/plan-change/scripts/plan-graph.ts';
import { embedImage, parseFlags } from '../../skills/plan-change/scripts/plan.ts';
import { computeStages, findCycles } from '../../skills/plan-change/scripts/plan-graph.ts';
import { renderBatchFlow } from '../../skills/plan-change/scripts/plan-batch-flow.ts';

function fixtureDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'plan-render-'));
  mkdirSync(join(dir, 'img'));
  writeFileSync(join(dir, 'img', 'home.png'), 'png');
  writeFileSync(join(dir, 'guide.md'), '# guide');
  writeFileSync(join(dir, 'spec.md'), '# 規格\n\n路由與首頁可以並行。\n\n首頁要等路由的\n導覽資料，再接上首頁。\n');
  addImage(dir, { file: 'img/home.png', screen: '首頁', device: 'mobile', origin: 'figma', version: '111' });
  return dir;
}

function plan(): Plan {
  return {
    schemaVersion: 1,
    ticket: 'DEMO-1',
    title: '示範改版',
    status: '待審 · 審閱版 1',
    revision: { label: '審閱版 1', changes: '首版。' },
    guide: { label: '導讀', href: 'guide.md' },
    questions: [
      { id: 'Q1', title: '側欄去向', ask: 'PC 側欄要去哪？', who: 'PM', blocks: ['T1'], impact: 'part', resolve: [{ text: 'PM 回覆去向。' }], canDoNow: '已定的路徑。' },
      { id: 'Q2', title: '日後接入', ask: '日後接入的規格？', who: '平台', blocks: [], blocksNote: '只影響日後', impact: 'later', resolve: [{ text: '平台提供規格。' }], canDoNow: '版型。' },
    ],
    scope: { doing: [{ text: '首頁改版。' }], notDoing: [{ text: '原生 App。' }], rationale: [], sources: [{ label: '規格', href: 'https://example.com/spec' }] },
    settled: { items: [{ text: '入口依牌照決定。', mark: 'done' }], sources: [] },
    criticalPath: [{ text: '資料先到，再串首頁。', mark: 'suggest' }],
    works: [
      {
        id: 'T1',
        name: '路由',
        stars: 4,
        summary: '把玩家送到對的首頁。',
        owner: '前端導覽。',
        start: '導覽契約確定',
        parallelWith: ['T2'],
        parallelBasis: '規格寫「路由與首頁可以並行」。',
        blockedBy: ['Q1'],
        dependsOn: [],
        figure: { images: [{ src: 'img/home.png', alt: '首頁設計稿', device: 'mobile' }], missing: [{ device: 'pc', reason: 'PC 沒有這個入口' }], caption: '設計稿 11/27 版。' },
        keyPoints: [{ text: '舊網址用 replace 歸位。' }, { text: '側欄去向待確認。', mark: 'open' }],
        details: { title: '完整規則', blocks: [{ kind: 'list', items: [{ text: '四條舊路徑都導回首頁。', children: [{ text: '`/jackpot`' }] }] }, { kind: 'diagram', text: '入口\n└─ 首頁' }] },
        acceptance: ['直接開舊網址，按返回能離開。'],
        risk: '導錯會進不去首頁。',
        sources: [{ label: '路由', code: 'src/routes.tsx:10' }],
      },
      {
        id: 'T2',
        name: '首頁',
        stars: 3,
        summary: '首頁換版。',
        owner: '前端首頁。',
        start: '路由完成',
        parallelWith: [],
        parallelNote: '案例可先準備',
        blockedBy: [],
        dependsOn: [{ id: 'T1', note: '導覽資料', basis: '規格寫「首頁要等路由的導覽資料」。' }],
        keyPoints: [{ text: '各區各自判定。' }],
        acceptance: ['各區空與錯誤各自處理。'],
        risk: '區塊多。',
        sources: [],
      },
    ],
    shared: [{ title: '共享寫入', blocks: [{ kind: 'list', items: [{ text: '路由表一次只由一項工作改。' }] }] }],
    deploy: { title: '部署、相容與回退', blocks: [{ kind: 'paragraph', text: '先發資產再引用。' }] },
    baseline: { items: [{ text: '本機 `main abc123`。' }], sources: [] },
    requirements: [{ id: 'R1', name: '入口', expected: '各到正確目的地', works: ['T1'] }],
    apis: [{ id: '#2', name: '清單 API', path: '/slot/detail' }],
    coverage: { sources: ['spec.md'], omissions: [] },
  };
}

const issuesOf = (mutate: (p: Plan) => void) => {
  const dir = fixtureDir();
  const p = plan();
  mutate(p);
  return validatePlan(p, dir);
};

test('the fixture plan passes, and its markdown passes the layout lint', () => {
  assert.deepEqual(validatePlan(plan(), fixtureDir()), []);
  const lint = lintPlan(renderMarkdown(plan()), 'full', { allowIds: true });
  assert.deepEqual([...lint.errors, ...lint.warnings], []);
});

test('rendering is deterministic', () => {
  assert.equal(renderMarkdown(plan()), renderMarkdown(plan()));
  assert.equal(renderHtml(plan()), renderHtml(plan()));
});

test('custom reading guide replaces only the default directions and links to the rendered plan', () => {
  const p = plan();
  p.readingGuide = [{ title: '接手開發', text: '先找畫面與前置工作。', links: [{ label: '工作總覽', target: 'overview' }] }];
  assert.deepEqual(validatePlan(p, fixtureDir()), []);
  const html = renderHtml(p);
  const md = renderMarkdown(p, { planHref: 'demo.html' });
  for (const output of [html, md, renderHtml(p, { print: true })]) {
    assert.match(output, /接手開發/);
    assert.match(output, /先找畫面與前置工作/);
    assert.doesNotMatch(output, /PM、主管/);
    assert.match(output, /定案/);
  }
  assert.match(md, /\[工作總覽\]\(demo\.html#overview\)/);
  assert.match(html, /href="#overview">工作總覽<\/a>/);
  assert.match(renderHtml(plan()), /PM、主管/);
  assert.ok(!uiCheck(html).some(e => e.rule === 'reading-link-target'));
  p.readingGuide[0].links[0].target = 'unknown-page';
  assert.ok(uiCheck(renderHtml(p)).some(e => e.rule === 'reading-link-target'));
  p.readingGuide[0].links[0].target = 'https://example.com';
  assert.ok(validatePlan(p, fixtureDir()).some(e => e.path === 'readingGuide[0].links[0].target'));
});

test('codes are rejected in written text and diagrams; the script places them', () => {
  assert.ok(issuesOf((p) => (p.works[0].risk = '見 T2 再說。')).some((i) => i.path === 'works[0].risk' && i.message.includes('T2')));
  assert.ok(issuesOf((p) => (p.works[0].details!.blocks = [{ kind: 'diagram', text: '入口\n└─ T2 首頁' }])).some((i) => i.message.includes('T2')));
  const md = renderMarkdown(plan());
  assert.match(md.slice(md.indexOf('代號對照')), /\| T1 \| 路由 \|/);
});

test('questions and works must reference each other both ways', () => {
  assert.ok(issuesOf((p) => (p.works[0].blockedBy = [])).some((i) => i.path === 'questions[0].blocks' && i.message.includes('對得上')));
  assert.ok(issuesOf((p) => (p.works[1].blockedBy = ['Q1'])).some((i) => i.path === 'works[1].blockedBy'));
  assert.ok(issuesOf((p) => (p.questions[0].blocks = ['T9'])).some((i) => i.message.includes('沒有這項工作')));
  assert.ok(issuesOf((p) => (p.questions[1].blocksNote = undefined)).some((i) => i.path === 'questions[1].blocks'));
  assert.ok(issuesOf((p) => (p.requirements[0].works = ['T7'])).some((i) => i.path === 'requirements[0].works'));
});

test('ids must be well formed and unique', () => {
  assert.ok(issuesOf((p) => (p.works[1].id = 'T1')).some((i) => i.message.includes('重複')));
  assert.ok(issuesOf((p) => (p.works[1].id = 'task-2')).some((i) => i.message.includes('格式')));
  assert.ok(issuesOf((p) => (p.apis[0].id = 'list')).some((i) => i.path === 'apis[0].id'));
});

test('length limits, counts and the mark vocabulary are enforced', () => {
  assert.ok(issuesOf((p) => (p.works[0].start = '字'.repeat(61))).some((i) => i.path === 'works[0].start'));
  assert.ok(issuesOf((p) => (p.works[0].keyPoints = [])).some((i) => i.path === 'works[0].keyPoints'));
  assert.ok(issuesOf((p) => (p.works[0].acceptance = Array(11).fill('驗'))).some((i) => i.path === 'works[0].acceptance'));
  assert.ok(issuesOf((p) => ((p.settled.items[0] as { mark: string }).mark = 'maybe')).some((i) => i.path === 'settled.items[0].mark'));
  assert.ok(issuesOf((p) => (p.works[0].details!.blocks = [{ kind: 'list', items: [{ text: 'a', children: [{ text: 'b', children: [{ text: 'c' }] }] }] }])).some((i) => i.message.includes('一層')));
  assert.ok(issuesOf((p) => (p.works[0].details!.blocks = [{ kind: 'diagram', text: '中'.repeat(40) }])).some((i) => i.message.includes('上限 72')));
});

test('paths: images must exist next to the plan, no local absolute paths', () => {
  assert.ok(issuesOf((p) => (p.works[0].figure!.images[0].src = 'img/missing.png')).some((i) => i.message.includes('找不到')));
  assert.ok(issuesOf((p) => (p.works[0].figure!.images[0].src = 'https://cdn.example.com/a.png')).some((i) => i.message.includes('相對路徑')));
  assert.ok(issuesOf((p) => (p.works[0].risk = '見 /Users/someone/x.md')).some((i) => i.message.includes('絕對路徑')));
  assert.ok(issuesOf((p) => (p.scope.sources = [{ label: '計畫', href: '../outside.md' }])).some((i) => i.path.startsWith('scope.sources')));
  assert.ok(issuesOf((p) => (p.works[0].sources = [{ label: '程式', code: '/Users/x/src/a.ts' }])).some((i) => i.path === 'works[0].sources[0].code'));
});

test('html is paged, keeps codes as anchors, and only opens details when printing', () => {
  const html = renderHtml(plan());
  assert.match(html, /<html lang="zh-Hant" class="no-js">/);
  assert.match(html, /\.js \.page\{display:none\}\.js \.page\.active\{display:block\}/);
  assert.doesNotMatch(html, /:target/);
  assert.match(html, /<script>\(function planPager\(\)/);
  assert.doesNotMatch(renderHtml(plan(), { print: true }), /<script>/);
  for (const id of ['home', 'decisions', 'overview', 'T1', 'T2', 'shared', 'deploy', 'appendix-questions', 'appendix-codes']) assert.match(html, new RegExp(`<section class="page" id="${id}"[^>]*>`));
  assert.match(html, /<div class="question" id="Q1">/);
  assert.match(html, /<h2 data-block="name"><span class="code">T1<\/span>路由/);
  assert.match(html, /<details><summary>完整規則（\d+ 項）<\/summary>/);
  assert.match(renderHtml(plan(), { print: true }), /<details open><summary>完整規則（\d+ 項）<\/summary>/);
  assert.match(html, /<a href="#T1">路由<\/a>/);
});

test('inline markup is escaped except code, bold and links', () => {
  assert.equal(inline('<script>x</script> `a<b` **重** [規格](https://e.com/?a=1&b=2)'), '&lt;script&gt;x&lt;/script&gt; <code>a&lt;b</code> <strong>重</strong> <a href="https://e.com/?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">規格</a>');
});

test('render writes md and html next to plan.json, and refuses an invalid plan', () => {
  const dir = fixtureDir();
  const path = join(dir, 'DEMO-1-plan.json');
  writeFileSync(path, JSON.stringify(plan()));
  assert.deepEqual(checkPlan(path), { ok: true, errors: [], warnings: [], coverageTotal: 0 });
  const result = renderPlan(path);
  assert.equal(result.ok, true);
  assert.deepEqual(result.files, [join(dir, 'DEMO-1-plan.md'), join(dir, 'DEMO-1-plan.html')]);
  assert.match(readFileSync(result.files[1], 'utf8'), /<!doctype html>/);
  const bad = plan();
  bad.works[0].risk = '見 T2。';
  const badPath = join(dir, 'bad.json');
  writeFileSync(badPath, JSON.stringify(bad));
  const refused = renderPlan(badPath);
  assert.equal(refused.ok, false);
  assert.ok(!existsSync(join(dir, 'bad.html')));
});

test('the pdf browser session is named per output path', () => {
  const a = pdfSession('/work/sub1/tmp/po-plan/IN-1/IN-1-plan');
  assert.match(a, /^plan-pdf-[0-9a-f]{8}$/);
  assert.equal(pdfSession('/work/sub1/tmp/po-plan/IN-1/IN-1-plan'), a);
  assert.notEqual(pdfSession('/work/sub3/tmp/po-plan/IN-1/IN-1-plan'), a);
});

test('pdf goes through a print version that is removed afterwards', () => {
  const dir = fixtureDir();
  const path = join(dir, 'DEMO-1-plan.json');
  writeFileSync(path, JSON.stringify(plan()));
  const calls: string[][] = [];
  const result = renderPlan(path, { pdf: true, browser: (args) => void calls.push(args) });
  assert.equal(result.ok, true);
  assert.deepEqual(calls.map((c) => c[0]), ['open', 'wait', 'pdf', 'close']);
  assert.match(calls[0][1], /DEMO-1-plan\.print\.html$/);
  assert.equal(calls[2][1], join(dir, 'DEMO-1-plan.pdf'));
  assert.ok(!existsSync(join(dir, 'DEMO-1-plan.print.html')));
});

test('render never overwrites a file it did not generate', () => {
  const dir = fixtureDir();
  const path = join(dir, 'DEMO-1-plan.json');
  writeFileSync(path, JSON.stringify(plan()));
  writeFileSync(join(dir, 'DEMO-1-plan.md'), '# 人寫的計畫\n');
  const refused = renderPlan(path);
  assert.equal(refused.ok, false);
  assert.match(refused.errors[0].message, /不是 plan.ts 產生的/);
  assert.equal(readFileSync(join(dir, 'DEMO-1-plan.md'), 'utf8'), '# 人寫的計畫\n');
  assert.ok(!existsSync(join(dir, 'DEMO-1-plan.html')));
});

test('render can regenerate its own output', () => {
  const dir = fixtureDir();
  const path = join(dir, 'DEMO-1-plan.json');
  writeFileSync(path, JSON.stringify(plan()));
  assert.equal(renderPlan(path).ok, true);
  assert.equal(renderPlan(path).ok, true);
  assert.equal(renderPlan(path, { pdf: true, browser: () => undefined }).ok, true);
});

test('a pdf with the same name but no generated html next to it is not overwritten', () => {
  const dir = fixtureDir();
  const path = join(dir, 'DEMO-1-plan.json');
  writeFileSync(path, JSON.stringify(plan()));
  writeFileSync(join(dir, 'DEMO-1-plan.pdf'), 'someone else');
  const result = renderPlan(path, { pdf: true, browser: () => undefined });
  assert.equal(result.ok, false);
  assert.equal(readFileSync(join(dir, 'DEMO-1-plan.pdf'), 'utf8'), 'someone else');
});

test('notes must not repeat the short start or parallel text', () => {
  assert.ok(issuesOf((p) => (p.works[0].startNote = '導覽契約確定後，先做已定路徑。')).some((i) => i.path === 'works[0].startNote'));
  assert.deepEqual(issuesOf((p) => (p.works[0].startNote = '先做已定的路徑。')), []);
});

test('the html embeds images so a single file shows them anywhere', () => {
  const dir = fixtureDir();
  const path = join(dir, 'DEMO-1-plan.json');
  writeFileSync(path, JSON.stringify(plan()));
  const result = renderPlan(path);
  const html = readFileSync(result.files[1], 'utf8');
  assert.match(html, /<img src="data:image\/png;base64,cG5n"/);
  assert.doesNotMatch(html, /src="img\/home\.png"/);
  assert.match(readFileSync(result.files[0], 'utf8'), /<img src="img\/home\.png"/);
});

test('dependencies must point at real works, not at themselves, and not form a cycle', () => {
  assert.ok(issuesOf((p) => (p.works[1].dependsOn = [{ id: 'T9', note: '資料' }])).some((i) => i.message.includes('沒有這項工作')));
  assert.ok(issuesOf((p) => (p.works[1].dependsOn = [{ id: 'T2', note: '自己' }])).some((i) => i.message.includes('不能等自己')));
  assert.ok(issuesOf((p) => (p.works[0].dependsOn = [{ id: 'T2', note: '首頁', later: true }])).some((i) => i.message.includes('繞成一圈')));
  assert.ok(issuesOf((p) => (p.works[1].dependsOn = [{ id: 'T1', note: '字'.repeat(17) }])).some((i) => i.path === 'works[1].dependsOn[0].note'));
  assert.ok(issuesOf((p) => delete (p.works[1] as { dependsOn?: unknown }).dependsOn).some((i) => i.path === 'works[1].dependsOn'));
});

test('batches come from start-blocking dependencies only', () => {
  const nodes = [
    { id: 'T1', name: '資料', stars: 3, dependsOn: [] },
    { id: 'T2', name: '路由', stars: 3, dependsOn: [{ id: 'T1', note: '導覽' }] },
    { id: 'T3', name: '首頁', stars: 3, dependsOn: [{ id: 'T2', note: '入口' }, { id: 'T4', note: '素材', later: true }] },
    { id: 'T4', name: '素材', stars: 2, dependsOn: [{ id: 'T3', note: '版位', later: true }] },
  ];
  assert.deepEqual(Object.fromEntries(computeStages(nodes)), { T1: 1, T2: 2, T3: 3, T4: 1 });
  assert.deepEqual(findCycles(nodes), [['T3', 'T4', 'T3']]);
  assert.deepEqual(findCycles(nodes.slice(0, 3).map((n) => ({ ...n, dependsOn: n.dependsOn.filter((d) => d.id !== 'T4') }))), []);
});

test('the batch flow is drawn by the script with one row per batch and dependency tags on cards', () => {
  const nodes = () => [
    { id: 'T1', name: '資料接入', stars: 5 as const, dependsOn: [] },
    { id: 'T2', name: '路由', stars: 4 as const, dependsOn: [{ id: 'T1', note: '導覽資料' }] },
    { id: 'T3', name: '首頁', stars: 4 as const, dependsOn: [{ id: 'T1', note: '清單' }, { id: 'T2', note: '入口', later: true }] },
  ];
  const html = renderBatchFlow(nodes(), { id: 'f', stars: true });
  assert.equal(html, renderBatchFlow(nodes(), { id: 'f', stars: true }));
  assert.match(html, /<a class="bf-card s2" href="#T2" data-id="T2"/);
  assert.match(html, /<span class="bf-chip hard" title="資料接入：導覽資料">等 T1<\/span>/);
  assert.match(html, /<span class="bf-chip later" title="路由：入口">串接 T2<\/span>/);
  assert.match(html, /<b>第 1 批<\/b><span>1 張<\/span><span>不用等其他工作，可以馬上開工<\/span>/);
  assert.match(html, /<b>第 2 批<\/b><span>2 張<\/span><span>要等前面交付：<code>T1<\/code>/);
  assert.match(html, /<aside class="bf-panel idle"/);
  assert.doesNotMatch(html, /<svg/);
});
test('the question appendix and bookmark remain available when every question is resolved', () => {
  const input = plan();
  input.questions = [];
  input.settled.items.push({
    closedQuestion: 'Q1',
    closedQuestionDetails: {
      title: '側欄入口',
      ask: '側欄要去哪裡？',
      works: ['T1'],
      evidence: [{ label: '確認紀錄', href: 'guide.md' }],
    },
    mark: 'done',
    text: '側欄開啟大廳。',
  });
  for (const output of [renderHtml(input), renderMarkdown(input)]) {
    assert.equal((output.match(/id="Q1"/g) ?? []).length, 1);
    assert.match(output, /id="resolved-questions"/);
    assert.match(output, /已解決（1 題）/);
    assert.match(output, /原問題[\s\S]*側欄要去哪裡？[\s\S]*最終決議[\s\S]*側欄開啟大廳。/);
    assert.match(output, /確認紀錄/);
  }
});

test('codes are shown in tables and headings by the script', () => {
  const md = renderMarkdown(plan());
  assert.match(md, /\| 問題 \| 問誰 \| 卡住哪些工作 \|/);
  assert.match(md, /\| Q1：PC 側欄要去哪？（擋局部） \| PM \|/);
  assert.match(md, /\| T2 \| 首頁 \| ★★★ \| ② \| ② \| T1 \| 案例可先準備 \|/);
  assert.match(md, /\| T1 \| 路由 \| ★★★★ \| ① \| ① \| — \| 首頁 \(T2\) \|/);
  assert.match(md, /### T1 路由 ★★★★/);
  assert.match(md, /- 要等：T1 路由（導覽資料）/);
  assert.match(md, /\| ★★★★★ \| 跨流程，而且協調或回歸成本高 \|/);
  const html = renderHtml(plan());
  assert.match(html, /<th>問題<button[^>]*data-ui="help">![\s\S]*?<\/dialog><\/th><th>問誰<\/th>/);
  assert.match(html, /<span class="qid">Q1：<\/span>PC 側欄要去哪？/);
  assert.match(html, /<td[^>]*class="batch s1">①<\/td>/);
  assert.match(html, /首頁 <a href="#T2" class="ref">\(T2\)<\/a>/);
  assert.match(html, /<h2 data-block="name"><span class="code">T1<\/span>路由/);
  assert.match(html, /<h3><span class="code">Q1<\/span>側欄去向/);
  assert.match(html, /<div class="bf" id="overview-flow" data-bf>[\s\S]*?<span class="bf-stars" aria-label="4 星">★★★★<\/span>/);
});

test('long dependency lists collapse into code ranges', () => {
  assert.deepEqual(compressCodes(['T5', 'T2', 'T3', 'T4', 'T9', 'T11', 'T10']), ['T2–T5', 'T9–T11']);
  assert.deepEqual(compressCodes(['T1', 'T3']), ['T1', 'T3']);
  assert.deepEqual(compressCodes(['T1', 'T2']), ['T1、T2']);
});

test('a dependency note already in the work name is not repeated in brackets', () => {
  const p = plan();
  const md = (note: string) => { p.works[1].dependsOn = [{ ...p.works[1].dependsOn[0], note }]; return renderMarkdown(p); };
  assert.match(md('導覽資料'), new RegExp('T1 路由（導覽資料）'));
  assert.ok(!md('路由').includes('T1 路由（路由）'));
  assert.match(md('路由'), new RegExp('要等：T1 路由(?!（)'));
});

test('cards list every dependency and batch headings name what earlier batches deliver', () => {
  const nodes = [
    { id: 'T1', name: '資料', stars: 3 as const, dependsOn: [] },
    { id: 'T2', name: '外框', stars: 3 as const, dependsOn: [{ id: 'T1', note: '清單' }] },
    { id: 'T3', name: '推荐', stars: 3 as const, dependsOn: [{ id: 'T1', note: '清單' }, { id: 'T2', note: '參數' }] },
    { id: 'T4', name: 'A', stars: 1 as const, dependsOn: [] },
    { id: 'T5', name: 'B', stars: 1 as const, dependsOn: [] },
    { id: 'T6', name: '整合', stars: 5 as const, dependsOn: ['T1', 'T2', 'T3', 'T4', 'T5'].map((id) => ({ id, note: '完成' })) },
  ];
  const html = renderBatchFlow(nodes, { id: 'f', stars: false });
  const t6 = html.slice(html.indexOf('data-id="T6"'), html.indexOf('</a>', html.indexOf('data-id="T6"')));
  assert.deepEqual([...t6.matchAll(/>等 (T\d)</g)].map((m) => m[1]), ['T1', 'T2', 'T3', 'T4', 'T5']);
  assert.match(html, /<b>第 4 批<\/b><span>1 張<\/span><span>要等前面交付：<code>T1、T2、T3、T4、T5<\/code>/);
  assert.doesNotMatch(html, /bf-stars/);
});
test('figures on work cards must cover mobile and pc, by an image or a stated reason', () => {
  assert.ok(issuesOf((p) => (p.works[0].figure!.missing = [])).some((i) => i.message.includes('缺少 pc')));
  assert.ok(issuesOf((p) => ((p.works[0].figure!.images[0] as { device: string }).device = 'watch')).some((i) => i.path.endsWith('.device')));
  assert.deepEqual(issuesOf((p) => (p.shared[0].figure = { images: [{ src: 'img/home.png', alt: '平板', device: 'tablet' }], caption: '平板。' })), []);
});

test('parallel works are codes that must exist; a note is needed when there are none', () => {
  assert.ok(issuesOf((p) => (p.works[0].parallelWith = ['T9'])).some((i) => i.message.includes('沒有這項工作')));
  assert.ok(issuesOf((p) => (p.works[0].parallelWith = ['T1'])).some((i) => i.message.includes('不能和自己')));
  assert.ok(issuesOf((p) => (p.works[1].parallelNote = undefined)).some((i) => i.path === 'works[1].parallelWith'));
});

test('workGroups adds sub-headings under the work cards in the table of contents', () => {
  const p = plan();
  const ids = p.works.map((w) => w.id);
  p.workGroups = [{ name: '1 導航', works: ids.slice(0, 1) }, { name: '2 資料', works: ids.slice(1) }];
  assert.deepEqual(validatePlan(p, fixtureDir()), []);
  const toc = renderHtml(p).split('<aside class="toc" id="plan-toc">')[1].split('</aside>')[0];
  const work = toc.split('<h5>工作卡</h5>')[1].split('<h5>')[0];
  assert.match(work, new RegExp('^<h6>1 導航</h6><a href="#' + ids[0] + '"'));
  assert.equal(work.match(/<h6>/g)?.length, 2);
  p.workGroups = [{ name: '1 導航', works: [ids[0], ids[0]] }];
  const errors = validatePlan(p, fixtureDir()).map((e) => e.path + ' ' + e.message).join('\n');
  assert.match(errors, /重複分組/);
  assert.match(errors, /沒有分組的工作卡/);
});

const GROUP_DOC = `<!doctype html><html><head><style>
:root{--ink:#123456} body{margin:0;color:var(--ink)} .page{padding:36px 44px;background:#fff}
h2{font-size:26px} @media(max-width:680px){.page{padding:18px 14px}} @media print{body{background:#fff}}
</style></head><body><nav class="toc"><a href="#g-one">一</a></nav>
<section class="page" id="g-one"><h2>導讀一</h2><p>原文<a href="#g-two">下一節</a><a href="#overview">工作總覽</a></p><img src="data:image/png;base64,AAAA" alt="圖"></section>
<section class="page" id="g-two"><h2>導讀二</h2></section>
<script>document.getElementById('g-two').dataset.ran='1'</script><script src="x.js"></script></body></html>`;

test('a work group page embeds a standalone HTML document and makes the group heading a link', () => {
  const dir = fixtureDir();
  writeFileSync(join(dir, 'guide.html'), GROUP_DOC);
  const p = plan();
  const ids = p.works.map((w) => w.id);
  p.workGroups = [{ name: '1 導航', works: ids.slice(0, 1), page: { id: 'domain-1', file: 'guide.html' } }, { name: '2 資料', works: ids.slice(1) }];
  assert.deepEqual(validatePlan(p, fixtureDir()).map((e) => e.path), ['workGroups[0].page.file']);
  assert.deepEqual(validatePlan(p, dir), []);
  const html = renderHtml(p, { embeds: { 'guide.html': GROUP_DOC } });
  const toc = html.split('<aside class="toc" id="plan-toc">')[1].split('</aside>')[0].split('<h5>工作卡</h5>')[1].split('<h5>')[0];
  assert.match(toc, new RegExp('^<a href="#domain-1" class="toc-sub"><span>1 導航</span></a><a href="#' + ids[0] + '"'));
  assert.equal(toc.match(/<h6>/g)?.length, 1, '沒有分組頁的分組仍是純文字小標');
  const page = html.split('<section class="page" id="domain-1"')[1].split('</nav></section>')[0];
  assert.match(page, /^ data-page="domain-1"><h2>1 導航<\/h2><div class="plan-embed" data-plan-embed><template shadowrootmode="open"><style>/);
  assert.match(page, /:host\{--ink:#123456\}/);
  assert.match(page, /:host\{margin:0;color:var\(--ink\)\}/);
  assert.match(page, /@container \(max-width:680px\)\{\.page\{padding:18px 14px\}\}/);
  assert.match(page, /@media print\{:host\{background:#fff\}\}/);
  assert.match(page, /<section class="page" id="g-one"><h2>導讀一<\/h2>/);
  assert.match(page, /<div data-embed-root><nav class="toc">/, 'body 原樣保留');
  assert.doesNotMatch(page, /x\.js/);
  assert.match(page, /<script type="application\/json" data-embed-scripts>\["document\.getElementById\('g-two'\)\.dataset\.ran='1'"\]<\/script>/);
  // 分組頁在該組第一張卡前；上一頁、下一頁照目錄
  const order = [...html.matchAll(/<section class="page" id="([^"]+)" data-page=/g)].map((m) => m[1]);
  assert.equal(order[order.indexOf('domain-1') + 1], ids[0]);
  assert.match(page, new RegExp('<nav class="pager"><span><a href="#' + order[order.indexOf('domain-1') - 1] + '">.*<a href="#' + ids[0] + '">'));
  assert.match(html, /\(function bindEmbeds\(\)/);
  // 嵌入內容的樣式與頁面不受計畫書排版檢查
  assert.deepEqual(uiCheck(html).filter((e) => e.page === 'domain-1' || /#123456|36px/.test(e.text)), []);
  const printed = renderHtml(p, { print: true, embeds: { 'guide.html': GROUP_DOC } });
  assert.match(printed, /id="domain-1"/);
  assert.doesNotMatch(printed, /data-embed-scripts|bindEmbeds/);
  assert.deepEqual(uiCheck(printed, { print: true }).filter((e) => e.page === 'domain-1' || /#123456|36px/.test(e.text)), []);
  // 沒給檔案內容（例如編輯器預覽）時不產生分組頁
  assert.doesNotMatch(renderHtml(p), /id="domain-1"|toc-sub/);
  p.workGroups[0].page = { id: 'Domain 1', file: '../guide.html' };
  assert.deepEqual(validatePlan(p, dir).map((e) => e.path), ['workGroups[0].page.id', 'workGroups[0].page.file']);
  p.workGroups[0].page = { id: 'overview', file: 'guide.html' };
  assert.throws(() => renderHtml(p, { embeds: { 'guide.html': GROUP_DOC } }), /頁面 id 重複：overview/);
});

test('a work card reading layer goes on top and the generated card folds below it', () => {
  const dir = fixtureDir();
  const layer = '<html><head><style>.side{display:grid;grid-template-columns:1fr 1fr}@media(max-width:680px){.side{grid-template-columns:1fr}}</style></head><body><section class="page"><h2>重點</h2><div class="side"><figure></figure><div>文</div></div><details class="code"><summary>程式</summary><pre><code>a&lt;b</code></pre></details></section></body></html>';
  mkdirSync(join(dir, 'cards'));
  writeFileSync(join(dir, 'cards', 'T1.html'), layer);
  const p = plan();
  const [first, second] = p.works.map((w) => w.id);
  p.works[0].reading = { file: 'cards/T1.html' };
  assert.deepEqual(validatePlan(p, fixtureDir()).map((e) => e.path), ['works[0].reading.file']);
  assert.deepEqual(validatePlan(p, dir), []);
  const page = (html: string, id: string) => html.split('<section class="page" id="' + id + '" data-page="work"')[1].split('<nav class="pager">')[0];
  const before = renderHtml(plan());
  const html = renderHtml(p, { embeds: { 'cards/T1.html': layer } });
  const card = page(html, first);
  assert.match(card, /^ data-work-index|^><h2 data-block="name">/);
  assert.match(card, /<\/h2><div class="work-reading"><div class="plan-embed" data-plan-embed><template shadowrootmode="open">/);
  assert.match(card, /@container \(max-width:680px\)\{\.side\{grid-template-columns:1fr\}\}/);
  assert.match(card, /<details class="original-card" data-original-card><summary>原卡：完整欄位與程式證據<\/summary>/);
  const original = card.split('<details class="original-card" data-original-card><summary>原卡：完整欄位與程式證據</summary>')[1];
  assert.equal(original.replace(/<\/details>$/, ''), page(before, first).split('</h2>').slice(1).join('</h2>'), '原卡內容不變');
  assert.equal(page(html, second), page(before, second), '沒有閱讀層的卡維持原樣');
  assert.deepEqual(uiCheck(html).filter((e) => e.page === first), []);
  const printed = renderHtml(p, { print: true, embeds: { 'cards/T1.html': layer } });
  assert.match(html, /<\/aside><button type="button" class="toc-toggle"[^>]*aria-controls="plan-toc" aria-expanded="true" aria-label="收合目錄"/);
  assert.doesNotMatch(printed, /<button[^>]*toc-toggle/, '列印版沒有目錄，也不放收合鈕');
  assert.match(printed, /<details class="original-card" data-original-card open>/);
  assert.deepEqual(uiCheck(printed, { print: true }).filter((e) => e.page === first), []);
  assert.doesNotMatch(renderHtml(p), /original-card/);
});

test('images inside an embedded card page bring the lightbox with them', () => {
  const p = plan();
  for (const w of p.works) delete w.figure;
  p.works[0].reading = { file: 'cards/T1.html' };
  const withImage = (body: string) => renderHtml(p, { embeds: { 'cards/T1.html': '<html><body>' + body + '</body></html>' } });
  const bare = (html: string) => /<dialog id="reader-gallery"/.test(html);
  assert.ok(bare(withImage('<figure><img src="a.png" alt="圖"></figure>')));
  assert.ok(bare(withImage('<div style="background-image:url(a.png)"></div>')), '用背景圖裁切的圖也能放大');
});

test('reading.omit hides the replaced original-card blocks in HTML only', () => {
  const dir = fixtureDir();
  const layer = '<html><body><section class="page"><h2>閱讀層</h2></section></body></html>';
  mkdirSync(join(dir, 'cards'));
  writeFileSync(join(dir, 'cards', 'T1.html'), layer);
  const p = plan();
  const first = p.works[0].id;
  const page = (html: string) => html.split('<section class="page" id="' + first + '" data-page="work"')[1].split('<nav class="pager">')[0];
  p.works[0].reading = { file: 'cards/T1.html' };
  assert.match(page(renderHtml(p, { embeds: { 'cards/T1.html': layer } })), /<h3>重點<\/h3>/);
  p.works[0].reading = { file: 'cards/T1.html', omit: ['keyPoints'] };
  assert.deepEqual(validatePlan(p, dir), []);
  assert.doesNotMatch(page(renderHtml(p, { embeds: { 'cards/T1.html': layer } })), /<h3>重點<\/h3>/);
  assert.match(page(renderHtml(p)), /<h3>重點<\/h3>/, '沒有閱讀層內容時不省略');
  assert.ok(renderMarkdown(p).includes('**重點**'), 'Markdown 保留完整原卡');
  for (const omit of [[], ['keyPoints', 'keyPoints'], ['risk']]) {
    p.works[0].reading = { file: 'cards/T1.html', omit } as never;
    assert.deepEqual(validatePlan(p, dir).map((e) => e.path), ['works[0].reading.omit']);
  }
});

test('render reads group page files and shares repeated images inside embedded pages too', () => {
  const dir = fixtureDir();
  const img = '<img src="data:image/png;base64,' + 'A'.repeat(40) + '" alt="x">';
  writeFileSync(join(dir, 'guide.html'), '<html><body><section id="a">' + img + img + '</section></body></html>');
  const p = plan();
  p.workGroups = [{ name: '全部', works: p.works.map((w) => w.id), page: { id: 'all-guide', file: 'guide.html' } }];
  const path = join(dir, 'DEMO-1-plan.json');
  writeFileSync(path, JSON.stringify(p));
  const result = renderPlan(path, { compress: null });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const html = readFileSync(join(dir, 'DEMO-1-plan.html'), 'utf8');
  assert.equal(html.match(/<img data-plan-img="0"/g)?.length, 2);
  assert.match(html, /querySelectorAll\('\[data-plan-embed\]'\),h=>h\.shadowRoot/);
});

test('flow overview keeps the graph visible and puts all five levels after the diagram tips', () => {
  const p = plan();
  p.overviewMode = 'flow';
  assert.deepEqual(validatePlan(p, fixtureDir()), []);
  const page = (print: boolean) => renderHtml(p, { print }).split('id="overview" data-page="overview"')[1].split('<section class="page"')[0];
  const html = page(false);
  assert.doesNotMatch(html, /<details|<table class="overview"/);
  assert.equal(html.match(/class="bf-card /g)?.length, p.works.length);
  assert.match(html, /<h3>分批流程圖[^<]+<button[^>]+aria-controls="overview-flow-help"/);
  const help = html.split('<dialog id="overview-flow-help"')[1].split('</dialog>')[0];
  assert.match(help, /由上往下分批[\s\S]*<\/ul><h4>星級怎麼算（5 級）<\/h4>/);
  assert.equal(help.match(/<td class="stars">/g)?.length, 5);
  assert.equal(html.match(/星級怎麼算/g)?.length, 1);
  const printed = page(true);
  assert.match(printed, /id="overview-flow"[\s\S]*星級怎麼算/);
  assert.doesNotMatch(printed, /<dialog|<table class="overview"/);
  const md = renderMarkdown(p, { planHref: 'demo.html' });
  assert.match(md, /\[開啟分批流程圖\]\(demo\.html#overview\)/);
  assert.doesNotMatch(md, /\| 代號 \| 工作 \| 難度/);
});

test('tooltips, the collapsed star table and the gallery are rendered', () => {
  const html = renderHtml(plan());
  assert.match(html, /<th class="nowrap">批次<button[^>]*data-ui="help">!<\/button>/);
  assert.match(html, /<details class="stars-box"><summary>星級怎麼算（5 級）<\/summary>/);
  assert.match(html, /<figure class="gallery"><button type="button" class="shot" data-i="0" data-ui="thumbnail">/);
  assert.match(html, /<div class="shot missing"><span class="dev">PC<\/span>沒有設計稿：PC 沒有這個入口<\/div>/);
  const printed = renderHtml(plan(), { print: true });
  assert.match(printed, /<div class="field-guide">/);
  assert.match(printed, /<details class="stars-box" open>/);
  assert.match(html, /\.lightbox\{position:fixed/);
  assert.match(html, /const openBox = /);
  assert.doesNotMatch(html, /要拍板的事/);
});

test('dependency notes go to the side panel data, and printing leaves out the panel', () => {
  const nodes = [
    { id: 'T1', name: '資料接入', stars: 5 as const, dependsOn: [] },
    { id: 'T2', name: '路由', stars: 4 as const, dependsOn: [{ id: 'T1', note: '導覽資料', part: true }] },
  ];
  const html = renderBatchFlow(nodes, { id: 'f', stars: true });
  const data = JSON.parse(html.match(/<script type="application\/json" class="bf-data">([\s\S]*?)<\/script>/)![1]);
  assert.deepEqual(data.works[1].deps, [{ id: 'T1', kind: 'part', note: '導覽資料' }]);
  assert.match(html, /<span class="bf-chip part" title="資料接入：導覽資料">等 T1 部分<\/span>/);
  const printed = renderBatchFlow(nodes, { id: 'f', stars: true, print: true });
  assert.doesNotMatch(printed, /bf-panel|bf-data|data-bf/);
  assert.match(printed, /等 T1 部分/);
});
test('batch numbers remain identifiable with the shared text color', () => {
  const chain = Array.from({ length: 7 }, (_, i) => ({ id: `T${i + 1}`, name: `工作${i + 1}`, stars: 1 as const, dependsOn: i ? [{ id: `T${i}`, note: '前一項' }] : [] }));
  const html = renderBatchFlow(chain, { id: 'f', stars: true });
  for (let i = 1; i <= 5; i += 1) assert.match(html, new RegExp(`<a class="bf-card s${i}" href="#T${i}"`));
  assert.match(html, /<a class="bf-card " href="#T6"/);
  assert.match(html, /<section class="bf-batch s1" data-stage="1">/);
  const page = renderHtml(plan());
  assert.match(page, /--sc:var\(--muted\)/);
  assert.match(page, /\.bf \.s1\{--c:var\(--stage-1\)\}/);
  assert.match(page, /<td[^>]*class="batch s1">①<\/td>/);
});
test('questions use four impact levels, shown as tags and counted in the intro', () => {
  assert.ok(issuesOf((p) => ((p.questions[0] as { impact: string }).impact = 'maybe')).some((i) => i.path === 'questions[0].impact'));
  const md = renderMarkdown(plan());
  assert.match(md, /共 2 題：擋局部 1 題、不擋本版 1 題。/);
  assert.match(md, /- 卡住的問題\n  - <a href="#Q1">側欄去向<\/a>（擋局部）/);
  const html = renderHtml(plan());
  assert.match(html, /<span class="tag imp-part">擋局部<\/span>/);
  assert.match(html, /<li>擋驗收：規則已定、可以做完，只有正式聯測或驗收要等真實資料或環境。<\/li>/);
  assert.match(html, /<li>擋局部：[^<]*實作規則還沒定[^<]*<\/li>/);
});

test('with no open questions the decisions page says so and the tracking appendix is left out', () => {
  const p = plan();
  p.questions = [];
  for (const w of p.works) w.blockedBy = [];
  assert.deepEqual(validatePlan(p, fixtureDir()), []);
  const md = renderMarkdown(p);
  assert.match(md, /## 1\. 決策頁\n\n目前沒有待確認問題。\n/);
  assert.doesNotMatch(md, /共 0 題|\| 問題 \| 問誰 \||待確認追蹤/);
  assert.match(md, /## 附錄 B　/);
  const lint = lintPlan(md, 'full', { allowIds: true });
  assert.deepEqual([...lint.errors, ...lint.warnings], []);
  const html = renderHtml(p);
  assert.match(html, /<p data-block="counts">目前沒有待確認問題。<\/p>/);
  assert.doesNotMatch(html, /<table class="questions">|appendix-questions|待確認追蹤/);
});

test('dependencies and parallel work need a basis, shown next to them', () => {
  assert.ok(issuesOf((p) => delete p.works[1].dependsOn[0].basis).some((i) => i.path === 'works[1].dependsOn[0].basis'));
  assert.ok(issuesOf((p) => delete p.works[0].parallelBasis).some((i) => i.path === 'works[0].parallelBasis'));
  const md = renderMarkdown(plan());
  assert.match(md, /  - 依據（T1 路由）：規格寫「首頁要等路由的導覽資料」。/);
  assert.match(md, /  - 依據：規格寫「路由與首頁可以並行」。/);
  assert.match(renderHtml(plan()), /<dt>要等<button[^>]*data-ui="help">!<\/button>[\s\S]*?<\/header><div class="ui-help-body"><ul><li><b>T1 路由<\/b>：規格寫「首頁要等路由的導覽資料」。/);
});

test('the earliest finishing batch counts dependencies needed only for wiring', () => {
  const nodes = [
    { id: 'T1', name: '資料', stars: 3, dependsOn: [] },
    { id: 'T2', name: '獎池', stars: 3, dependsOn: [{ id: 'T1', note: '格式' }] },
    { id: 'T3', name: '首頁', stars: 3, dependsOn: [{ id: 'T1', note: '清單' }, { id: 'T2', note: '獎池', later: true }] },
    { id: 'T4', name: '整合', stars: 5, dependsOn: [{ id: 'T3', note: '完成', later: true }] },
  ];
  assert.deepEqual(Object.fromEntries(computeFinishStages(nodes)), { T1: 1, T2: 2, T3: 3, T4: 4 });
  assert.match(renderBatchFlow(nodes, { id: 'f', stars: true }), /data-id="T4"[^>]*>[\s\S]*?<span class="bf-stars" aria-label="5 星">★★★★★<\/span><span class="bf-done">完成④<\/span>/);
});

test('coverage: every checkable fragment of the source is in the plan or explained', () => {
  const dir = fixtureDir();
  writeFileSync(join(dir, 'old.md'), '舊計畫：用 `limit=9` 取前 9 名，門檻 96%，「依牌照進站」。\n```text\n「圖裡的字」\n```\n');
  assert.deepEqual(extractAtoms('a `x` 「y」 [z](https://e.com) 96% 500ms 2.1 節'), ['x', 'y', 'https://e.com', '96%', '500ms']);
  const p = plan();
  p.coverage = { sources: ['old.md'], omissions: [] };
  const md = renderMarkdown(p);
  const result = checkCoverage(p, dir, md);
  assert.equal(result.total, 3);
  assert.deepEqual(result.errors.map((e) => e.message.match(/「(.+?)」/)?.[1]), ['limit=9', '96%', '依牌照進站']);
  p.coverage.omissions = [
    { item: 'limit=9', reason: '屬實作細節，留在原計畫' },
    { item: '96%', reason: '熱冷門檻在規格' },
    { item: '依牌照進站', reason: '已改寫成牌照分流' },
    { item: '不存在的片段', reason: '測試' },
  ];
  const explained = checkCoverage(p, dir, md);
  assert.deepEqual(explained.errors, []);
  assert.ok(explained.warnings.some((w) => w.message.includes('不是原始資料裡的片段')));
  assert.ok(issuesOf((q) => (q.coverage = { sources: ['missing.md'], omissions: [] })).some((i) => i.path.startsWith('coverage.sources')));
  assert.ok(issuesOf((q) => (q.coverage = { sources: ['guide.md'], omissions: [{ item: 'x', reason: '' }] })).some((i) => i.path === 'coverage.omissions[0].reason'));
});

test('images must be registered, match their device and not change after registration', () => {
  const dir = fixtureDir();
  const manifest = loadManifest(dir);
  assert.deepEqual(checkImages(plan(), dir, manifest).errors, []);
  assert.ok(checkImages(plan(), dir, []).errors.some((e) => e.message.includes('沒有登記')));
  const wrongDevice = plan();
  wrongDevice.works[0].figure!.images[0].device = 'pc';
  assert.ok(checkImages(wrongDevice, dir, manifest).errors.some((e) => e.message.includes('登記的是 mobile')));
  writeFileSync(join(dir, 'img', 'home.png'), 'changed');
  assert.ok(checkImages(plan(), dir, manifest).errors.some((e) => e.message.includes('內容不同')));
  assert.throws(() => addImage(dir, { file: '/abs.png', screen: 'x', device: 'pc', origin: 'figma', version: '1' }), /相對路徑/);
  assert.throws(() => addImage(dir, { file: 'img/home.png', screen: 'x', device: 'pc', origin: 'web' as never, version: '1' }), /--origin/);
});

test('mixed figma versions and images reused across cards are warned, and versions are added to captions', () => {
  const dir = fixtureDir();
  writeFileSync(join(dir, 'img', 'pc.png'), 'pc');
  writeFileSync(join(dir, 'img', 'm2.png'), 'm2');
  addImage(dir, { file: 'img/pc.png', screen: '首頁', device: 'pc', origin: 'figma', version: '222' });
  addImage(dir, { file: 'img/m2.png', screen: '首頁', device: 'mobile', origin: 'figma', version: '999' });
  const p = plan();
  p.works[0].figure = { images: [{ src: 'img/home.png', alt: '首頁', device: 'mobile' }, { src: 'img/pc.png', alt: '首頁', device: 'pc' }], caption: '首頁設計稿。' };
  p.works[1].figure = { images: [{ src: 'img/m2.png', alt: '首頁', device: 'mobile' }, { src: 'img/pc.png', alt: '首頁', device: 'pc' }], caption: '首頁設計稿。' };
  const { warnings } = checkImages(p, dir, loadManifest(dir));
  assert.ok(warnings.some((w) => w.message.includes('img/pc.png') && w.message.includes('T1、T2')));
  assert.ok(warnings.some((w) => w.message.includes('行動版的 Figma 設計稿版本不一致') && w.message.includes('111') && w.message.includes('999')));
  assert.match(renderMarkdown(p, { manifest: loadManifest(dir) }), /版本：行動版：Figma 111；PC：Figma 222/);
});

test('warnings do not block rendering', () => {
  const dir = fixtureDir();
  const p = plan();
  p.works[1].figure = { images: [{ src: 'img/home.png', alt: '首頁', device: 'mobile' }], missing: [{ device: 'pc', reason: '沒有 PC 版' }], caption: '同一張圖。' };
  const path = join(dir, 'DEMO-1-plan.json');
  writeFileSync(path, JSON.stringify(p));
  const result = renderPlan(path);
  assert.equal(result.ok, true);
  assert.ok(result.warnings.some((w) => w.message.includes('多張工作卡')));
  assert.equal(result.files.length, 2);
});

test('flag parsing for image add', () => {
  assert.deepEqual(parseFlags(['--file', 'a.png', '--device', 'pc']), { file: 'a.png', device: 'pc' });
});

test('waiting for part of another work starts in the next batch but does not delay finishing', () => {
  const nodes = [
    { id: 'T1', name: '資料', stars: 3, dependsOn: [] },
    { id: 'T2', name: '外框', stars: 3, dependsOn: [{ id: 'T1', note: '清單' }] },
    { id: 'T3', name: '推薦', stars: 3, dependsOn: [{ id: 'T1', note: '清單' }, { id: 'T2', note: '外框參數', part: true }] },
  ];
  assert.deepEqual(Object.fromEntries(computeStages(nodes)), { T1: 1, T2: 2, T3: 3 });
  assert.deepEqual(Object.fromEntries(computeFinishStages(nodes)), { T1: 1, T2: 2, T3: 3 });
  const flow = renderBatchFlow(nodes, { id: 'f', stars: true });
  assert.match(flow, /<span class="bf-chip part" title="外框：外框參數">等 T2 部分<\/span>/);

  const p = plan();
  p.works[1].dependsOn[0].part = true;
  p.works[1].parallelWith = ['T1'];
  p.works[1].parallelBasis = '規格寫「路由與首頁可以並行」。';
  delete p.works[1].parallelNote;
  assert.deepEqual(validatePlan(p, fixtureDir()), []);
  assert.match(renderMarkdown(p), /\| T2 \| 首頁 \| ★★★ \| ② \| ② \| T1（部分） \|/);
  assert.match(renderMarkdown(p), /- 要等：只等一部分，之後可同時做：T1 路由（導覽資料）/);
});

test('a work cannot both wait for all of another work and run beside it', () => {
  const both = issuesOf((p) => {
    p.works[1].parallelWith = ['T1'];
    p.works[1].parallelBasis = '規格寫「路由與首頁可以並行」。';
  });
  assert.ok(both.some((i) => i.path === 'works[1].parallelWith' && i.message.includes('part: true')));
  assert.ok(issuesOf((p) => Object.assign(p.works[1].dependsOn[0], { later: true, part: true })).some((i) => i.message.includes('只能選一個')));
  assert.deepEqual(
    issuesOf((p) => {
      p.works[1].dependsOn[0].later = true;
      p.works[1].parallelWith = ['T1'];
      p.works[1].parallelBasis = '規格寫「路由與首頁可以並行」。';
    }),
    [],
  );
});

test('a basis has to quote the source, and the quote has to be found there', () => {
  assert.ok(issuesOf((p) => (p.works[1].dependsOn[0].basis = '計畫寫首頁要等路由。')).some((i) => i.message.includes('依據要引原文')));
  assert.ok(issuesOf((p) => (p.works[0].parallelBasis = '規格寫「可以」。')).some((i) => i.path === 'works[0].parallelBasis'));
  const dir = fixtureDir();
  assert.deepEqual(checkQuotes(plan(), dir), []);
  const joined = plan();
  joined.works[1].dependsOn[0].basis = '規格寫「首頁要等…再接上首頁」。';
  assert.deepEqual(checkQuotes(joined, dir), []);
  const wrong = plan();
  wrong.works[1].dependsOn[0].basis = '規格寫「首頁要等路由先完成」。';
  assert.deepEqual(checkQuotes(wrong, dir).map((e) => e.path), ['works[1].dependsOn[0].basis']);
  const reversed = plan();
  reversed.works[1].dependsOn[0].basis = '規格寫「再接上首頁…首頁要等」。';
  assert.equal(checkQuotes(reversed, dir).length, 1);
  const noSource = plan();
  delete noSource.coverage;
  assert.match(checkQuotes(noSource, dir)[0].message, /coverage\.sources/);
  const path = join(dir, 'wrong-plan.json');
  writeFileSync(path, JSON.stringify(wrong));
  assert.equal(checkPlan(path).ok, false);
});

test('a registered image is not silently re-registered with different facts', () => {
  const dir = fixtureDir();
  const first = loadManifest(dir)[0];
  assert.deepEqual(addImage(dir, { file: 'img/home.png', screen: '首頁', device: 'mobile', origin: 'figma', version: '111' }), first);
  assert.throws(() => addImage(dir, { file: 'img/home.png', screen: '首頁', device: 'mobile', origin: 'figma', version: '222' }), /已經登記過.*version：111 → 222.*--replace/);
  writeFileSync(join(dir, 'img', 'home.png'), 'changed');
  assert.throws(() => addImage(dir, { file: 'img/home.png', screen: '首頁', device: 'mobile', origin: 'figma', version: '111' }), /檔案內容不同/);
  const replaced = addImage(dir, { file: 'img/home.png', screen: '首頁', device: 'mobile', origin: 'figma', version: '222' }, '重新匯出新版');
  assert.equal(replaced.version, '222');
  assert.deepEqual(replaced.history?.map((h) => [h.version, h.reason]), [['111', '重新匯出新版']]);
  assert.equal(loadManifest(dir)[0].history?.length, 1);
  writeFileSync(join(dir, 'img', 'pc.png'), 'pc');
  addImage(dir, { file: 'img/pc.png', screen: '首頁', device: 'pc', origin: 'figma', version: '1', source: 'https://figma.example/1' });
  assert.equal(addImage(dir, { file: 'img/pc.png', screen: '首頁', device: 'pc', origin: 'figma', version: '1' }).source, 'https://figma.example/1');
});

test('unknown versions get their own warning instead of a version mismatch', () => {
  const dir = fixtureDir();
  writeFileSync(join(dir, 'img', 'pc.png'), 'pc');
  writeFileSync(join(dir, 'img', 'pc2.png'), 'pc2');
  addImage(dir, { file: 'img/pc.png', screen: '首頁', device: 'pc', origin: 'figma', version: '222' });
  addImage(dir, { file: 'img/pc2.png', screen: '首頁', device: 'pc', origin: 'figma', version: 'unknown' });
  const p = plan();
  p.works[0].figure = { images: [{ src: 'img/home.png', alt: '首頁', device: 'mobile' }, { src: 'img/pc.png', alt: '首頁', device: 'pc' }], caption: '首頁設計稿。' };
  p.works[1].figure = { images: [{ src: 'img/home.png', alt: '首頁', device: 'mobile' }, { src: 'img/pc2.png', alt: '首頁', device: 'pc' }], caption: '首頁設計稿。' };
  const messages = checkImages(p, dir, loadManifest(dir)).warnings.map((w) => w.message);
  assert.ok(messages.some((m) => m.startsWith('PC有 1 張圖版本未知（T2）')));
  assert.ok(!messages.some((m) => m.includes('版本不一致')));
});

test('embedded images are compressed to webp when that makes them smaller', () => {
  const dir = fixtureDir();
  writeFileSync(join(dir, 'img', 'big.png'), 'x'.repeat(100));
  const calls: string[] = [];
  const image = embedImage(dir, (path) => {
    calls.push(path);
    return { data: Buffer.from('small'), type: 'image/webp' };
  });
  assert.equal(image('img/big.png'), `data:image/webp;base64,${Buffer.from('small').toString('base64')}`);
  image('img/big.png');
  assert.equal(calls.length, 1);
  assert.equal(embedImage(dir, () => ({ data: Buffer.from('much larger than png'), type: 'image/webp' }))('img/home.png'), 'data:image/png;base64,cG5n');
  assert.equal(embedImage(dir, () => ({ data: Buffer.from('j'), type: 'image/jpeg' }))('img/home.png'), `data:image/jpeg;base64,${Buffer.from('j').toString('base64')}`);
  assert.equal(embedImage(dir, () => { throw new Error('bad image'); })('img/home.png'), 'data:image/png;base64,cG5n');
  assert.equal(embedImage(dir)('img/home.png'), 'data:image/png;base64,cG5n');
});

test('WebP 只有比最大寬度寬時才重轉縮小', () => {
  const dir = fixtureDir();
  const webp = (width: number) => {
    const b = Buffer.alloc(40);
    b.write('RIFF', 0, 'ascii'); b.write('WEBP', 8, 'ascii'); b.write('VP8X', 12, 'ascii');
    b.writeUIntLE(width - 1, 24, 3); b.writeUIntLE(99, 27, 3);
    return b;
  };
  assert.equal(webpWidth(webp(10688)), 10688);
  assert.equal(webpWidth(Buffer.from('not an image at all, just padding....')), 0);
  writeFileSync(join(dir, 'img', 'wide.webp'), webp(IMAGE_MAX_WIDTH + 1));
  writeFileSync(join(dir, 'img', 'narrow.webp'), webp(IMAGE_MAX_WIDTH));
  const calls: string[] = [];
  const image = embedImage(dir, (path) => { calls.push(path); return { data: Buffer.from('w'), type: 'image/webp' }; });
  assert.equal(image('img/wide.webp'), `data:image/webp;base64,${Buffer.from('w').toString('base64')}`);
  assert.equal(image('img/narrow.webp'), `data:image/webp;base64,${webp(IMAGE_MAX_WIDTH).toString('base64')}`);
  assert.equal(calls.length, 1);
});

test('重複的內嵌圖只留一份，由腳本補回 src', () => {
  const a = 'data:image/webp;base64,QUFB';
  const b = 'data:image/png;base64,QkJC';
  const html = `<body><img src="${a}" alt="1"><p><img src="${b}" alt="2"></p><button data-ui="thumbnail"><span>3</span><img src="${a}" alt="3"></button><img src="x.png"><script>later()</script></body>`;
  const out = shareRepeatedImages(html);
  assert.equal(out.split(a).length - 1, 1);
  assert.ok(out.includes(`<img src="${b}" alt="2">`));
  assert.equal((out.match(/<img data-plan-img="0"/g) ?? []).length, 2);
  // 腳本放在縮圖按鈕外、頁尾其他腳本之前；沒有其他腳本時放在 </body> 前。
  assert.ok(out.includes('<img data-plan-img="0" alt="3"></button>'));
  assert.ok(out.indexOf('<img src="x.png">') < out.indexOf('data-plan-img]'));
  assert.ok(out.indexOf('data-plan-img]') < out.indexOf('later()'));
  assert.equal(shareRepeatedImages(`<img src="${a}"><img src="${b}">`), `<img src="${a}"><img src="${b}">`);
  assert.ok(shareRepeatedImages(`<body><img src="${a}"><img src="${a}"></body>`).endsWith(';</script></body>'));
});

test('plan.ts 經由符號連結執行時照樣跑（例如裝在 ~/.claude/skills 下）', async () => {
  const { spawnSync } = await import('node:child_process');
  const { symlinkSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const dir = mkdtempSync(join(tmpdir(), 'plan-link-'));
  const target = fileURLToPath(new URL('../../skills/plan-change/scripts', import.meta.url));
  symlinkSync(target, join(dir, 'scripts'));
  const run = spawnSync(process.execPath, [join(dir, 'scripts', 'plan.ts')], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /用法/);
});

test('renderHtml head and tail options insert raw markup right before </head> and </body> without changing default output', () => {
  const p = plan();
  const baseNormal = renderHtml(p);
  assert.equal(renderHtml(p, {}), baseNormal);
  assert.equal(renderHtml(p, { head: undefined, tail: undefined }), baseNormal);

  const headTag = '<link rel="stylesheet" href="assets/shell.css">';
  const tailTag = '<script src="assets/shell.js" defer></script>';
  const withHooks = renderHtml(p, { head: headTag, tail: tailTag });

  assert.equal(withHooks.split(headTag).length - 1, 1);
  assert.equal(withHooks.split(tailTag).length - 1, 1);
  assert.ok(withHooks.includes(`${headTag}</head>`));
  assert.ok(withHooks.includes(`${tailTag}</body>`));
  assert.equal(withHooks.replace(headTag, '').replace(tailTag, ''), baseNormal);

  const basePrint = renderHtml(p, { print: true });
  assert.equal(renderHtml(p, { print: true, head: undefined, tail: undefined }), basePrint);
  const printWithHooks = renderHtml(p, { print: true, head: headTag, tail: tailTag });
  assert.equal(printWithHooks.split(headTag).length - 1, 1);
  assert.equal(printWithHooks.split(tailTag).length - 1, 1);
  assert.ok(printWithHooks.includes(`${headTag}</head>`));
  assert.ok(printWithHooks.includes(`${tailTag}</body>`));
  assert.equal(printWithHooks.replace(headTag, '').replace(tailTag, ''), basePrint);
});

function getByPath(root: unknown, path: string): unknown {
  const tokens: (string | number)[] = [];
  for (const m of path.matchAll(/([^.[\]]+)|\[(\d+)\]/g)) {
    if (m[1] !== undefined) tokens.push(m[1]);
    else tokens.push(Number(m[2]));
  }
  let cur: unknown = root;
  for (const t of tokens) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string | number, unknown>)[t];
  }
  return cur;
}

function stripInlineMarkup(text: string): string {
  return text.replace(/`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g, (_, code, linkText, _href, bold) => {
    if (code !== undefined) return code;
    if (linkText !== undefined) return linkText;
    return bold;
  });
}

function unescapeHtml(s: string): string {
  return s.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
}

function extractDataPathElements(html: string): { path: string; drawer: boolean; text: string }[] {
  const out: { path: string; drawer: boolean; text: string }[] = [];
  const voidTags = new Set(['img', 'input', 'br', 'meta', 'link', 'hr']);
  const tagRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>/g;
  const stack: { tag: string; path?: string; drawer?: boolean; text: string }[] = [];
  let lastIndex = 0;

  for (const m of html.matchAll(tagRe)) {
    const idx = m.index ?? 0;
    if (idx > lastIndex && stack.length > 0) {
      const chunk = unescapeHtml(html.slice(lastIndex, idx));
      for (const frame of stack) {
        if (frame.path) frame.text += chunk;
      }
    }
    lastIndex = idx + m[0].length;
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    const attrs = m[3];
    const selfClosing = voidTags.has(tag) || attrs.trimEnd().endsWith('/');

    if (!closing) {
      const pathMatch = attrs.match(/\bdata-path="([^"]+)"/);
      const drawer = /\bdata-edit="drawer"/.test(attrs);
      const frame = { tag, path: pathMatch ? unescapeHtml(pathMatch[1]) : undefined, drawer, text: '' };
      if (!selfClosing) {
        stack.push(frame);
      } else if (frame.path) {
        out.push({ path: frame.path, drawer, text: '' });
      }
    } else {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i].tag === tag) {
          const popped = stack.splice(i, 1)[0];
          if (popped.path) out.push({ path: popped.path, drawer: Boolean(popped.drawer), text: popped.text });
          break;
        }
      }
    }
  }
  return out;
}

test('editable option emits accurate data-path and data-list-path only in paged HTML without affecting default output', () => {
  const dir = fixtureDir();
  const manifest = loadManifest(dir);
  const p = plan();
  p.revision = { label: 'v2', changes: '更新 `首頁` 與 **路由** [指南](guide.md)' };
  p.works[0].startNote = '先備妥環境';
  p.works[0].blockedNote = '外部等待';
  p.works[0].keyPoints = [
    {
      text: '主項目含 `code`、**粗體** 與 [連結](https://example.com)',
      mark: 'done',
      children: [{ text: '子項目 & 符號 <測試>', mark: 'suggest' }],
    },
  ];
  p.works[0].details = {
    title: '完整規則',
    blocks: [
      { kind: 'heading', text: '小標題' },
      { kind: 'paragraph', text: '一段含 **重點** 的說明' },
      { kind: 'list', items: [{ text: '清單一' }, { text: '清單二', children: [{ text: '巢狀項' }] }] },
      { kind: 'table', head: ['欄甲', '欄乙'], rows: [['值 `A`', '值 **B**']] },
      { kind: 'diagram', text: '甲 -> 乙\n└─ 丙' },
    ],
  };
  p.shared = [
    {
      title: '共用規則',
      blocks: [
        { kind: 'paragraph', text: '共用段落' },
        { kind: 'table', head: ['鍵', '值'], rows: [['a', 'b']] },
      ],
    },
  ];
  p.deploy = { title: '部署與回退', blocks: [{ kind: 'paragraph', text: '部署說明' }] };
  p.commands = { title: '驗證指令', blocks: [{ kind: 'paragraph', text: '執行測試' }] };
  // Put Q2 before Q1 to ensure data-path uses real plan.questions array index, not sorted order
  p.questions = [
    {
      id: 'Q2',
      title: '第二題',
      ask: '第二題怎麼處理？',
      who: '架構師',
      blocks: [],
      blocksNote: '全部畫面',
      impact: 'later',
      impactNote: '不影響本版',
      background: '第二題背景',
      resolve: [{ text: '開會決定' }, { text: '補文件' }],
      canDoNow: '先照舊版',
    },
    ...p.questions,
  ];

  // Default and print outputs must remain completely unchanged and free of edit markers
  const baseHtml = renderHtml(p, { manifest });
  assert.equal(renderHtml(p, { manifest, editable: false }), baseHtml);
  assert.ok(!baseHtml.includes('data-path='));
  assert.ok(!baseHtml.includes('data-list-path='));

  const basePrint = renderHtml(p, { manifest, print: true });
  assert.equal(renderHtml(p, { manifest, print: true, editable: true }), basePrint);
  assert.ok(!basePrint.includes('data-path='));

  const editableHtml = renderHtml(p, { manifest, editable: true });
  const nodes = extractDataPathElements(editableHtml);
  assert.ok(nodes.length > 30, `expected many data-path nodes, got ${nodes.length}`);

  const seenPaths = new Set<string>();
  for (const node of nodes) {
    seenPaths.add(node.path);
    const value = getByPath(p, node.path);
    assert.notEqual(value, undefined, `data-path does not resolve in plan.json: ${node.path}`);
    if (typeof value === 'string') {
      const expected = node.path.endsWith('.text') && node.path.includes('blocks[4]')
        ? value // diagram pre text is not inline-parsed
        : stripInlineMarkup(value);
      assert.equal(node.text, expected, `text mismatch for data-path="${node.path}"`);
    } else if (typeof value === 'number') {
      assert.equal(node.drawer, true, `numeric field must be drawer-only: ${node.path}`);
      assert.equal(node.text, '★'.repeat(value), `stars text mismatch for ${node.path}`);
    } else {
      assert.ok(Array.isArray(value), `unexpected non-string value at ${node.path}`);
      assert.equal(node.drawer, true, `relation array must be drawer-only: ${node.path}`);
    }
  }

  // Spot check key paths across all sections including reordered questions
  for (const requiredPath of [
    'title',
    'status',
    'revision.label',
    'revision.changes',
    'scope.doing[0].text',
    'settled.items[0].text',
    'criticalPath[0].text',
    'works[0].name',
    'works[0].stars',
    'works[0].summary',
    'works[0].owner',
    'works[0].start',
    'works[0].startNote',
    'works[0].dependsOn',
    'works[0].parallelWith',
    'works[0].blockedBy',
    'works[0].keyPoints[0].text',
    'works[0].keyPoints[0].children[0].text',
    'works[0].details.title',
    'works[0].details.blocks[0].text',
    'works[0].details.blocks[1].text',
    'works[0].details.blocks[2].items[0].text',
    'works[0].details.blocks[2].items[1].children[0].text',
    'works[0].details.blocks[3].head[0]',
    'works[0].details.blocks[3].rows[0][1]',
    'works[0].details.blocks[4].text',
    'works[0].acceptance[0]',
    'works[0].risk',
    'shared[0].title',
    'shared[0].blocks[0].text',
    'shared[0].blocks[1].rows[0][0]',
    'deploy.title',
    'deploy.blocks[0].text',
    'questions[0].ask',
    'questions[0].background',
    'questions[0].resolve[1].text',
    'questions[1].ask',
    'requirements[0].name',
    'requirements[0].expected',
  ]) {
    assert.ok(seenPaths.has(requiredPath), `missing expected data-path: ${requiredPath}`);
  }

  // Generated/computed regions must NOT carry data-path
  const toc = editableHtml.match(/<aside class="toc" id="plan-toc">[\s\S]*?<\/aside>/)?.[0] ?? '';
  const overview = editableHtml.match(/<section class="page" id="overview"[^>]*>[\s\S]*?<\/section>/)?.[0] ?? '';
  const codes = editableHtml.match(/<section class="page" id="appendix-codes"[^>]*>[\s\S]*?<\/section>/)?.[0] ?? '';
  assert.ok(toc && !toc.includes('data-path='), 'toc must not have data-path');
  assert.ok(overview && !overview.includes('data-path='), 'overview page must not have data-path');
  assert.ok(codes && !codes.includes('data-path='), 'codes appendix must not have data-path');
  for (const m of editableHtml.matchAll(/<nav class="pager">[\s\S]*?<\/nav>/g)) {
    assert.ok(!m[0].includes('data-path='), 'pager must not have data-path');
  }
  for (const m of editableHtml.matchAll(/<span class="ver">[\s\S]*?<\/span>/g)) {
    assert.ok(!m[0].includes('data-path='), 'figure version note must not have data-path');
  }
  for (const m of editableHtml.matchAll(/<span class="code">[\s\S]*?<\/span>/g)) {
    assert.ok(!m[0].includes('data-path='), 'code badge must not have data-path');
  }

  // List/table/block containers carry data-list-path
  for (const listPath of [
    'scope.doing',
    'works[0].keyPoints',
    'works[0].keyPoints[0].children',
    'works[0].details.blocks',
    'works[0].details.blocks[3].rows',
    'works[0].acceptance',
    'shared',
    'shared[0].blocks',
  ]) {
    assert.ok(editableHtml.includes(`data-list-path="${listPath}"`), `missing data-list-path="${listPath}"`);
  }

  // BLOCK_KINDS exposes all 5 block kinds for editors
  assert.deepEqual(
    BLOCK_KINDS.map((b) => b.kind),
    ['heading', 'paragraph', 'list', 'table', 'diagram'],
  );
});

test('renderWorkMarkdown and renderSharedMarkdown split plan markdown without heading slicing', () => {
  const dir = fixtureDir();
  const manifest = loadManifest(dir);
  const p = plan();
  const full = renderMarkdown(p, { manifest });

  const work1 = renderWorkMarkdown(p, 'T1', { manifest });
  assert.ok(work1.startsWith('### T1 路由 ★★★★\n'), 'work markdown starts with work heading');
  assert.ok(work1.includes('img/home.png'), 'work markdown includes work figure image');
  assert.match(work1, /href="plan\.html#Q1"/);
  assert.ok(full.includes(work1.trim().replace('href="plan.html#Q1"', 'href="#Q1"')), 'the extracted card preserves content and points its question link to the full plan');
  assert.ok(!work1.includes('### T2 '), 'work markdown contains only the requested work');
  assert.throws(() => renderWorkMarkdown(p, 'T999'), /Unknown work id/);

  const shared = renderSharedMarkdown(p, 'plan', { manifest });
  assert.ok(shared.includes(`# ${p.ticket}｜${p.title}`), 'shared markdown keeps header');
  assert.ok(shared.includes('## 1. 決策頁'), 'shared markdown keeps decision page');
  assert.ok(shared.includes('## 2. 工作總覽'), 'shared markdown keeps overview');
  assert.ok(shared.includes('## 4. 共通規則與契約'), 'shared markdown keeps shared rules');
  assert.ok(shared.includes('## 附錄 '), 'shared markdown keeps appendices');
  assert.ok(!shared.includes('## 3. 工作卡'), 'shared markdown omits work cards section');
  assert.ok(!shared.includes('### T1 路由 ★★★★'), 'shared markdown omits individual work cards');
  assert.throws(() => renderSharedMarkdown(p, 'unknown-part'), /Unknown shared markdown part/);
});

test('a failing reader check preserves both previous outputs and never opens a PDF browser', () => {
  const dir = fixtureDir();
  const file = join(dir,'reader.json');
  const data = plan();
  writeFileSync(file,JSON.stringify(data));
  const initial = renderPlan(file);
  assert.ok(initial.ok);
  const previous = initial.files.map(f=>readFileSync(f,'utf8'));
  data.title = '來源 %20';
  writeFileSync(file,JSON.stringify(data));
  const result = renderPlan(file,{pdf:true,compress:null,printCompress:null,browser:()=>assert.fail('unexpected browser')});
  assert.equal(result.ok,false);
  assert.ok(result.errors.some(e=>e.message.includes('encoded-text')),JSON.stringify(result.errors));
  assert.deepEqual(result.files,[]);
  assert.deepEqual(initial.files.map(f=>readFileSync(f,'utf8')),previous);
});
