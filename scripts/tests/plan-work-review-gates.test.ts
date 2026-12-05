import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {poPlan,poFixtureDir} from './fixtures/po-plan.ts';
import {checkPo,snapshotFileName} from '../../skills/plan-change/scripts/plan-po.ts';
import {projectWorkPo} from '../../skills/plan-change/scripts/plan-po-render.ts';
import {checkPlanData,renderPlan} from '../../skills/plan-change/scripts/plan.ts';

test('stage screen coverage uses the union, rejects contradictions and requires evidence for exclusivity',()=>{
  const p=poPlan(), po=p.po!, stage=po.stages[0], scenario=po.scenarios[0];
  const status=()=>checkPo(p);
  const owns=()=>projectWorkPo(p,p.works[1]).owned.includes(scenario);
  stage.works=['T2']; stage.scenarios=[scenario.id];
  scenario.screens=['S1'];
  assert.ok(owns());
  scenario.screens=['S2'];
  assert.match(status().errors.map(i=>i.message).join(),/G1.*X1.*T2.*S2/);
  assert.ok(!owns());
  p.works[0].screens=['S2']; stage.works=['T1','T2']; scenario.screens=['S1','S2'];
  assert.equal(status().errors.length,0);
  assert.ok(projectWorkPo(p,p.works[1]).shared.includes(scenario));
  stage.works=['T2']; p.works[1].screens=[];
  assert.ok(status().warnings.some(i=>i.code==='stage-screens-unverified'));
  assert.ok(!owns());
  scenario.screens=[]; p.works[1].screens=['S1'];
  assert.ok(!owns());
});

