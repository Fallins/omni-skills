import assert from 'node:assert/strict';
import test from 'node:test';
import { jsonTreeHtml, parseLooseJson } from '../../skills/plan-change/scripts/plan-po-render.ts';
import { renderHtml } from '../../skills/plan-change/scripts/plan-render.ts';
import { poPlan } from './fixtures/po-plan.ts';

test('parseLooseJson: strict JSON, comments, trailing commas; non-JSON is undefined', () => {
  assert.deepEqual(parseLooseJson('{"a":1}'), { a: 1 });
  assert.deepEqual(parseLooseJson('{\n  "a": 1, // 金額\n  /* 說明 */ "b": "http://x//y",\n}'), { a: 1, b: 'http://x//y' });
  assert.deepEqual(parseLooseJson('[1,2,]'), [1, 2]);
  assert.equal(parseLooseJson('GET /checkin/list'), undefined);
  assert.equal(parseLooseJson('{ code: 0 }'), undefined);
});

test('jsonTreeHtml: nested values become collapsible nodes; first two levels open; text escaped', () => {
  const html = jsonTreeHtml({ data: { list: [{ id: 1, name: '<b>' }] }, ok: true, none: null, empty: [] });
  assert.match(html, /^<details class="jn" open><summary><span class="jb">\{<\/span><span class="jc">4 個欄位<\/span>/);
  assert.match(html, /<span class="jk">"data"<\/span>: <span class="jb">\{/);
  // 第三層（list）預設收起
  assert.match(html, /<details class="jn"><summary><span class="jk">"list"<\/span>: <span class="jb">\[<\/span><span class="jc">1 項<\/span>/);
  assert.match(html, /<span class="jv string">"&lt;b&gt;"<\/span>/);
  assert.match(html, /<span class="jv boolean">true<\/span>/);
  assert.match(html, /<span class="jv null">null<\/span>/);
  assert.match(html, /<span class="jk">"empty"<\/span>: <span class="jb">\[\]<\/span>/);
});

test('dialog script receives the helpers as self-contained functions', () => {
  const html = renderHtml(poPlan(), { snapshots: { '#1': { spec: 'https://example.com/spec/list', html: '<h2>回應</h2><pre>{"a":1}</pre>', capturedAt: '2026-01-01T00:00:00Z', sourceVersion: '3' } } });
  const script = html.slice(html.lastIndexOf('<script>(function apiDialogScript'));
  assert.match(script, /function parseLooseJson/);
  assert.match(script, /function jsonTreeHtml/);
  assert.match(html, /data-fold="open"[^>]*data-ui="dialog-tool">全部展開/);
});
