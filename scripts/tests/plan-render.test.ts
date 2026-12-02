import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { lintPlan } from '../../skills/plan-change/scripts/lint-plan.ts';
import { checkPlan, renderPlan } from '../../skills/plan-change/scripts/plan.ts';
import { compressCodes, inline, renderHtml, renderMarkdown } from '../../skills/plan-change/scripts/plan-render.ts';
import type { Plan } from '../../skills/plan-change/scripts/plan-schema.ts';
import { validatePlan } from '../../skills/plan-change/scripts/plan-schema.ts';
import { computeStages, drawnHardEdges, findCycles, renderGraphSvg } from '../../skills/plan-change/scripts/plan-graph.ts';

function fixtureDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'plan-render-'));
  mkdirSync(join(dir, 'img'));
  writeFileSync(join(dir, 'img', 'home.png'), 'png');
  writeFileSync(join(dir, 'guide.md'), '# guide');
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
      { id: 'Q1', title: '側欄去向', ask: 'PC 側欄要去哪？', who: 'PM', blocks: ['T1'], blocking: true, resolve: [{ text: 'PM 回覆去向。' }], canDoNow: '已定的路徑。' },
      { id: 'Q2', title: '日後接入', ask: '日後接入的規格？', who: '平台', blocks: [], blocksNote: '只影響日後', blocking: false, resolve: [{ text: '平台提供規格。' }], canDoNow: '版型。' },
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
        dependsOn: [{ id: 'T1', note: '導覽資料' }],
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
  for (const id of ['home', 'decisions', 'overview', 'T1', 'T2', 'shared', 'deploy', 'appendix-questions', 'appendix-codes']) assert.match(html, new RegExp(`<section class="page" id="${id}">`));
  assert.match(html, /<div class="question" id="Q1">/);
  assert.match(html, /<h2><span class="code">T1<\/span>路由/);
  assert.match(html, /<details><summary>完整規則<\/summary>/);
  assert.match(renderHtml(plan(), { print: true }), /<details open><summary>完整規則<\/summary>/);
  assert.match(html, /<a href="#T1">路由<\/a>/);
});

test('inline markup is escaped except code, bold and links', () => {
  assert.equal(inline('<script>x</script> `a<b` **重** [規格](https://e.com/?a=1&b=2)'), '&lt;script&gt;x&lt;/script&gt; <code>a&lt;b</code> <strong>重</strong> <a href="https://e.com/?a=1&amp;b=2" target="_blank" rel="noopener">規格</a>');
});

