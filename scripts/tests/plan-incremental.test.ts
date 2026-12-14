import test from 'node:test';
import assert from 'node:assert/strict';
import {poPlan} from './fixtures/po-plan.ts';
import {renderHtml} from '../../skills/plan-change/scripts/plan-render.ts';
import {uiCheck} from '../../skills/plan-change/scripts/plan-ui-check.ts';
import type {SpecRule} from '../../skills/plan-change/scripts/plan-schema.ts';

const outer={key:'period',title:'日期區間'}, inner={key:'clock',title:'顯示時間'};
const rules:SpecRule[]=[[outer],[outer,inner],[outer],[outer,inner],[outer]].map((groups,i)=>({
  id:'S1-000'+(i+1),doc:'calendar.md',heading:'月曆',groups,text:'日期條件'+i,hash:'a'.repeat(12),
  media:[{src:'img/calendar.png',label:'月曆'}],
}));
function reader() {
  const p=poPlan();
  p.ledger=rules.map((r,i)=>({rule:r.id,status:i===0?'info':i>=3?'same':'change',works:['T1'],keep:i>=3,change:'更新日期',now:{text:'保留日期',evidence:[]}}));
  return renderHtml(p,{rules});
}
test('work changes and retained behavior show the source parent first and inherit its gallery',()=>{
  const html=reader();
  for(const block of ['changes','keep']){
    const marker='data-block="'+block+'"';
    const start=html.search(new RegExp('<(?:div|details)[^>]+ '+marker));
    assert.ok(start>=0,block);
    const s=html.slice(html.indexOf(marker,start)+marker.length).split(/data-block="[^"]+"/,1)[0];
    assert.ok(s.indexOf('日期區間')>=0 && s.indexOf('日期區間')<s.indexOf('顯示時間'),block);
    assert.equal((s.match(/src="img\/calendar.png"/g)??[]).length,1,block);
    assert.equal((s.slice(s.indexOf('顯示時間')).match(/設計未確認/g)??[]).length,0);
  }
});
test('the header, work card, filtered rows and removal list reflect one confirmed baseline',()=>{
  const p=poPlan();
  p.ledger=rules.map(r=>({rule:r.id,status:'add',change:'顯示日期',works:['T1']}));
  const snap=(i:number)=>({rule:rules[i],conclusion:p.ledger![i]});
  const old={...snap(1),rule:{...rules[1],text:'上一次的日期格式'}};
  const deleted={...snap(2),rule:{...rules[2],id:'S1-0099',text:'保留舊入口'}};
  const picture={...snap(3),rule:{...rules[3],media:[{src:'img/old.png',label:'先前月曆'}]}};
  p.ruleUpdates={versions:[{doc:'calendar.md',title:'月曆',before:1,after:2}],changes:[
    {id:rules[0].id,kind:'added',after:snap(0)},
    {id:rules[1].id,kind:'changed',before:old,after:snap(1)},
    {id:rules[3].id,kind:'changed',before:picture,after:snap(3)},
    {id:deleted.rule.id,kind:'removed',before:deleted},
  ]};
  const html=renderHtml(p,{rules});
  assert.match(html,/新增 1、修改 2、刪除 1/);
  assert.match(html,/本次更新 4 條/);
  assert.match(html,/本次更新（4）/);
  assert.ok(html.includes('上一次的日期格式') && html.includes('保留舊入口') && html.includes('本次刪除'));
  assert.match(html,/id="rule-S1-0002"[^>]*data-rule-filters="[^"]*updated/);
  assert.doesNotMatch(html,/id="rule-S1-0005"[^>]*data-rule-filters="[^"]*updated/);
  const oldImage=html.indexOf('src="img/old.png"');
  const nextImage=html.indexOf('src="img/calendar.png"',oldImage);
  assert.ok(oldImage > 0 && nextImage > oldImage);
  assert.match(html.slice(html.lastIndexOf('<button',nextImage),nextImage), /data-i="1"/, 'current picture opens its own slide');

  p.ruleUpdates.changes=[];
  const reset=renderHtml(p,{rules});
  assert.ok(!reset.includes('data-update-mark') && !reset.includes('本次刪除'));
});
test('ui-check compares rendered source order and parent images independently',()=>{
  const group=(id:string,parent:string,img:string)=>'<section data-source-group="'+id+'" data-source-parent="'+parent+'">'+(img?'<figure class="review-media"><img src="'+img+'"></figure>':'')+'</section>';
  const list=(body:string)=>'<div data-source-order="a b">'+body+'</div>';
  const a=group('a','','x.png'), b=group('b','a','y.png');
  assert.deepEqual(uiCheck(list(a+b)),[]);
  const bSibling=group('b','','y.png');
  const reversed='<div data-canonical-source-order="a b"></div><div data-source-order="b a">'+bSibling+a+'</div>';
  assert.ok(uiCheck(reversed).some(x=>x.rule==='source-group-order'));
  assert.ok(uiCheck(list(b+a)).some(x=>x.rule==='source-group-order'));
  assert.ok(uiCheck(list(a+group('b','a','x.png'))).some(x=>x.rule==='inherited-image'));
  // 共用的內嵌圖沒有 src，用 data-plan-img 編號判斷是不是同一張。
  const shared=(id:string,parent:string,n:string)=>'<section data-source-group="'+id+'" data-source-parent="'+parent+'"><figure class="review-media"><img data-plan-img="'+n+'"></figure></section>';
  assert.deepEqual(uiCheck(list(shared('a','','0')+shared('b','a','1'))),[]);
  assert.ok(uiCheck(list(shared('a','','0')+shared('b','a','0'))).some(x=>x.rule==='inherited-image'));
});


