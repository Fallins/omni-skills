import test from 'node:test';
import assert from 'node:assert/strict';
import {poPlan} from './fixtures/po-plan.ts';
import {uiCheck} from '../../skills/plan-change/scripts/plan-ui-check.ts';
import {changeLine} from '../../skills/plan-change/scripts/plan-ui.ts';
import {validatePlan} from '../../skills/plan-change/scripts/plan-schema.ts';
import {checkLedger} from '../../skills/plan-change/scripts/plan-coverage.ts';
import {renderHtml, renderMarkdown} from '../../skills/plan-change/scripts/plan-render.ts';

test('card size counts inherited rules once per owner at the 40/41 boundary', () => {
  const p=poPlan();
  const rules=Array.from({length:41},(_,i)=>({id:'S1-'+String(i+1).padStart(4,'0'),doc:'calendar.md',heading:'日期',text:'日期格式',hash:'a'.repeat(12),parent:i?'S1-0001':undefined}));
  p.ledger=[{rule:rules[0].id,status:'info',covers:'children',works:['T1','T2'],note:'日期格式'}];
  const warnings=(count:number)=>checkLedger(p,rules.slice(0,count)).warnings.filter(w=>w.code==='ledger-large-work');
  assert.deepEqual(warnings(40),[]);
  assert.deepEqual(warnings(41).map(w=>w.subject).sort(),['T1','T2']);
});

test('displayed status totals must follow the glossary and omit zero counts',()=>{
  const check=(s:string)=>uiCheck('<span class="rule-stats">'+s+'</span>').filter(e=>e.rule==='status-order');
  assert.equal(check('新增 1、調整 2、待確認 3、已符合 1、說明 1').length,0);
  for(const s of ['說明 1、調整 2','新增 0','調整 2、調整 1']) assert.equal(check(s).length,1,s);
});

test('a change needs one block for the present and another for the target',()=>{
  const row=(body:string)=>'<li class="card-rule-line"><span data-status="change">✎調整</span>'+body+'</li>';
  const issues=(body:string)=>uiCheck(row(body)).filter(i=>i.rule==='change-line');
  assert.equal(issues('現在：<span>舊</span> → 改成：<span>新</span>').length,1);
  assert.equal(issues(changeLine('舊','新')).length,0);
  assert.match(changeLine('舊','新'),/<div data-change="now">[^]*?<\/div><div data-change="target">/);
});

test('each blocker has its own list item linking to the corresponding question',()=>{
  const p=poPlan(), w=p.works[0];
  p.questions=[{...p.questions[0],id:'Q1'},{...p.questions[0],id:'Q2'}]; w.blockedBy=['Q1','Q2'];
  assert.match(renderMarkdown(p), /- 卡住的問題\n  - <a href="#Q1"[^\n]+\n  - <a href="#Q2"/);
  const block=renderHtml(p).match(/<dd data-block="blocked"[^>]*>([^]*?)<\/dd>/)![1];
  assert.match(block,/<ul>[^]*<li><a [^>]*#Q1[^]*?<\/li><li><a [^>]*#Q2[^]*?<\/li>[^]*<\/ul>/);
});

test('report adjacent fullwidth punctuation in any string including nested lists',()=>{
  const p=poPlan();
  p.works[0].summary='說明。。';p.works[0].acceptance=['項目。，下一項','標記「範例」，然後繼續……'];
  const issues=validatePlan(p,'.').filter(i=>i.message.includes('標點'));
  assert.deepEqual(issues.map(i=>i.path).sort(),['works[0].acceptance[0]','works[0].summary']);
});

test('joining independently punctuated work conditions keeps one sentence boundary',()=>{
  const p=poPlan(),w=p.works[0];w.start='資料齊全。';w.startNote='可以開始。';
  for(const output of [renderHtml(p),renderMarkdown(p)]) {
    assert.doesNotMatch(output,/資料齊全。。/);assert.match(output,/資料齊全。可以開始。/);
  }
});
