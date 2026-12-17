import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { checkPlan, checkPlanData, renderPlan } from '../../skills/plan-change/scripts/plan.ts';
import { loadManifest } from '../../skills/plan-change/scripts/plan-images.ts';
import { checkApiSnapshots, checkPo, cleanSnapshot, loadApiSnapshots, PO_WARNING_CODES, snapshotFileName, warningId } from '../../skills/plan-change/scripts/plan-po.ts';
import { poDiagrams, renderHtml, renderMarkdown, renderSharedMarkdown, renderWorkMarkdown, SHARED_PARTS } from '../../skills/plan-change/scripts/plan-render.ts';
import type { Plan } from '../../skills/plan-change/scripts/plan-schema.ts';
import { validatePlan } from '../../skills/plan-change/scripts/plan-schema.ts';
import { poFixtureDir, poPlan } from './fixtures/po-plan.ts';

type Po = NonNullable<Plan['po']>;

const writePlan = (dir: string, p: Plan) => {
  const file = join(dir, 'plan.json');
  writeFileSync(file, JSON.stringify(p));
  return file;
};

/** 改一份計畫，回傳欄位檢查的錯誤路徑與訊息 */
const errorsOf = (mutate: (p: Plan, po: Po) => void) => {
  const dir = poFixtureDir();
  const p = poPlan();
  mutate(p, p.po!);
  return validatePlan(p, dir).map((e) => `${e.path}：${e.message}`);
};

const warningsOf = (mutate: (p: Plan, po: Po) => void) => {
  const p = poPlan();
  mutate(p, p.po!);
  return checkPo(p).warnings.map((e) => `${e.path}：${e.message}`);
};

const has = (list: string[], re: RegExp) => assert.ok(list.some((x) => re.test(x)), `沒有符合 ${re} 的項目：\n${list.join('\n')}`);

test('PO 範例計畫通過檢查；列出未對照欄位、快照及未驗證的使用欄位', () => {
  const dir = poFixtureDir();
  const r = checkPlan(writePlan(dir, poPlan()));
  assert.deepEqual(r.errors, []);
  assert.ok(r.ok);
  assert.deepEqual(
    r.warnings.map(w => ['api-field-unverified','work-input-unverified'].includes(w.code ?? '') ? w.subject : w.path),
    ['po.backend.mappings', 'po.backend.mappings', 'po.backend.mappings', 'apis[#1]',
      'T1:M1.status', 'T1:M2.amount', 'T1:#1:data.list[].dayIndex', 'T1:#2:day', 'T1:#3:status', 'T2:M1.status', 'T2:#1:data.list[].dayIndex'],
  );
});