test('mapped fields cannot disappear and only endpoint-specific structured examples verify additional paths',t=>{
  const dir=poFixtureDir(); t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const p=poPlan(), work=p.works[1], refs=work.resourceReview!.apis;
  assert.ok(Array.isArray(refs));
  refs[0].fields=['fixture.nonexistentField'];
  const check=()=>checkPlanData(p,dir);
  assert.match(check().errors.map(i=>i.message).join(),/T2.*#1.*data.list\[\].dayIndex/);
  refs[0].fields=['data.list[].dayIndex','request.rows[].key','response.rows[].key','response.rows.key','event.rows[].key'];
  const snapshots={ '#1':{spec:p.apis[0].spec,capturedAt:'2026-01-01',sourceVersion:'1',html:'<h2>GET /checkin/list</h2><h3>請求範例</h3><pre>{"rows":[{"key":1}]}</pre>'},
    '#2':{spec:p.apis[1].spec,capturedAt:'2026-01-01',sourceVersion:'1',html:'<h3>回應範例</h3><pre>{"rows":[{"key":1}]}</pre>'}};
  const path=join(dir,snapshotFileName(p.ticket));
  writeFileSync(path,JSON.stringify(snapshots));
  const warnings=()=>check().warnings.filter(i=>i.code==='api-field-unverified' && i.subject?.startsWith('T2:')).map(i=>i.subject);
  assert.deepEqual(warnings(),['T2:#1:data.list[].dayIndex','T2:#1:response.rows[].key','T2:#1:response.rows.key','T2:#1:event.rows[].key']);
  snapshots['#1'].spec='https://example.org/previous';
  writeFileSync(path,JSON.stringify(snapshots));
  assert.ok(warnings().includes('T2:#1:request.rows[].key'));
});

test('a closed contract can reject an extra path while a partial schema or an example cannot',t=>{
  const dir=poFixtureDir(); t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const p=poPlan(), refs=p.works[1].resourceReview!.apis;
  assert.ok(Array.isArray(refs));
  refs[0].fields.push('response.rows[].missing');
  const schema={type:'object',properties:{rows:{type:'array',items:{type:'object',properties:{key:{type:'string'}},additionalProperties:false}}}};
  const write=()=>writeFileSync(join(dir,snapshotFileName(p.ticket)),JSON.stringify({'#1':{
    spec:p.apis[0].spec,sourceVersion:'1',capturedAt:'2026-01-01',html:'<h2>GET /checkin/list</h2><h3>回應 JSON Schema</h3><pre>'+JSON.stringify(schema)+'</pre>'}}));
  write();
  assert.match(checkPlanData(p,dir).errors.map(i=>i.message).join(),/T2.*#1.*response.rows\[\].missing/);
  schema.properties.rows.items.additionalProperties=true; write();
  const result=checkPlanData(p,dir);
  assert.deepEqual(result.errors,[]);
  assert.ok(result.warnings.some(i=>i.subject==='T2:#1:response.rows[].missing'));
});

test('copy sharing needs key usage, conflicting source fails and insufficient ownership is traceable in output',t=>{
  const dir=poFixtureDir();t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const p=poPlan(), other=p.works[1], review=other.resourceReview!;
  p.po!.logic=[];
  const quote=other.name+'只調整欄寬，沒有文案，不呼叫 API。';
  writeFileSync(join(dir,'guide.md'),'## '+other.name+'\n'+quote);
  review.apis={reason:'只調整欄寬。',quote,source:'guide.md'};
  review.translations=['K1'];
  const check=()=>checkPlanData(p,dir);
  assert.match(check().errors.map(i=>i.message).join(),/T2.*K1.*guide.md/);
  review.apis={...review.apis,quote:'不呼叫 API。'};
  assert.ok(check().warnings.some(i=>i.code==='copy-owner-unverified' && i.subject==='T2:K1'));
  const file=join(dir,'sample.json');writeFileSync(file,JSON.stringify(p));
  const result=renderPlan(file);
  assert.ok(result.ok,JSON.stringify(result.errors));
  for(const out of result.files) assert.match(readFileSync(out,'utf8'),/未驗證[^<\n]*K1/);
  other.summary+=' 使用既有 checkin.button。';
  assert.ok(!check().warnings.some(i=>i.subject==='T2:K1'));
  assert.deepEqual(check().errors,[]);
});

test('two detail panels use the available width, single panel fills it and long content stays inside', {
  skip:spawnSync('agent-browser',['--version']).status!==0 && 'browser unavailable',
}, t=>{
  const dir=mkdtempSync(join(tmpdir(),'panel-fit-'));
  const run=(...args:string[])=>execFileSync('agent-browser',['--session',basename(dir),'--allow-file-access',...args],{encoding:'utf8'});
  t.after(()=>{try{run('close')}finally{rmSync(dir,{recursive:true,force:true})}});
  const css=readFileSync(new URL('../../skills/plan-change/scripts/plan-work-card.css',import.meta.url),'utf8');
  const file=join(dir,'panel.html');
  writeFileSync(file,'<meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box} :root{--s3:12px;--s2:8px} [hidden]{display:none!important} pre{white-space:pre-wrap;overflow-wrap:anywhere}'+css+'</style><main class="work-card-v6"><div class="card-panels"><div class="ui-panel"><pre>'+'long'.repeat(200)+'</pre><button>收合</button></div><div class="ui-panel"><p>短</p><button>收合</button></div></div></main>');
  run('open',pathToFileURL(file).href);
  for(const [viewport,available,stack] of [[320,280,true],[375,335,true],[1024,578,true],[1280,834,false],[1440,994,false],[1440,550,true]] as const){
    run('set','viewport',String(viewport),'900');
    const actual=JSON.parse(run('--json','eval',`(()=>{
      const box=document.querySelector('.card-panels');box.style.width='${available}px';
      const [a,b]=box.children;b.hidden=true;
      const single=Math.abs(a.offsetWidth-box.clientWidth)<=1;b.hidden=false;
      const x=a.getBoundingClientRect(),y=b.getBoundingClientRect();
      return {single,stack:y.top>=x.bottom,aligned:y.top>=x.bottom || (x.height===y.height && a.lastChild.offsetTop===b.lastChild.offsetTop),overflow:document.documentElement.scrollWidth>innerWidth};
    })()`)).data.result;
    assert.deepEqual(actual,{single:true,stack,aligned:true,overflow:false},String(viewport));
  }
});
