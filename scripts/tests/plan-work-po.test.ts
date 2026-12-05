import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import { checkPo } from '../../skills/plan-change/scripts/plan-po.ts';
import { workPoScope } from '../../skills/plan-change/scripts/plan-po-render.ts';
import { renderHtml, renderWorkMarkdown } from '../../skills/plan-change/scripts/plan-render.ts';
import type { Plan } from '../../skills/plan-change/scripts/plan-schema.ts';
import { poPlan } from './fixtures/po-plan.ts';

const errors = (m: (p: Plan) => void) => {
  const p = poPlan();
  m(p);
  return checkPo(p).errors.map((e) => `${e.path}：${e.message}`).join('\n');
};

test('checkPo: every work lists its screens, and every screen that needs code has a work', () => {
  assert.equal(errors(() => {}), '');
  assert.match(errors((p) => delete p.works[1].screens), /works\[1\]\.screens：有 PO 篇幅時/);
  assert.match(errors((p) => (p.works[1].screens = ['S9'])), /畫面 S9 不存在/);
  assert.match(errors((p) => (p.works[0].screens = ['S1'])), /畫面「獎勵彈窗」要改程式，但沒有任何工作卡/);
  // 兩端都不用做的畫面不要求有卡
  assert.equal(
    errors((p) => {
      p.works[0].screens = ['S1'];
      p.po!.screens[1].ports.web = { work: 'none', note: '沿用' };
      p.po!.scenarios[0].screens = ['S1'];
    }),
    '',
  );
});

test('checkPo: a port note listing every screen gets a warning to leave screens empty', () => {
  const p = poPlan();
  p.po!.portNotes[0].screens = ['S1', 'S2'];
  assert.ok(checkPo(p).warnings.some((w) => w.code === 'note-all-screens'));
});

test('workPoScope: owned items plus data, APIs, notes and scenarios of the work screens', () => {
  const p = poPlan();
  const t2 = workPoScope(p, p.works[1]);
  assert.deepEqual(t2.screens.map((x) => x.id), ['S1']);
  assert.deepEqual(t2.logic.map((x) => x.id), ['L1']);
  assert.deepEqual(t2.rules, []);
  assert.deepEqual(t2.data.map((x) => x.id), ['D1']);
  // S2 的注意事項不屬於只做 S1 的卡
  assert.deepEqual(t2.notes, []);
  assert.ok(t2.scenarios.every((x) => x.screens.includes('S1')));
  const t1 = workPoScope(p, p.works[0]);
  assert.deepEqual(t1.notes.map((n) => n.port), ['web', 'app']);
  assert.ok(t1.apis.length > 0);
});

test('work card HTML links to its shared specification without duplicating its content or ids', () => {
  const p = poPlan();
  const html = renderHtml(p);
  const page = html.slice(html.indexOf('<section class="page" id="T1" data-page="work">'), html.indexOf('<section class="page" id="T2"'));
  assert.match(page, /<nav aria-label="共用規格">/);
  for (const id of ['S1','K1','B1','X1']) assert.ok(page.includes('href="#po-'+id+'"'),id);
  assert.doesNotMatch(page, /class="pw"/);
  // 時序圖的箭頭 marker（po-ah）每張圖都一樣，不算
  assert.doesNotMatch(page, /id="po-(?!ah")/);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]).filter((id) => id !== 'po-ah');
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
  assert.match(renderHtml(p,{print:true}), /id="po-K1"/);
});

