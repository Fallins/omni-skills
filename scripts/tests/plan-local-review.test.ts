import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localReviewImages } from '../../skills/plan-change/scripts/plan.ts';
import { renderHtml, renderMarkdown } from '../../skills/plan-change/scripts/plan-render.ts';
import { checkWorkResources } from '../../skills/plan-change/scripts/plan-work-resources.ts';
import type { SpecRule } from '../../skills/plan-change/scripts/plan-schema.ts';
import { poPlan, poFixtureDir } from './fixtures/po-plan.ts';

test('local image mode checks real raster headers and confines rule images', t => {
  const dir = mkdtempSync(join(tmpdir(),'plan-local-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  writeFileSync(join(dir,'test.png'),png);
  writeFileSync(join(dir,'bad.png'),'not a png');
  const resolve = localReviewImages(dir, ()=>'fallback');
  assert.equal(resolve('test.png',true),'test.png');
  for(const file of ['bad.png','absent.png','../test.png','https://example.org/test.png'])assert.equal(resolve(file,true),'');
});

test('numeric color declarations do not suppress explicit API references', t=>{
  const dir=poFixtureDir(), plan=poPlan();
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const rule = { id:'S1-0001',doc:'source.md',heading:'互動',text:'遮罩：#000000 不透明度 40%',hash:'b'.repeat(12) };
  plan.ledger=[{rule:rule.id,status:'add',change:'遮罩淡入',works:[plan.works[0].id]}];
  const messages=()=>checkWorkResources(plan,[rule],dir).map(e=>e.message).join();
  assert.doesNotMatch(messages(), /#000000/);
  rule.text+=' API #123456 與 #99';
  assert.match(messages(), /#123456/);
  assert.match(messages(), /#99/);
});

test('named anchors and strong link wrappers are rendered without editing sources',()=>{
  const plan=poPlan(), uuid='11111111-2222-4333-8444-555555555555';
  const base={doc:'source.md',heading:'首頁',hash:'a'.repeat(12)};
  const rules: SpecRule[]=[
    {...base,id:'S1-0001',text:uuid+'**金額**',display:[{text:'金額'}],groups:[{key:'S1-0001',title:'金額'}]},
    {...base,id:'S1-0002',text:'對照',display:[{text:'**參考 '},{link:{label:'原文 › '+uuid,href:'https://example.org/#'+uuid}},{text:'。**'}]}
  ];
  plan.ledger=rules.map(r=>({rule:r.id,works:[plan.works[0].id],status:'info',note:'核對金額'}));
  const prior=structuredClone(rules), result=renderHtml(plan,{rules});
  assert.match(result,/原文 › 金額/);
  assert.ok(result.includes('https://example.org/#'+uuid));
  assert.doesNotMatch(result,/\*\*參考/);
  renderMarkdown(plan,{rules});
  assert.deepEqual(rules,prior);
});

test('linked source rows appear only in the appendix while main rules can link to them', () => {
  const plan = poPlan();
  const reference = { doc: 'linked.md', heading: '既有導航', rules: ['S2-0001'], why: '沿用' };
  plan.coverage = { sources: ['main.md'], linked: ['linked.md'], referenceAppendix: true };
  plan.ledger = [
    { rule: 'S1-0001', status: 'info', note: '入口說明', references: [reference] },
    { rule: 'S2-0001', status: 'info', note: '沿用既有導航' },
  ];
  const rules: SpecRule[] = [
    { id: 'S1-0001', doc: 'main.md', heading: '首頁入口', text: '入口正文', hash: 'a'.repeat(12),
      display: [{ link: { label: '既有導航', doc: reference.doc, heading: reference.heading, href: 'https://example.com/#nav' } }] },
    { id: 'S2-0001', doc: reference.doc, heading: reference.heading, text: '唯讀附錄原句', hash: 'b'.repeat(12) },
  ];
  const html = renderHtml(plan, { rules });
  const main = html.split('id="spec-map"')[1].split('</section>')[0];
  assert.match(main, /id="rule-S1-0001"/);
  assert.match(main, /href="#rule-S2-0001"/);
  assert.doesNotMatch(main, /唯讀附錄原句|id="rule-S2-0001"/);
  assert.equal(html.match(/id="rule-S2-0001"/g)?.length, 1);
  assert.match(html.split('id="appendix-references"')[1], /id="rule-S2-0001"/);

  const markdown = renderMarkdown(plan, { rules });
  const spec = markdown.slice(markdown.indexOf('## 規格對照'), markdown.indexOf('id="appendix-references"'));
  assert.match(spec, /href="#rule-S2-0001"/);
  assert.doesNotMatch(spec, /唯讀附錄原句/);
  assert.match(markdown.split('id="appendix-references"')[1], /id="rule-S2-0001"/);
});
