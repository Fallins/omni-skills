import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { checkPlan, renderPlan } from '../../skills/plan-change/scripts/plan.ts';
import { checkTraces, collectTraces, traceAnchor } from '../../skills/plan-change/scripts/plan-coverage.ts';
import type { DocIndex, Plan, Trace } from '../../skills/plan-change/scripts/plan-schema.ts';
import { validatePlan } from '../../skills/plan-change/scripts/plan-schema.ts';
import { poFixtureDir, poPlan } from './fixtures/po-plan.ts';

const SPEC = `# 簽到活動

## 活動頁
說明文字。

### 簽到按鈕
按下後呼叫 \`/checkin/submit\`，顯示「簽到領 {amount}」。
記憶狀態照 簽到規則 的「例子 2」，刪掉 \\[舊版\\] 的提示。

## PC
PC 的推薦。
`;

const SUB = `# 簽到規則

## 記憶狀態
### 例子 1
重新整理後回到第一頁。

### 例子 2
切換頁籤後保留上次的頁籤，細節見 頁籤元件。

## 其他
沒用到。
`;

const INDEX: DocIndex = {
  docs: {
    'spec.md': {
      title: 'PM 規格',
      url: 'https://wiki.example.com/pages/1/PM',
      version: 3,
      depth: 0,
      headings: [{ path: '簽到活動 › 活動頁 › 簽到按鈕', anchor: 'PM-簽到按鈕' }],
      links: [{ heading: '簽到活動 › 活動頁 › 簽到按鈕', text: '簽到規則', target: 'sub.md', url: 'https://wiki.example.com/pages/2' }],
    },
    'sub.md': {
      title: '簽到規則',
      url: 'https://wiki.example.com/pages/2/rules',
      version: 7,
      depth: 1,
      headings: [{ path: '簽到規則 › 記憶狀態 › 例子 2', anchor: '例子-2' }],
      links: [
        { heading: '簽到規則 › 記憶狀態 › 例子 2', text: '頁籤元件', url: 'https://wiki.example.com/pages/3' },
        { heading: '簽到規則 › 其他', text: '沒用到的頁', url: 'https://wiki.example.com/pages/4' },
      ],
    },
  },
};

const CHAIN: Trace = [
  { doc: 'spec.md', heading: '簽到活動 › 活動頁 › 簽到按鈕', quote: '記憶狀態照 簽到規則 的「例子 2」' },
  { doc: 'sub.md', heading: '簽到規則 › 記憶狀態 › 例子 2', quote: '切換頁籤後保留上次的頁籤' },
];

function setup(mutate: (p: Plan) => void = () => {}) {
  const dir = poFixtureDir();
  writeFileSync(join(dir, 'spec.md'), SPEC);
  writeFileSync(join(dir, 'sub.md'), SUB);
  writeFileSync(join(dir, 'index.json'), JSON.stringify(INDEX));
  const p = poPlan();
  p.scope.rows = [
    { area: '簽到按鈕記憶狀態', now: '切換後回第一頁', change: '照「例子 2」保留上次的頁籤；刪掉 [舊版] 提示', trace: [structuredClone(CHAIN)] },
    { area: 'PC 推薦', now: '照線上', change: '這張單不改', skip: true, inferred: '規格只描述現況' },
  ];
  p.works[0].keyPoints[0].trace = [[{ doc: 'spec.md', heading: '簽到活動 › 活動頁 › 簽到按鈕', quote: '顯示「簽到領 {amount}」' }]];
  p.coverage = {
    sources: ['spec.md'],
    linked: ['sub.md'],
    index: 'index.json',
    omissions: [{ item: '/checkin/submit', reason: '後端路徑放在 API 清單' }],
    follows: [{ doc: 'sub.md', heading: '簽到規則 › 記憶狀態 › 例子 2', target: 'https://wiki.example.com/pages/3', reason: '元件現況不改' }],
    sections: [
      { source: 'spec.md', heading: '簽到活動', refs: ['scope'] },
      { source: 'spec.md', heading: '簽到活動 › 活動頁', refs: ['S1'] },
      { source: 'spec.md', heading: '簽到活動 › 活動頁 › 簽到按鈕', refs: ['K1'] },
      { source: 'spec.md', heading: '簽到活動 › PC', refs: [], omit: 'PC 不改' },
    ],
  };
  mutate(p);
  const file = join(dir, 'plan.json');
  writeFileSync(file, JSON.stringify(p));
  return { dir, p, file };
}

