import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { poFixtureDir, poPlan } from './fixtures/po-plan.ts';
import { snapshotFileName } from '../../skills/plan-change/scripts/plan-po.ts';

const cli = fileURLToPath(new URL('../../skills/plan-change/scripts/plan.ts', import.meta.url));
const op = (operation: string) => '<h3>' + operation + '</h3>';
const block = (label: string, body: object) => '<h4>' + label + '</h4><pre><code>' + JSON.stringify(body) + '</code></pre>';
const target = op('POST /checkin/submit'), other = op('POST /checkin/other');
const request = block('請求範例', { date: 1 }), response = block('回應範例', { date: 1 });
const schema = block('請求 JSON Schema', { type: 'object', properties: {}, additionalProperties: false });

const cases = [
  { name: 'explicit request on the target operation in a shared document', html: '<h2>簽到服務</h2>'+other+schema+target+request, verified: true },
  { name: 'request on a different path', html: target+response+other+request },
  { name: 'request on the same path but different method', html: target+response+op('GET /checkin/submit')+request },
  { name: 'response on the right operation is not request evidence', html: target+response },
  { name: 'direction heading without operation identity', html: request },
  { name: 'operation mentioned only in prose', html: '<p>POST /checkin/submit</p>'+request },
  { name: 'closed schema on the other method cannot disprove the field', html: target+response+op('GET /checkin/submit')+schema },
  { name: 'unrecognized operation boundary', html: target+response+'<h3>其他操作</h3>'+request },
  { name: 'status-specific responses', field: 'response.date', html: target+'<h4>200 OK</h4>'+block('回應範例',{date:1})+'<h4>404</h4>'+block('回應範例',{error:1}) },
  { name: 'media-specific examples with no selected content type', html: target+'<h4>application/json</h4>'+request+'<h4>text/plain</h4>'+block('請求範例',{text:''}) },
  { name: 'unqualified field on both request and response', field:'date', html:target+request+response },
  { name: 'repeated operation sections may describe different response variants', field:'response.date', html:target+response+target+block('回應範例',{error:1}) },
  { name: 'status metadata on the JSON block', html:target+request.replace('<pre>','<pre data-status="400">') },
  { name: 'second unpartitioned representation next to the operation', html:target+request+'<h3>multipart/form-data</h3>'+block('請求範例',{upload:true}) },
  { name: 'repeated representations within a single operation', html:target+request+block('請求範例',{upload:true}) },
  { name: 'event on the target subscription', method:'WS', field:'event.date', html:op('WS /checkin/submit')+block('事件範例',{date:1}), verified:true },
] as const;

for (const item of cases) test(item.name, t => {
  const dir = poFixtureDir();
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const plan = poPlan(), api = plan.apis[1];
  if ('method' in item) api.method = item.method;
  api.spec = 'https://example.org/contracts';
  const refs = plan.works[0].resourceReview!.apis;
  assert.ok(Array.isArray(refs));
  const field = 'field' in item ? item.field : 'request.date';
  refs.find(r => r.id === api.id)!.fields = [field];
  writeFileSync(join(dir,snapshotFileName(plan.ticket)), JSON.stringify({
    [api.id]: {spec:api.spec, sourceVersion:'1', capturedAt:'2026-01-01', html:item.html},
  }));
  const file = join(dir,'sample.json');
  writeFileSync(file, JSON.stringify(plan));
  const run = (action:string) => JSON.parse(execFileSync(process.execPath,[cli,action,file],{encoding:'utf8'}));
  const result = run('validate');
  assert.deepEqual(result.errors, []);
  assert.equal(result.warnings.some((w:{code:string;subject:string}) =>
    w.code==='api-field-unverified' && w.subject==='T1:#2:'+field), !('verified' in item));
  if (item.name==='request on a different path') {
    const render = () => run('render').files.map((f:string) => readFileSync(f,'utf8'));
    const [md,html] = render();
    for(const output of [md,html]) assert.match(output, /<code>request\.date<\/code><small>未驗證 #2 request\.date/);
    assert.deepEqual(render(), [md,html]);
  }
});

const claims = op('POST /check-in/claims');
const alternate = op('POST /check-in/other');
for (const [name, html, expected] of [
  ['request only on another path', claims + response + alternate + request, 'unknown'],
  ['request only on another method', claims + response + op('GET /check-in/claims') + request, 'unknown'],
  ['response only', claims + response, 'unknown'],
  ['no snapshot', '', 'unknown'],
  ['request on the target', alternate + schema + claims + request, 'present'],
  ['closed request on the target', alternate + request + claims + schema, 'absent'],
] as const) test('model mapping: ' + name, t => {
  const dir = poFixtureDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const plan = poPlan(), api = plan.apis[1], po = plan.po!;
  api.path = '/check-in/claims';
  api.spec = 'https://example.org/contracts';
  const refs = plan.works[0].resourceReview!.apis;
  assert.ok(Array.isArray(refs));
  refs.find(ref => ref.id === api.id)!.fields = ['request.date'];
  po.entities[0].fields!.push({ code: 'date', name: '日期', type: 'int', required: true, screens: ['S1'] });
  po.rules[0].basis.push('M1.date');
  po.backend!.mappings.push({ field: 'M1.date', api: api.id, path: 'request.date' });
  if (html) writeFileSync(join(dir, snapshotFileName(plan.ticket)), JSON.stringify({
    [api.id]: { spec: api.spec, sourceVersion: '1', capturedAt: '2026-01-01', html },
  }));
  const file = join(dir, 'sample.json');
  writeFileSync(file, JSON.stringify(plan));
  const run = (action: string) => {
    const processResult = spawnSync(process.execPath, [cli, action, file], { encoding: 'utf8' });
    assert.equal(processResult.status, expected === 'absent' ? 1 : 0, processResult.stderr || processResult.stdout);
    return JSON.parse(processResult.stdout);
  };
  const result = run('validate');
  if (expected === 'absent') {
    assert.match(result.errors[0].message, /T1.*#2.*request\.date.*封閉契約矛盾/);
    assert.equal(run('render').ok, false);
    return;
  }
  assert.deepEqual(result.errors, []);
  const warning = result.warnings.some((w: {code: string; subject: string}) =>
    w.code === 'api-field-unverified' && w.subject === 'T1:#2:request.date');
  const render = (): Buffer[] => run('render').files.map((path: string) => readFileSync(path));
  const outputs = render();
  assert.equal(outputs.length, 2);
  assert.deepEqual(render(), outputs);
  for (const bytes of outputs) {
    const text = bytes.toString('utf8');
    assert.match(text, /<code>request\.date<\/code>/);
    const marked = /<code>request\.date<\/code><small>未驗證 #2 request\.date/.test(text);
    assert.deepEqual({ warning, marked }, { warning: expected === 'unknown', marked: expected === 'unknown' });
  }
});