test('render writes md and html next to plan.json, and refuses an invalid plan', () => {
  const dir = fixtureDir();
  const path = join(dir, 'DEMO-1-plan.json');
  writeFileSync(path, JSON.stringify(plan()));
  assert.deepEqual(checkPlan(path), []);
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
  assert.match(refused.issues[0].message, /不是 plan.ts 產生的/);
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

test('the batch graph is drawn by the script with links, solid and dashed edges', () => {
  const svg = renderGraphSvg([
    { id: 'T1', name: '資料接入', stars: 5, dependsOn: [] },
    { id: 'T2', name: '路由', stars: 4, dependsOn: [{ id: 'T1', note: '導覽資料' }] },
    { id: 'T3', name: '首頁', stars: 4, dependsOn: [{ id: 'T1', note: '清單' }, { id: 'T2', note: '入口', later: true }] },
  ]);
  assert.equal(svg, renderGraphSvg([
    { id: 'T1', name: '資料接入', stars: 5, dependsOn: [] },
    { id: 'T2', name: '路由', stars: 4, dependsOn: [{ id: 'T1', note: '導覽資料' }] },
    { id: 'T3', name: '首頁', stars: 4, dependsOn: [{ id: 'T1', note: '清單' }, { id: 'T2', note: '入口', later: true }] },
  ]));
  assert.match(svg, /<a href="#T2" class="n n-T2 s2">/);
  assert.equal((svg.match(/class="eg from-T1 to-T[23] k-T1-T[23]"/g) ?? []).length, 2);
  assert.match(svg, /class="eg from-T2 to-T3 k-T2-T3 later"/);
  assert.match(svg, /第 1 批：不用等其他工作/);
  assert.match(svg, /<title>首頁 要等 路由：入口（串接時才要）<\/title>/);
});

test('codes are shown in tables and headings by the script', () => {
  const md = renderMarkdown(plan());
  assert.match(md, /\| 問題 \| 問誰 \| 卡住哪些工作 \|/);
  assert.match(md, /\| Q1：PC 側欄要去哪？ \| PM \|/);
  assert.match(md, /\| T2 \| 首頁 \| ★★★ \| ② \| T1 \| 案例可先準備 \|/);
  assert.match(md, /\| T1 \| 路由 \| ★★★★ \| ① \| — \| 首頁 \(T2\) \|/);
  assert.match(md, /### T1 路由 ★★★★/);
  assert.match(md, /- 要等：T1 路由（導覽資料）/);
  assert.match(md, /\| ★★★★★ \| 跨流程，而且協調或回歸成本高 \|/);
  const html = renderHtml(plan());
  assert.match(html, /<th>問題<\/th><th>問誰<\/th>/);
  assert.match(html, /<span class="qid">Q1：<\/span>PC 側欄要去哪？/);
  assert.match(html, /<td class="batch s1">①<\/td>/);
  assert.match(html, /首頁 <a href="#T2" class="ref">\(T2\)<\/a>/);
  assert.match(html, /<h2><span class="code">T1<\/span>路由/);
  assert.match(html, /<h3><span class="code">Q1<\/span>側欄去向/);
  assert.match(html, /<svg class="dag"/);
});

test('long dependency lists collapse into code ranges', () => {
  assert.deepEqual(compressCodes(['T5', 'T2', 'T3', 'T4', 'T9', 'T11', 'T10']), ['T2–T5', 'T9–T11']);
  assert.deepEqual(compressCodes(['T1', 'T3']), ['T1', 'T3']);
  assert.deepEqual(compressCodes(['T1', 'T2']), ['T1、T2']);
});

test('the graph skips implied edges and does not fan in to nodes that wait for many', () => {
  const nodes = [
    { id: 'T1', name: '資料', stars: 3, dependsOn: [] },
    { id: 'T2', name: '外框', stars: 3, dependsOn: [{ id: 'T1', note: '清單' }] },
    { id: 'T3', name: '推荐', stars: 3, dependsOn: [{ id: 'T1', note: '清單' }, { id: 'T2', note: '參數' }] },
    { id: 'T4', name: 'A', stars: 1, dependsOn: [] },
    { id: 'T5', name: 'B', stars: 1, dependsOn: [] },
    { id: 'T6', name: '整合', stars: 5, dependsOn: ['T1', 'T2', 'T3', 'T4', 'T5'].map((id) => ({ id, note: '完成' })) },
  ];
  assert.deepEqual(drawnHardEdges(nodes), [{ from: 'T1', to: 'T2' }, { from: 'T2', to: 'T3' }]);
  const svg = renderGraphSvg(nodes);
  assert.doesNotMatch(svg, /class="eg [^"]*to-T6/);
  assert.match(svg, /T6 · ★★★★★ · 要等 T1–T5/);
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

test('tooltips, the collapsed star table and the gallery are rendered', () => {
  const html = renderHtml(plan());
  assert.match(html, /<th class="nowrap">批次<details class="tip"><summary aria-label="說明">!<\/summary>/);
  assert.match(html, /<details class="stars-box"><summary>星級怎麼算<\/summary>/);
  assert.match(html, /<figure class="gallery"><button type="button" class="shot" data-i="0">/);
  assert.match(html, /<div class="shot missing"><span class="dev">PC<\/span>沒有設計稿：PC 沒有這個入口<\/div>/);
  const printed = renderHtml(plan(), { print: true });
  assert.match(printed, /<details class="tip" open>/);
  assert.match(printed, /<details class="stars-box" open>/);
  assert.match(html, /\.lightbox\{position:fixed/);
  assert.match(html, /const openBox = /);
  assert.doesNotMatch(html, /要拍板的事/);
});

test('edge notes are drawn on the graph and shown when hovering a work or a line', () => {
  const svg = renderGraphSvg([
    { id: 'T1', name: '資料接入', stars: 5, dependsOn: [] },
    { id: 'T2', name: '路由', stars: 4, dependsOn: [{ id: 'T1', note: '導覽資料' }] },
  ]);
  assert.match(svg, /<path class="hit" d="[^"]+"><title>路由 要等 資料接入：導覽資料<\/title><\/path>/);
  assert.match(svg, /<text class="lbl lt from-T1 to-T2 k-T1-T2" x="\d+" y="\d+" text-anchor="end">導覽資料<\/text>/);
  assert.match(svg, /<text class="lbl ls from-T1 to-T2 k-T1-T2" x="\d+" y="\d+" text-anchor="start">導覽資料<\/text>/);
  assert.match(svg, /\.dag:has\(\.n-T1:hover\) \.lbl\.lt\.from-T1,\.dag:has\(\.n-T1:hover\) \.lbl\.ls\.to-T1\{opacity:1\}/);
  assert.match(svg, /\.dag:has\(\.eg\.k-T1-T2:hover\) \.lbl\.lt\.k-T1-T2\{opacity:1\}/);
  assert.ok(svg.indexOf('class="labels"') > svg.indexOf('class="nodes"'), '說明文字畫在方塊上層');
});

test('batches 1 to 5 get their own color, later batches use the normal text color', () => {
  const chain = Array.from({ length: 7 }, (_, i) => ({ id: `T${i + 1}`, name: `工作${i + 1}`, stars: 1, dependsOn: i ? [{ id: `T${i}`, note: '前一項' }] : [] }));
  const svg = renderGraphSvg(chain);
  for (let i = 1; i <= 5; i += 1) assert.match(svg, new RegExp(`class="n n-T${i} s${i}"`));
  assert.match(svg, /class="n n-T6 "/);
  assert.match(svg, /class="stage s1"/);
  const html = renderHtml(plan());
  assert.match(html, /\.s1\{--sc:#6f87a0\}.*\.s5\{--sc:#b39f7a\}/s);
  assert.match(html, /<td class="batch s1">①<\/td>/);
});