const msgs = (m: (p: Plan) => void) => {
  const { dir, p } = setup(m);
  return checkTraces(p, dir).errors.map((e) => e.message).join('\n');
};

test('checkTraces: a full chain into a linked doc passes, and the whole plan checks clean', () => {
  const { dir, p, file } = setup();
  assert.deepEqual(checkTraces(p, dir), { errors: [], warnings: [] });
  assert.deepEqual(checkPlan(file).errors, []);
});

test('checkTraces: quotes are matched verbatim inside the cited section, ignoring markdown escapes', () => {
  assert.match(msgs((p) => (p.scope.rows![0].trace![0][1].quote = '切換頁籤後回到第一頁')), /在 sub\.md 的「簽到規則 › 記憶狀態 › 例子 2」裡找不到/);
  // 例子 1 的句子不能拿來當例子 2 的依據
  assert.match(msgs((p) => (p.scope.rows![0].trace![0][1].quote = '重新整理後回到第一頁')), /找不到/);
  assert.equal(msgs((p) => (p.scope.rows![0].trace![0][0].quote = '刪掉 [舊版] 的提示')), '');
  assert.match(msgs((p) => (p.scope.rows![0].trace![0][1].heading = '簽到規則 › 記憶狀態 › 例子 3')), /沒有「簽到規則 › 記憶狀態 › 例子 3」這一節/);
});

test('checkTraces: a chain starts in a main source and only follows links that exist in the cited section', () => {
  assert.match(msgs((p) => p.scope.rows![0].trace![0].shift()), /要從主要規格（coverage\.sources）開始/);
  assert.match(
    msgs((p) => (p.scope.rows![0].trace![0][0] = { doc: 'spec.md', heading: '簽到活動 › PC', quote: 'PC 的推薦' })),
    /「簽到活動 › PC」這一節沒有連到 sub\.md/,
  );
  assert.match(msgs((p) => (p.coverage!.linked = [])), /sub\.md 不在 coverage\.sources 或 coverage\.linked/);
});

test('checkTraces: every link in a main section, and in each cited linked section, is followed or has a reason', () => {
  // 主要規格的連結沒人走、也沒寫理由
  assert.match(msgs((p) => (p.scope.rows![0].trace = undefined)), /spec\.md 的「簽到活動 › 活動頁 › 簽到按鈕」連到「簽到規則」（sub\.md）：沿著連結/);
  // 第二層：引到的子規格段落又連到別份，沒抓下來就要寫不展開的理由
  assert.match(msgs((p) => (p.coverage!.follows = [])), /sub\.md 的「簽到規則 › 記憶狀態 › 例子 2」連到「頁籤元件」，這份沒抓下來/);
  // 子規格沒被引到的段落，裡面的連結不用處理
  assert.doesNotMatch(msgs(() => {}), /沒用到的頁/);
  const { dir, p } = setup((q) => q.coverage!.follows!.push({ doc: 'sub.md', heading: '簽到規則 › 其他', target: 'x', reason: '多寫的' }));
  assert.match(checkTraces(p, dir).warnings.map((w) => w.message).join('\n'), /這條不用列/);
});

test('checkTraces: linked docs need an index whose sections exist', () => {
  assert.match(msgs((p) => delete p.coverage!.index), /有引用文件（coverage\.linked）就要有文件索引/);
  const { dir, p } = setup();
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ docs: { ...INDEX.docs, 'sub.md': { ...INDEX.docs['sub.md'], links: [{ heading: '簽到規則 › 不存在', text: 'x' }] } } }));
  assert.match(checkTraces(p, dir).errors.map((e) => e.message).join('\n'), /原文找不到；重新產生索引/);
});

test('checkTraces: a linked doc indexed with a preface keeps that section outside batch review', () => {
  const { dir, p } = setup();
  writeFileSync(join(dir, 'sub.md'), '分組整理後的目錄頁，內容拆到子頁。\n');
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ docs: { ...INDEX.docs, 'sub.md': { ...INDEX.docs['sub.md'],
    headings: [{ path: '（前言）' }], links: [{ heading: '（前言）', text: '01 總覽', url: 'https://wiki.example.com/pages/9' }] } } }));
  p.scope.rows![0].trace = [[CHAIN[0], { doc: 'sub.md', heading: '（前言）', quote: '分組整理後的目錄頁' }]];
  p.coverage!.follows = [{ doc: 'sub.md', heading: '（前言）', target: 'https://wiki.example.com/pages/9', reason: '子頁另行展開' }];
  const messages = checkTraces(p, dir).errors.map((e) => e.message).join('\n');
  assert.doesNotMatch(messages, /有「（前言）」這一節，原文找不到/);
  assert.doesNotMatch(messages, /沒有「（前言）」這一節/);
});