test('work markdown carries the same scope as the HTML card', () => {
  const p = poPlan();
  const md = renderWorkMarkdown(p, 'T1');
  assert.match(md, /\*\*畫面：\*\*簽到頁、獎勵彈窗/);
  assert.match(md, /#### 資料與 API/);
  assert.match(md, /#### 各端注意事項/);
  assert.match(md, /#### 測試情境/);
});

test('ledger work cards project ownership before rendering, including single-work acceptance stages', () => {
  const p = poPlan();
  p.ledger = [];
  const po = p.po!;
  po.stages[0].works = ['T2'];
  po.stages[0].scenarios = ['X3'];
  po.stages[1].scenarios = ['X1'];
  const section = (page: string) => {
    const html = renderHtml(p,{rules:[]});
    const start = html.indexOf('<section class="page" id="'+page+'"');
    return html.slice(start,html.indexOf('<section class="page"',start+1));
  };
  const first = section('T1'), second = section('T2');
  assert.ok(first.includes('data-card-flow="F1"') && !second.includes('data-card-flow="F1"'));
  assert.ok(second.includes('data-card-logic="L1"') && !first.includes('data-card-logic="L1"'));
  assert.ok(second.includes('data-card-case="X3"') && !first.includes('href="#po-X3"'));
  assert.ok(first.includes('href="#po-X1"') && !first.includes('data-card-case="X1"'));
  po.flows[0].work = 'T2';
  assert.ok(section('T2').includes('data-card-flow="F1"') && !section('T1').includes('data-card-flow="F1"'));
});

test('flow drawings keep long labels inside their viewBox and use separate markers per card and canonical page', () => {
  const plan = poPlan();
  plan.ledger = [];
  const flow = plan.po!.flows[0];
  flow.steps.push({from:'push',to:'push',text:'同步其他裝置的簽到狀態'.repeat(9)+'<試驗>'});
  const html = renderHtml(plan,{rules:[]});
  assert.ok(html.includes('id="T1-F1-arrow"') && html.includes('id="flow-F1-arrow"'));
  assert.ok(html.includes('url(#T1-F1-arrow)') && html.includes('url(#flow-F1-arrow)'));
  assert.ok(html.includes('&lt;試驗&gt;') && !html.includes('<試驗>'));
  const drawing=html.match(/<svg class="po-seq".*?<\/svg>/s)![0];
  assert.ok((drawing.match(/<tspan /g) ?? []).length > flow.steps.length);
  assert.equal(renderHtml(plan,{rules:[]}),html);
});

test('card DOM preserves canonical anchors and moves the flow without moving another card’s logic or acceptance', {
  skip: spawnSync('agent-browser',['--version']).status !== 0 && 'agent-browser is unavailable',
}, t => {
  const dir = mkdtempSync(join(tmpdir(),'work-card-dom-'));
  const run = (...args: string[]) => execFileSync('agent-browser',['--session',basename(dir),'--allow-file-access',...args],{encoding:'utf8'});
  t.after(() => { try { run('close'); } finally { rmSync(dir,{recursive:true,force:true}); } });
  const plan = poPlan();
  plan.ledger = [];
  const po = plan.po!;
  po.stages[0].works = ['T2'];
  po.stages[0].scenarios = ['X3'];
  po.stages[1].scenarios = ['X1'];
  const work = structuredClone(plan.works[1]);
  plan.works.push({...work,id:'T3',name:'清單邊距'});
  for (const owner of ['T1','T2']) {
    po.flows[0].work = owner;
    const file = join(dir,owner+'.html');
    writeFileSync(file,renderHtml(plan,{rules:[]}));
    run('open',pathToFileURL(file).href+'#T1');
    const observed = JSON.parse(run('--json','eval',`(() => {
      const cards = [...document.querySelectorAll('main>.page[data-page="work"]')];
      const ids = [...document.querySelectorAll('[id]')].map(el => el.id);
      return {
        active: document.querySelector('.toc a.current')?.hash,
        duplicateIds: ids.filter((id,index) => ids.indexOf(id)!==index),
        brokenLinks: cards.flatMap(card => [...card.querySelectorAll('a[href^="#"]')]
          .filter(a => !document.getElementById(a.hash.slice(1))).map(a => a.hash)),
        flows: cards.filter(card => card.querySelector('[data-card-flow="F1"]')).map(card => card.id),
        logic: cards.filter(card => card.querySelector('[data-card-logic="L1"]')).map(card => card.id),
        cases: cards.filter(card => card.querySelector('[data-card-case="X3"]')).map(card => card.id),
        shared: cards.filter(card => card.querySelector('a[href="#po-X1"]')).map(card => card.id)
      };
    })()`)).data.result;
    assert.deepEqual(observed,{active:'#T1',duplicateIds:[],brokenLinks:[],flows:[owner],logic:['T2'],cases:['T2'],shared:['T1','T2']});
  }
});
