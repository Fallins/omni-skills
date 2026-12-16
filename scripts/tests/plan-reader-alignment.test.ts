import { strict as assert } from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { renderHtml } from '../../skills/plan-change/scripts/plan-render.ts';
import { batchFlowCss, bindBatchFlows, renderBatchFlow } from '../../skills/plan-change/scripts/plan-batch-flow.ts';
import { tokenCss } from '../../skills/plan-change/scripts/plan-ui.ts';
import { checkLedger } from '../../skills/plan-change/scripts/plan-coverage.ts';
import { poPlan } from './fixtures/po-plan.ts';

test('one stage with identical start conditions and only deferred handoffs needs review', () => {
  const plan = poPlan();
  plan.works[0].dependsOn = [];
  plan.works[1].dependsOn = [{id:'T1',later:true,note:'日期'}];
  for (const w of plan.works) w.start = '有測資即可開工';
  const warnings = () => checkLedger(plan,[]).warnings.filter(x=>x.code==='ledger-handoff');
  assert.equal(warnings().length,1);
  plan.works[1].start = '可先用日期範例繪圖，聯測時再取實際日期';
  assert.deepEqual(warnings(),[]);
});

test('the same reader preserves diagrams, API examples and readable rule rows across pages', {
  skip: spawnSync('agent-browser',['--version']).status !== 0 && 'browser unavailable'
}, async t => {
  const dir = mkdtempSync(join(tmpdir(),'reader-'));
  const file = join(dir,'plan.html');
  const run = (...args:string[]) => execFileSync('agent-browser',['--session',basename(dir),...args],{encoding:'utf8'});
  const check = (code:string) => JSON.parse(run('--json','eval',code)).data.result;
  t.after(() => {run('close');rmSync(dir,{recursive:true,force:true})});
  const p = poPlan();
  p.works[0].dependsOn=[];
  p.works[1].dependsOn=[{id:'T1',later:true,note:'共用月曆入口'}];
  const rule={id:'S1-0001',doc:'main.md',heading:'日期',text:'顯示日期',hash:'abcd'};
  p.ledger=[{rule:rule.id,works:['T1'],status:'add',change:'顯示日期',pseudo:'showDate()',question:'Q1'},
    {rule:'S1-0002',status:'question',question:'Q1'}];
  const api=p.apis.find(a=>a.id==='#2')!;
  api.spec='https://example.org/calendar';
  delete p.apis.find(a=>a.id==='#3')!.spec;
  const snapshot='<h3>月曆</h3><table><tr><td>Request</td><td><pre>{"d":2}</pre></td></tr>'+
    '<tr><td><p>Response</p></td><td><pre>{\n"nested": {\n"value": "example" // keep me\n"day": 1\n}\n}</pre><p>完整備註</p></td></tr></table>';
  p.po!.copy.push({ ...p.po!.copy[0], id:'K2', before:'今天', after:'今天',
    keys:{web:'calendar.today',app:'calendar_today'},change:{web:'reuse',app:'reuse'} });
  p.works[0].resourceReview!.translations=['K1','K2'];
  p.ledger[0].annotations = [
    { mark:'suggest', text:'打開月曆時選取本日。', label:'顯示', copyIds:['K2'] },
    { mark:'done', text:'跨月行為同', ruleRef:{ id:'S1-0002', title:'跨月日期' } },
  ];
  writeFileSync(file,renderHtml(p,{rules:[rule,{...rule,id:'S1-0002',heading:'月份',groups:[{key:'month',title:'跨月'}],text:'跨月日期'}],resourceWarnings:[],snapshots:{'#2':{spec:api.spec,html:snapshot,sourceVersion:'1',capturedAt:'2026-01-01'}}}));
  run('--allow-file-access','open',pathToFileURL(file).href);
  check('window.go = id => document.querySelector(\'.toc a[href="#\'+id+\'"]\').click(); true');
  await t.test('same question returns to each originating row; work and direct entry offer exact choices',()=>{
    for(const id of ['rule-S1-0001','rule-S1-0002']){
      assert.deepEqual(check(`(()=>{go('spec-map');const row=document.getElementById('${id}');row.querySelector('a[href="#Q1"]').click();
        const q=document.querySelector('#Q1');const back=q.querySelector('[data-return-spec]');
        const result=[location.hash,!!q.querySelector('a[href="#T1"]'),back?.getAttribute('href')];back?.click();
        return [...result,location.hash,!!row.getClientRects().length]})()`),['#Q1',true,'#'+id,'#'+id,true]);
    }
    const choices = "[...document.querySelectorAll('#Q1 [data-spec-choices] a')].map(a=>a.hash)";
    check(`(()=>{go('T1');document.querySelector('#T1 a[href="#Q1"]').click();return true})()`);
    assert.deepEqual(check(choices), ['#rule-S1-0001','#rule-S1-0002']);
    run('open','about:blank');
    run('open',pathToFileURL(file).href+'#Q1');
    assert.deepEqual(check(choices), ['#rule-S1-0001','#rule-S1-0002']);
    check('window.go = id => document.querySelector(\'.toc a[href="#\'+id+\'"]\').click(); true');
  });
  await t.test('table Response folds independently even with non-JSON and restores both openers',()=>{
    for (const [id,tag] of [['po-flows','g'],['T1','a']]) {
      assert.deepEqual(check(`(async()=>{
        go("${id}");
        const b=document.querySelector('#${id} ${tag}[data-api="#2"]');
        for(let fold=b.closest('details');fold;fold=fold.parentElement.closest('details')) fold.open=true;
        b.focus();b.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
        const d=document.querySelector("dialog[open]"), out=[];
        const part=[...d.querySelectorAll("summary")].find(s=>s.textContent.trim()==='Response');
        if(part){
          part.click();out.push(!part.parentElement.open);
          part.click();out.push(part.parentElement.open && part.parentElement.textContent.includes('example') && part.parentElement.textContent.includes('完整備註'));
        }
        const nested=part?.parentElement?.querySelector('.jtree .jn .jn');
        out.push(!!nested && nested.textContent.includes('keep me'));
        d.close();await new Promise(r=>setTimeout(r,80));out.push(document.activeElement===b);return out
      })()`),[true,true,true,true]);
    }
  });
  await t.test('API without a document keeps the work card active',()=>{
    assert.equal(check(`(()=>{go('T1');const b=document.querySelector('#T1 a[data-api="#3"]');if (b.closest('details')) b.closest('details').open=true;b.click();const pg=document.querySelector('.page.active').id;document.querySelector('dialog[open]').close();return pg})()`),'T1');
  });
  await t.test('batch cards stay inside the flow, beside the side panel, with instructions beside the title',()=>{
    assert.deepEqual(check(`(()=>{go('overview');const flow=document.querySelector('#overview .bf');
      const d=flow.closest('details');d.open=true;
      const area=flow.querySelector('.bf-flow').getBoundingClientRect(), panel=flow.querySelector('.bf-panel').getBoundingClientRect();
      return [Array.from(flow.querySelectorAll('a.bf-card')).every(c=>{const r=c.getBoundingClientRect();return r.left>=area.left-1&&r.right<=area.right+1}),
        panel.left>=area.right-1,!!d.querySelector('summary [data-ui=help]')]
    })()`),[true,true,true]);
  });
  await t.test('summary and rule text share the body size and retain labels at 700px',()=>{
    run('set','viewport','700','900');
    assert.deepEqual(check(`(()=>{go('T1');const body=getComputedStyle(document.querySelector('#T1 [data-change=now]')).fontSize;
      go('spec-map');const e=document.querySelector('[data-column="現在"]');
      return [body,getComputedStyle(e).fontSize,getComputedStyle(e,'::before').content]
    })()`),['14px','14px','"現在"']);
  });
  await t.test('a card opens the exact reused translation with its column labels on mobile',()=>{
    run('set','viewport','375','900');
    assert.deepEqual(check(`(()=>{
      go('T1');
      const card=document.querySelector('#T1 .copy-reference');
      const target=document.querySelector('#po-K2'), ref=target.closest('details');
      const closed=!card.open && !ref.open;
      card.querySelector('summary').click();
      card.querySelector('a[href="#po-K2"]').click();
      const cell=target.querySelector('td');
      return [closed,ref.open,document.querySelector('.page.active').id,
        getComputedStyle(cell,'::before').content, getComputedStyle(cell).fontSize,
        document.documentElement.scrollWidth<=innerWidth];
    })()`),[true,true,'po-copy','"用途"','14px',true]);
  });
  await t.test('multi-column tables keep readable columns on mobile and scroll inside themselves',()=>{
    run('set','viewport','375','900');
    assert.deepEqual(check(`(()=>{
      go('T1');
      const page=document.querySelector('.page.active'), table=document.createElement('table');
      const row=['取得時機','更新與失效','取不到時','src/modules/common/hooks/use-menu.tsx','用到的資料'];
      table.innerHTML='<tbody><tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr></tbody>';
      page.append(table);
      const readable=[...table.querySelectorAll('td')].every(c=>{const s=getComputedStyle(c);
        return c.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)>=parseFloat(s.fontSize)*4});
      const result=[readable,table.scrollWidth>table.clientWidth,document.documentElement.scrollWidth<=innerWidth];
      table.remove();
      return result;
    })()`),[true,true,true]);
  });
  await t.test('rule to shared wording and back to a collapsed card reveals the exact rows', () => {
    assert.deepEqual(check(`(() => {
      const shared = document.getElementById('po-K2');
      const card = document.getElementById('work-T1-K2');
      shared.closest('details').open = false;
      card.closest('details').open = false;
      go('spec-map');
      const link = document.querySelector('#rule-S1-0001 a[href="#po-K2"]');
      link.click();
      const visible = row => row.closest('details').open && row.closest('.page.active') !== null &&
        row.getBoundingClientRect().top < innerHeight && row.getBoundingClientRect().bottom > 0;
      const found = visible(shared) && location.hash === '#po-K2';
      shared.querySelector('a[href="#work-T1-K2"]').click();
      return [link.textContent, found, visible(card), location.hash];
    })()`), ['文案 K2', true, true, '#work-T1-K2']);
  });
  await t.test('annotations align across labels and named references reveal collapsed rows', () => {
    for (const width of [1024,375]) {
      run('set','viewport',String(width),'900');
      assert.deepEqual(check(`(() => {
        go('spec-map');
        const source = document.querySelector('#rule-S1-0001');
        source.dispatchEvent(new CustomEvent('show-ledger-target', { bubbles:true }));
        const [a,b] = [...source.querySelectorAll('.annotation-text')].map(e=>e.getBoundingClientRect());
        const copy = source.querySelector('.annotation-copy').getBoundingClientRect();
        const label = source.querySelector('.rule-annotation>b').getBoundingClientRect();
        const target = document.querySelector('#rule-S1-0002');
        target.closest('details').open = false;
        source.querySelector('a[data-rule-ref]').click();
        const box = target.getBoundingClientRect();
        return [a.x === b.x && a.x === copy.x && copy.top >= a.bottom,
          innerWidth < 480 ? label.bottom <= a.top : label.right < a.x,
          location.hash, !target.closest('details:not([open])') && box.top < innerHeight && box.bottom > 0,
          document.documentElement.scrollWidth <= innerWidth];
      })()`), [true,true,'#rule-S1-0002',true,true]);
    }
  });
  await t.test('thirty independent starts stay inside the flow, and pinning a card shows only its chain',()=>{
    const flow = renderBatchFlow(Array.from({length:30},(_,i)=>({
      id:'T'+(i+1), name:'日期與時區', stars:2 as const,
      dependsOn:i ? [{id:'T1',later:true,note:'共用日期與時區設定'}] : []
    })),{id:'stress',stars:true});
    const stress = join(dir,'stages.html');
    writeFileSync(stress,'<!doctype html><meta charset="utf-8"><style>'+tokenCss+batchFlowCss+'</style><div id="overview">'+flow+'</div><script>('+bindBatchFlows.toString()+')()</script>');
    run('open',pathToFileURL(stress).href);
    for (const width of [375,1280]) {
      run('set','viewport',String(width),'900');
      assert.deepEqual(check(`(async()=>{
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const area=document.querySelector('.bf-flow'), box=area.getBoundingClientRect();
        return [area.querySelectorAll('a.bf-card').length,
          Array.from(area.querySelectorAll('a.bf-card')).every(c=>{const r=c.getBoundingClientRect();return r.left>=box.left-1&&r.right<=box.right+1}),
          document.documentElement.scrollWidth<=innerWidth]
      })()`),[30,true,true]);
    }
    assert.deepEqual(check(`(()=>{
      const card=document.querySelector('a.bf-card[data-id="T2"]');card.click();
      const only=document.querySelector('[data-only]');only.click();
      const shown=Array.from(document.querySelectorAll('a.bf-card')).filter(c=>c.offsetParent).map(c=>c.dataset.id);
      return [location.hash,shown,document.querySelector('.bf-panel h4').textContent]
    })()`),['',['T1','T2'],'T2 日期與時區']);
  });

});