test('validatePlan: scope rows need a trace or an inferred reason, and trace steps need doc, heading, quote', () => {
  const { dir, p } = setup((q) => {
    delete q.scope.rows![1].inferred;
    q.scope.rows![0].trace = [[{ doc: 'spec.md', heading: '', quote: '' }]];
  });
  const issues = validatePlan(p, dir).map((i) => `${i.path}：${i.message}`).join('\n');
  assert.match(issues, /scope\.rows\[1\]：要有依據鏈/);
  assert.match(issues, /scope\.rows\[0\]\.trace\[0\]\[0\]\.heading/);
  assert.match(issues, /scope\.rows\[0\]\.trace\[0\]\[0\]\.quote/);
  // 有範圍表時，doing 可以是空的
  const ok = setup((q) => (q.scope.doing = []));
  assert.deepEqual(validatePlan(ok.p, ok.dir), []);
});

test('collectTraces: finds traced items and scope rows with their JSON paths', () => {
  const { p } = setup();
  assert.deepEqual(
    collectTraces(p).map((u) => u.path),
    ['scope.rows[0]', 'works[0].keyPoints[0]'],
  );
});

test('render: scope table, basis chips that jump to the spec map, and a spec map with the chain side by side', () => {
  const { file } = setup();
  const r = renderPlan(file, { compress: null });
  assert.deepEqual(r.errors, []);
  const html = readFileSync(r.files[1], 'utf8');
  const md = readFileSync(r.files[0], 'utf8');
  assert.match(md, /\| 區域 \| 現在 \| 改成 \| 依據 \|/);
  assert.match(md, /\| PC 推薦 \| 照線上 \| 不做：這張單不改 \| 推論：規格只描述現況 \|/);
  assert.match(md, /簽到按鈕 → 例子 2/);
  assert.match(html, /<table class="scope-rows" data-block="scope">/);
  assert.match(html, /<span class="badge skip">不做<\/span>/);
  assert.match(html, /<span class="badge infer">推論<\/span>/);
  // 依據標籤連到規格對照那一節
  assert.match(html, /<a href="#sm-0-2" class="basis" title="[^"]*簽到規則 › 簽到規則 › 記憶狀態 › 例子 2[^"]*">依據：簽到按鈕 → 例子 2<\/a>/);
  assert.match(html, /<section class="sm-sec lv3" id="sm-0-2">/);
  // 規格原句、引用的子規格段落、子規格不展開的理由
  assert.match(html, /<blockquote>記憶狀態照 簽到規則 的「例子 2」<\/blockquote>/);
  assert.match(html, /↳ 引用 <a href="https:\/\/wiki\.example\.com\/pages\/2\/rules#%E4%BE%8B%E5%AD%90-2"/);
  assert.match(html, /<span class="badge">不展開<\/span>連到「<span title="[^"]*">頁籤元件<\/span>」：元件現況不改/);
  // 在原文開這一節：主規格網址加錨點
  assert.match(html, /href="https:\/\/wiki\.example\.com\/pages\/1\/PM#PM-%E7%B0%BD%E5%88%B0%E6%8C%89%E9%88%95"[^>]*>在原文開這一節/);
  // 計劃書怎麼寫：連回計畫裡那一條
  for (const path of ['scope.rows[0]', 'works[0].keyPoints[0]']) {
    assert.match(html, new RegExp(`id="${traceAnchor(path)}"`), path);
    assert.match(html, new RegExp(`href="#${traceAnchor(path)}"`), path);
  }
  assert.match(html, /class="sm-done"/);
  assert.match(html, /已核對 <b class="sm-count">0<\/b>／4 節/);
  assert.match(html, /<details class="sm-record"><summary>檢查紀錄（\d+ 份來源）<\/summary>/);
  assert.match(html, /第 1 層引用/);
});