test('PO 結構錯誤會擋下：端口、缺值處理、例子、決策表、流程、型別', () => {
  has(errorsOf((_, po) => delete po.screens[0].ports.app), /screens\[0\]/);
  has(errorsOf((_, po) => delete po.entities[0].fields![2].missing), /missing|缺值/);
  has(errorsOf((_, po) => (po.rules[0].examples = [])), /rules\[0\]/);
  has(errorsOf((_, po) => po.rules[0].decision!.rows.push(['只有一格'])), /decision/);
  has(errorsOf((_, po) => (po.flows[0].failures[0].step = 9)), /failures/);
  has(errorsOf((_, po) => (po.flows[0].steps[1].apis = ['#9'])), /#9|apis/);
  has(errorsOf((_, po) => (po.entities[0].fields![1].type = 'enum:M9')), /M9|type/);
  has(errorsOf((_, po) => (po.entities[0].fields![0].type = 'float')), /type/);
  has(errorsOf((_, po) => (po.screens[1].id = 'S1')), /重複|S1/);
  has(errorsOf((_, po) => (po.screens[0].imageScreen = '沒登記的畫面')), /imageScreen/);
});

test('API 要分得出 HTTP 與 WS：有 po 時 method 必填，路徑不含方法', () => {
  has(errorsOf((p) => delete p.apis[1].method), /apis\[1\]\.method/);
  has(errorsOf((p) => Object.assign(p.apis[0], { method: 'FETCH' })), /apis\[0\]\.method/);
  has(errorsOf((p) => (p.apis[0].path = 'GET /checkin/list')), /apis\[0\]\.path.*method/);
  has(warningsOf((p) => (p.apis[2].method = 'GET')), /推播.*不是 WS/);
  const p = poPlan();
  const plain: Plan = { ...p, po: undefined, works: p.works.map(({ ports: _ports, ...w }) => w), apis: p.apis.map(({ method: _m, ...a }) => a) };
  assert.deepEqual(validatePlan(plain, poFixtureDir()), [], '沒有 po 時 method 選填');
  const md = renderMarkdown(p);
  assert.ok(md.includes('| #1 | 簽到清單 `GET /checkin/list` |') && md.includes('`WS /topic/checkin/{userId}`'));
  assert.ok(renderSharedMarkdown(p, 'model').includes('| #3 | 簽到推播 | `WS /topic/checkin/{userId}` | 還沒有 |'));
  assert.ok(renderHtml(p).includes('<code>POST /checkin/submit</code>'));
  const longPath = poPlan();
  longPath.apis[0].path = `/product/business/${'very-long-segment/'.repeat(4)}list`;
  const dir = poFixtureDir();
  assert.deepEqual(checkPlan(writePlan(dir, longPath)).errors, [], '後端定的長路徑不受表格欄寬限制');
});

test('pseudocode 只能寫中立語法，中文只能放在註解', () => {
  has(errorsOf((_, po) => (po.logic[0].code = 'const count = 0\nreturn count')), /宣告/);
  has(errorsOf((_, po) => (po.logic[0].code = 'items.map(x => x.day)')), /箭頭/);
  has(errorsOf((_, po) => (po.logic[0].code = 'count = 0\n如果 中斷 { return count }')), /logic\[0\]\.code/);
  assert.deepEqual(errorsOf((_, po) => (po.logic[0].code = 'count = 0 // 從零開始\nreturn count')), []);
});

test('正文不寫 PO 代號與本機路徑；文案的前後文字可以寫欄位條件', () => {
  has(errorsOf((_, po) => (po.premises[0].text = '參考 S1 的版型。')), /premises\[0\]/);
  has(errorsOf((_, po) => (po.dataNeeds[0].onError = '看 /Users/someone/spec.md')), /dataNeeds\[0\]/);
  assert.deepEqual(errorsOf((_, po) => (po.copy[0].when = 'M1.status = unsigned')), []);
});

test('有 po 時每張工作卡要寫做在哪一端，而且要在 po.ports 裡', () => {
  has(errorsOf((p) => delete p.works[1].ports), /works\[1\]\.ports/);
  has(errorsOf((_, po) => (po.ports = ['web'])), /works\[0\]\.ports/);
  has(errorsOf((_, po) => (po.rules[0].work = 'T9')), /rules\[0\]\.work/);
});

test('情境、文案、階段的缺漏只提醒不擋', () => {
  has(warningsOf((_, po) => (po.scenarios = po.scenarios.filter((x) => x.kind !== 'i18n'))), /多語系/);
  has(warningsOf((_, po) => (po.scenarios = po.scenarios.filter((x) => x.kind !== 'empty'))), /沒有資料/);
  has(warningsOf((_, po) => (po.stages = po.stages.filter((x) => x.evidence !== 'real'))), /真資料/);
  has(
    warningsOf((_, po) => Object.assign(po.copy[0], { before: '簽到領 {amt}', change: { web: 'change', app: 'change' } })),
    /amt|amount|插值|佔位/,
  );
  has(warningsOf((_, po) => (po.copy[0].keyStatus = 'pending')), /copy\[0\]|K1|key/);
  has(warningsOf((_, po) => (po.dataNeeds[0].onError = '沒有定義')), /dataNeeds\[0\]/);
  const p = poPlan();
  p.po!.scenarios = p.po!.scenarios.slice(0, 1);
  for (const g of p.po!.stages) g.scenarios = g.scenarios.filter((id) => id === 'X1');
  assert.deepEqual(validatePlan(p, poFixtureDir()), [], '只剩一般情境也不擋');
  has(checkPo(p).warnings.map((w) => w.message), /失敗/);
});

test('快照淨化：只留白名單標籤，連結只留 http(s)，殘留的角括號轉成文字', () => {
  assert.equal(cleanSnapshot('<p onclick="x()">嗨</p><script>alert(1)</script>'), '<p>嗨</p>');
  assert.equal(cleanSnapshot('<p><del data-x="1">舊欄位</del><s>a</s></p>'), '<p><del>舊欄位</del><s>a</s></p>');
  assert.equal(cleanSnapshot('<a href="javascript:alert(1)">x</a>'), '<a>x</a>');
  assert.equal(cleanSnapshot('<a href="https://example.com/a?b=1&c=2" style="x">x</a>'), '<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">x</a>');
  assert.equal(cleanSnapshot('<td colspan="2" class="x">a</td>'), '<td colspan="2">a</td>');
  assert.equal(cleanSnapshot('<img src=x onerror=alert(1)>'), '<span class="img">［圖片，請到原文件看］</span>');
  assert.equal(cleanSnapshot('<iframe src="https://evil"></iframe><style>p{}</style>ok'), 'ok');
  assert.equal(cleanSnapshot('a < b <p'), 'a &lt; b &lt;p');
  assert.equal(cleanSnapshot('<svg><script>alert(1)</script></svg><b>粗</b>'), '<b>粗</b>');
});

test('快照檔：格式不對的略過；連結換了或還沒擷取都要提醒', () => {
  const dir = poFixtureDir();
  writeFileSync(
    join(dir, snapshotFileName('DEMO-7')),
    JSON.stringify({ '#1': { spec: 'https://example.com/old', html: '<p>x</p>', capturedAt: 'd', sourceVersion: '1' }, '#2': { html: 1 } }),
  );
  const snaps = loadApiSnapshots(dir, 'DEMO-7');
  assert.deepEqual(Object.keys(snaps), ['#1']);
  const p = poPlan();
  has(checkApiSnapshots(p.apis, snaps).map((x) => x.message), /換了/);
  has(checkApiSnapshots(p.apis, {}).map((x) => x.message), /還沒擷取/);
  assert.deepEqual(loadApiSnapshots(poFixtureDir(), 'DEMO-7'), {});
});

test('Markdown：完整版多一節共用規格；排版檢查用的版本不含它', () => {
  const dir = poFixtureDir();
  const manifest = loadManifest(dir);
  const p = poPlan();
  const full = renderMarkdown(p, { manifest });
  const bare = renderMarkdown(p, { manifest, includePo: false });
  assert.ok(full.includes('## 6. 共用規格'));
  assert.ok(full.includes('### 資料模型') && full.includes('| `day`（第幾天） | `int` | 必填 |'));
  assert.ok(!bare.includes('共用規格'));
  assert.ok(full.indexOf('## 6. 共用規格') < full.indexOf('## 附錄 A'));
  const withoutPo = { ...p, po: undefined };
  assert.equal(renderMarkdown(withoutPo, { manifest }), bare.replace(/\n{3,}/g, '\n\n'));
});

test('Markdown：工作卡附上做在哪端與歸這張卡的規格，標題層級在卡片底下', () => {
  const p = poPlan();
  const t1 = renderWorkMarkdown(p, 'T1');
  assert.ok(t1.startsWith('### T1 簽到頁'));
  assert.ok(t1.includes('**做在：**Web、App'));
  assert.ok(t1.includes('#### 規則與負責端\n\n##### 按鈕狀態（前端負責）'));
  assert.ok(t1.includes('<summary>文案與翻譯（1 筆）</summary>'));
  assert.ok(!t1.includes('連續天數的規格') && !t1.includes('##### 連續天數'));
  const t2 = renderWorkMarkdown(p, 'T2');
  assert.ok(t2.includes('**做在：**Web') && t2.includes('##### 連續天數'));
});

test('Markdown：共用子任務照 SHARED_PARTS 切；沒有 po 時 PO 的部分會報錯', () => {
  const p = poPlan();
  assert.deepEqual([...SHARED_PARTS], ['plan', 'acceptance', 'model', 'demo', 'questions']);
  const plan = renderSharedMarkdown(p, 'plan');
  assert.ok(plan.includes('## 共用規格：前提與端口') && plan.includes('### 各端注意事項'));
  assert.ok(!plan.includes('## 3. 工作卡') && !plan.includes('### 資料模型'));
  assert.ok(renderSharedMarkdown(p, 'acceptance').startsWith('## 內部驗收重點'));
  const model = renderSharedMarkdown(p, 'model');
  assert.ok(model.includes('### 資料模型') && model.includes('| #1 | 簽到清單 | `GET /checkin/list` | [開啟](https://example.com/spec/list) |'));
  assert.ok(renderSharedMarkdown(p, 'demo').includes('**展示順序**'));
  const questions = renderSharedMarkdown(p, 'questions');
  assert.ok(questions.startsWith('## 確認管理') && questions.includes('**Q1 補簽規則：漏簽可以補嗎？**'));
  assert.ok(!questions.includes('附錄'));
  const noPo = { ...p, po: undefined };
  assert.throws(() => renderSharedMarkdown(noPo, 'model'), /needs plan\.po/);
  assert.throws(() => renderSharedMarkdown({ ...p, po: { ...p.po!, demo: undefined } }, 'demo'), /needs plan\.po\.demo/);
  assert.ok(renderSharedMarkdown(noPo, 'questions').startsWith('## 確認管理'));
  assert.throws(() => renderSharedMarkdown(p, 'nope'), /Unknown shared markdown part/);
});

test('HTML：共用規格分組、API 彈窗與快照；快照內容不能跳出 script', () => {
  const p = poPlan();
  const snapshots = { '#1': { spec: 'https://example.com/spec/list', html: '<p>欄位</p></script><script>alert(1)</script><img src=x onerror=alert(2)>', capturedAt: '2026-12-03', sourceVersion: '5' } };
  const html = renderHtml(p, { snapshots });
  for (const id of ['po-premise', 'po-model', 'po-data', 'po-rules', 'po-flows', 'po-logic', 'po-ports', 'po-copy', 'po-scenarios', 'po-stages', 'po-demo', 'po-backend']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.ok(html.includes('id="po-api-dlg"'));
  assert.ok(html.includes('class="api-chip"') && html.includes('data-api="#1"'));
  assert.ok(html.includes('<svg class="po-er"') && html.includes('<svg class="po-seq"'));
  assert.ok(!/alert\(1\)/.test(html), '快照裡的 script 被淨化掉');
  assert.ok(!html.includes('onerror'), '快照裡的事件屬性被拿掉');
  assert.equal(html.match(/<\/script>/g)?.length, html.match(/<script[\s>]/g)?.length, 'script 標籤成對，沒有被快照提早關掉');
  const print = renderHtml(p, { print: true });
  assert.ok(!print.includes('id="po-api-dlg"'), '列印版不放彈窗');
});

test('HTML：有說明的列舉值，名稱與說明鈕不分行；說明彈窗內文照常換行', () => {
  const p = poPlan();
  const status = p.po!.entities.find((e) => e.id === 'M3')!;
  status.values![0].note = '當天已領取';
  const html = renderHtml(p);
  assert.match(html, /<code>signed<\/code> <span class="nowrap">已簽<button[^>]*data-ui="help"/);
  assert.match(html, /<code>unsigned<\/code> 未簽/);
  assert.match(html, /\.ui-dialog\.ui-help-dialog\{[^}]*white-space:normal/);
});

test('HTML：沒有 po、也沒有後端文件連結時，輸出不多任何 PO 樣式或彈窗', () => {
  const p = poPlan();
  const plain: Plan = { ...p, po: undefined, works: p.works.map(({ ports: _ports, ...w }) => w), apis: p.apis.map(({ spec: _spec, ...a }) => a) };
  const html = renderHtml(plain);
  assert.ok(!html.includes('po-api-dlg') && !html.includes('.po '));
  assert.ok(!html.includes('共用規格'));
  const specOnly = renderHtml({ ...plain, apis: p.apis });
  assert.ok(specOnly.includes('id="po-api-dlg"'), '完整版只要有後端文件連結，也有 API 彈窗');
  assert.ok(!specOnly.includes('id="po-model"'));
});

test('render 會讀快照檔放進 HTML；PO 的長段落不受完整版排版檢查限制', () => {
  const dir = poFixtureDir();
  writeFileSync(join(dir, snapshotFileName('DEMO-7')), JSON.stringify({ '#1': { spec: 'https://example.com/spec/list', html: '<h2>清單欄位</h2>', capturedAt: '2026-12-03', sourceVersion: '5' } }));
  const p = poPlan();
  p.po!.premises[0].text = `${'欄位先依畫面需要自己定，'.repeat(15)}後端文件到了再做對照。`;
  const r = renderPlan(writePlan(dir, p), { compress: null });
  assert.deepEqual(r.errors, []);
  assert.ok(!r.warnings.some((w) => w.path.startsWith('apis[')), '快照已擷取，不再提醒');
  assert.ok(readFileSync(join(dir, 'plan.html'), 'utf8').includes('清單欄位'));
});

test('警告有固定代碼與對象，順序改了 id 也不變', () => {
  const p = poPlan();
  const ids = checkPo(p).warnings.map(warningId);
  assert.deepEqual(ids, ['backend-unmapped:M1.status', 'backend-unmapped:M1.reward', 'backend-unmapped:M2.amount']);
  p.po!.entities.reverse();
  assert.deepEqual(new Set(checkPo(p).warnings.map(warningId)), new Set(ids));
  p.po!.copy[0].keyStatus = 'pending';
  p.po!.flows[0].failures[0].mark = 'open';
  p.po!.dataNeeds[1].onError = '還沒定義';
  const more = checkPo(p).warnings.map(warningId);
  for (const id of ['copy-key-pending:K1', 'failure-open:F1.2', 'data-error-undefined:D2']) assert.ok(more.includes(id), id);
  for (const w of checkPo(p).warnings) assert.ok(w.code && w.code in PO_WARNING_CODES, w.message);
  assert.deepEqual(checkApiSnapshots(p.apis, {}).map(warningId), ['snapshot-missing:#1']);
  const dir = poFixtureDir();
  const r = checkPlan(writePlan(dir, poPlan()));
  assert.ok(r.warnings.filter((w) => w.path.startsWith('po.')).every((w) => w.code), 'checkPlan 保留代碼');
});

test('ER 圖與時序圖可以單獨輸出成 SVG；給了圖片位置 Markdown 才嵌圖', () => {
  const p = poPlan();
  const ds = poDiagrams(p);
  assert.deepEqual(ds.map((d) => d.name), ['er', 'flow-F1']);
  for (const d of ds) {
    assert.ok(d.svg.startsWith(`<svg class="po-`) && d.svg.includes(`width="${d.width}" height="${d.height}"`), d.name);
    assert.ok(d.svg.includes('<style>') && d.svg.includes('fill="var(--paper)"') && d.svg.endsWith('</svg>'), d.name);
    assert.ok(!d.svg.includes('min-width'), '單獨的 SVG 不帶網頁用的寬度設定');
  }
  assert.deepEqual(poDiagrams({ ...p, po: undefined }), []);
  const plain = renderSharedMarkdown(p, 'model');
  assert.ok(plain.includes('ER 圖只在 HTML 版') && !plain.includes('!['));
  const diagrams = { er: 'po-er.png', 'flow-F1': 'po-flow-F1.png' };
  const model = renderSharedMarkdown(p, 'model', { diagrams });
  assert.ok(model.includes('![資料模型關聯圖](po-er.png)') && !model.includes('ER 圖只在 HTML 版'));
  assert.ok(renderWorkMarkdown(p, 'T1', { diagrams }).includes('##### 送出簽到\n\n![送出簽到時序圖](po-flow-F1.png)'));
  assert.ok(renderMarkdown(p, { diagrams }).includes('![送出簽到時序圖](po-flow-F1.png)'));
  assert.ok(!renderWorkMarkdown(p, 'T1').includes('!['), '沒給圖片位置時不殘留上一次的設定');
});

test('checkPlanData 檢查記憶體中的計畫，結果和讀檔檢查相同', () => {
  const dir = poFixtureDir();
  const p = poPlan();
  const fromFile = checkPlan(writePlan(dir, p));
  const fromData = checkPlanData(poPlan(), dir);
  assert.deepEqual(fromData, fromFile);
  assert.ok(fromData.warnings.some((w) => w.code), 'PO 警告與快照警告都要有');
  const bad = poPlan();
  bad.apis[0].method = undefined;
  assert.equal(checkPlanData(bad, dir).ok, false, '欄位錯誤一樣擋下');
});

test('文案只要求所屬工作卡負責的端', () => {
  const missingApp = (p: Plan, po: Po) => { delete (po.copy[0].change as Record<string, string>).app; return p.works.find((w) => w.id === po.copy[0].work)!; };
  has(errorsOf((p, po) => { missingApp(p, po); }), /copy\[0\]\.change\.app/);
  const web = errorsOf((p, po) => { missingApp(p, po).ports = ['web']; });
  assert.ok(!web.some((x) => /copy\[0\]\.change\.app/.test(x)), web.join('\n'));
});

test('畫面寫明沒有設計稿時，工作卡不必綁設計節點', () => {
  // 範例計畫的卡片都沒綁節點；補上規則帳才會跑設計節點檢查
  has(errorsOf((p) => { p.ledger ??= []; }), /畫面 S1 沒有設計稿節點/);
  const ok = errorsOf((p, po) => { p.ledger ??= []; for (const s of po.screens) s.noDesign = '沿用既有後台頁，以規格截圖為準'; });
  assert.ok(!ok.some((x) => /沒有設計稿節點/.test(x)), ok.join('\n'));
});