test('the source map shows only artwork introduced by a child group', () => {
  const plan=poPlan();
  const withOwn=rules.map((r,i)=>i===1 ? {...r,media:[...r.media!,{src:'img/selected.png',label:'選取日期'}]} : r);
  plan.ledger=rules.map(r=>({rule:r.id,status:'info',note:'日期說明'}));
  const html=renderHtml(plan,{rules:withOwn});
  const source=html.split('<div class="spec-map" data-ledger-map')[1].split('data-page=')[0];
  assert.equal((source.match(/src="img\/calendar.png"/g)??[]).length,1);
  assert.equal((source.match(/src="img\/selected.png"/g)??[]).length,1);
  const child=source.slice(source.indexOf('data-source-parent="rg-'));
  assert.ok(child.includes('img/selected.png'));
  assert.ok(!child.includes('設計未確認'));
});

function revisedCalendar(captionOnly = false) {
  const plan = poPlan();
  const plain = rules.map(rule => ({ ...rule, groups: [], heading: '日期清單' }));
  plan.ledger = plain.map(rule => ({rule:rule.id, status:'add', change:'顯示月份。', works:['T1']}));
  const snap = (i:number) => ({rule:plain[i], conclusion:plan.ledger![i]});
  const changed = {...plain[1], text:'先前的日期。'};
  const oldArt = [{src: captionOnly ? 'img/calendar.png' : 'img/previous.png', label:'先前圖說'}];
  const removed = {...plain[4], id:'S1-0099', text:'舊日期入口。'};
  plan.ruleUpdates = {versions:[{doc:'calendar.md',title:'月曆',before:1,after:2}],changes:[
    {id:plain[0].id,kind:'added',after:snap(0)},
    {id:plain[1].id,kind:'changed',before:{...snap(1), rule:{...changed,media:oldArt}},after:snap(1)},
    {id:plain[2].id,kind:'changed',before:{...snap(2), rule:{...plain[2],media:oldArt}},after:snap(2)},
    {id:removed.id,kind:'removed',before:{...snap(4),rule:removed}},
  ]};
  return renderHtml(plan,{rules:plain});
}

test('version badges distinguish four source changes and reconcile the header with filtered rows', () => {
  const html=revisedCalendar(), map=html.split('<div class="spec-map" data-ledger-map')[1];
  const rows=[...map.matchAll(/<article\b[^>]*data-rule-id="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)];
  for (const [id,label] of [['S1-0001','本次新增'],['S1-0002','本次修改'],['S1-0003','本次換圖'],['S1-0099','本次刪除']]) {
    assert.ok(rows.find(([,key])=>key===id)?.[2].includes('>'+label+'</span>'),id);
  }
  assert.ok(!rows.find(([,id])=>id==='S1-0004')?.[2].includes('data-update-mark'));
  assert.match(html,/新增 1、修改 2、刪除 1/);
  assert.match(html,/本次更新（4）/);
  assert.deepEqual(uiCheck(html),[]);
  assert.match(revisedCalendar(true).split('id="rule-S1-0003"')[1].split('</article>')[0],/>本次修改<\/span>/);
  for(const [wrong,rule] of [[html.replaceAll('>本次換圖</span>','>本次更新</span>'),'update-label'],
    [html.replace('新增 1、修改 2、刪除 1','新增 1、修改 1、刪除 1'),'update-totals']]) {
    assert.ok(uiCheck(wrong).some(issue=>issue.rule===rule),rule);
  }
});

test('a section without a subheading has one named disclosure with its own review box', () => {
  const section=revisedCalendar().split('<div class="spec-map" data-ledger-map')[1].split('<section data-removed')[0];
  assert.doesNotMatch(section,/本節規則/);
  assert.match(section,/繼續核對：日期清單 →/);
  assert.equal((section.match(/<summary\b/g)??[]).length,1);
  assert.equal((section.match(/class="sm-done"/g)??[]).length,1);
  const sample='<details data-rule-section><summary>日期清單</summary><div data-review-group><summary data-rule-group="g" data-group-title="本節規則">本節規則</summary></div></details>';
  assert.ok(uiCheck(sample).some(i=>i.rule==='redundant-group'));
  assert.ok(uiCheck('<button data-ui="continue">繼續核對：本節規則 →</button>').some(i=>i.rule==='continue-name'));
});

test('removed rules use the common rule grid and carry the previous decision and affected work',()=>{
  const html=revisedCalendar(), section=html.split('<section data-removed')[1].split('</section>')[0];
  for(const label of ['舊原文','原結論','受影響的工作卡']){
    assert.ok(section.includes('data-column="'+label+'"'),label);
    assert.ok(section.includes('>'+label+'</span>'),label);
  }
  assert.match(section,/class="rule-row"[^>]*data-ui-row/);
  assert.match(section,/本次刪除[\s\S]*舊日期入口。[\s\S]*顯示月份。[\s\S]*href="#T1"/);
  assert.ok(uiCheck(html.replace('data-column="原結論"','data-column="目前"')).some(i=>i.rule==='removed-row'));
});
