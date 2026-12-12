import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderHtml } from '../../skills/plan-change/scripts/plan-render.ts';
import { poPlan } from './fixtures/po-plan.ts';
import { browserCheck, uiCheck } from '../../skills/plan-change/scripts/plan-ui-check.ts';
import {
  dialog,
  dialogTool,
  expandPanel,
  filterButton,
  foldGroup,
  helpButton,
  secondaryAction,
  statusMark,
  thumbnail,
  tokenCss,
} from '../../skills/plan-change/scripts/plan-ui.ts';

const bare = (body: string) => '<main>' + body + '</main>';
const panel = expandPanel('more', '內容');
const tests: [string, string, string][] = [
  ['raw-markup', '[章節](目的地)', '<a href="#part">章節</a>'],
  ['raw-markup', '來源\\[資料\\]', '來源［資料］'],
  ['encoded-text', '%E5%AD%97', '<a href="#%E5%AD%97">字</a>'],
  [
    'raw-url',
    'https://example.org/' + 'x'.repeat(40),
    '<a href="https://example.org/' + 'x'.repeat(40) + '">閱讀來源</a>',
  ],
  ['uuid', 'cfb8ac82-d755-48cb-82f3-48613dcdc351', '來源'],
  ['internal-word', '狀態 same', '狀態' + statusMark('same')],
  ['internal-word', 'response.items[].info.value 的狀態是 same', '未驗證 response.items[].info.value'],
  ['internal-word', 'question 欄位', '<code>events[].markets[].question</code>'],
  ['internal-word', 'question 欄位', '<code>eventInfo.title</code>／<code>marketInfo.question</code>'],
  ['status-label', '<span class="ui-status" data-status="info">背景</span>', statusMark('info')],
  ['fold-count', '<details><summary>來源</summary></details>', foldGroup('來源（2 筆）', '資料')],
  [
    'required-open',
    '<section data-page="work"><details><summary>補充（1 筆）</summary><div data-block="acceptance">驗收</div></details></section>',
    '<section data-page="work"><div data-block="acceptance">驗收</div></section>',
  ],
  [
    'fold-depth',
    foldGroup('來源（1 筆）', foldGroup('說明（1 筆）', '例')),
    '<details class="rule-section"><summary>節（1 筆）</summary>' +
      foldGroup('說明（1 筆）', '例', false, { class: 'review-more' }) +
      '</details>',
  ],
  [
    'page-contract',
    '<section class="page" id="home"></section>',
    '<section class="page" id="home" data-page="home"></section>',
  ],
  [
    'button-kind',
    '<button class="filter">全部</button>',
    '<div role="group">' + filterButton('全部', 1, true, {}) + '</div>',
  ],
  [
    'secondary-target',
    '<article>' + secondaryAction('more', '來源（1）') + '</article><article>' + panel + '</article>',
    '<article>' + secondaryAction('more', '來源（1）') + panel + '</article>',
  ],
  [
    'filter-state',
    '<div>' + filterButton('全部', 1, true, {}) + '</div>',
    '<div role="group">' + filterButton('全部', 1, true, {}) + '</div>',
  ],
  [
    'filter-count',
    '<div role="group"><button data-ui="filter" aria-pressed="true">全部</button></div>',
    '<div role="group">' + filterButton('全部', 1, true, {}) + '</div>',
  ],
  [
    'filter-selection',
    '<div role="group">' + filterButton('全部', 1, true, {}) + filterButton('部分', 1, true, {}) + '</div>',
    '<div role="group">' + filterButton('全部', 1, true, {}) + filterButton('部分', 1, false, {}) + '</div>',
  ],
  [
    'fold-end',
    '<details class="review-more"><summary>規則（1 筆）</summary>項目</details>',
    foldGroup('規則（1 筆）', '項目', false, { class: 'review-more' }),
  ],
  [
    'dialog-tool-target',
    dialog('win', '資料', dialogTool('outside', '展開', {})) + '<div id="outside"></div>',
    dialog('win', '資料', dialogTool('inside', '展開', {}) + '<div id="inside"></div>'),
  ],
  [
    'dialog-close',
    '<dialog aria-label="資料"><button data-ui="dialog-close">X</button></dialog>',
    dialog('win', '資料', '內容'),
  ],
  [
    'dialog-label',
    '<dialog><button data-ui="dialog-close" aria-label="關閉">×</button></dialog>',
    dialog('win', '資料', '內容'),
  ],
  [
    'help-target',
    '<button data-ui="help" aria-controls="missing">!</button>',
    helpButton('known', '欄位說明', '解說', false),
  ],
  [
    'help-style',
    '<button data-ui="help" aria-controls="help">!</button>' + dialog('help', '說明', '內容'),
    helpButton('help', '說明', '內容', false),
  ],
  [
    'continue-target',
    '<button data-ui="continue" aria-controls="missing">繼續</button>',
    '<button data-ui="continue" aria-controls="group">繼續</button><section id="group"></section>',
  ],
  ['link-style', '<style>.word{color:var(--link)}</style>', '<style>a[href]{color:var(--link)}</style>'],
  ['literal-spacing', '<style>.word{gap:7px}</style>', '<style>.word{gap:var(--s2)}</style>'],
  ['primary-hash','<p>'+'a'.repeat(40)+'</p>','<p>來源版本已核對</p>'],
  ['thumbnail-filename','<figcaption>figure-1.png</figcaption>','<figcaption>月份清單</figcaption>'],
  ['thumbnail-label', '<button data-ui="thumbnail"><img alt=""><span class="dev">先前附圖</span></button>',
    thumbnail(0, '<img alt="">', '先前附圖')],
  ['thumbnail-label', '<style>.shot .dev{position:absolute;top:0;left:0}</style>',
    '<style>.shot .dev{display:block;padding-block:var(--s1)}</style>'],
  ['literal-color', '<style>.word{color:#123456}</style>', '<style>' + tokenCss + '.word{color:var(--ink)}</style>'],
  [
    'bold-sentence',
    '<span data-column="改成"><strong>改成依日期排序</strong></span>',
    '<span data-column="改成">改成依日期排序</span>',
  ],
];
for (const [rule, bad, good] of tests)
  test('ui-check ' + rule + ' rejects the defect and accepts the control', () => {
    const found = uiCheck(bare(bad)).find((i) => i.rule === rule);
    assert.ok(found, rule);
    assert.ok(found.selector && found.page && found.text);
    assert.deepEqual(uiCheck(bare(good)), []);
  });
test('attributes and script bodies do not count as reader text; closed content still does', () => {
  const html = '<script>const s = "<button>same</button>"</script><a title="> same" href="#same">來源</a>';
  assert.deepEqual(uiCheck(html), []);
  assert.ok(uiCheck(foldGroup('來源（1 筆）', '&#115;ame')).some((x) => x.rule === 'internal-word'));
});

test('the CLI flushes a large report before returning a failing exit status', (t) => {
  const dir = mkdtempSync(join(tmpdir(),'reader-check-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const file = join(dir,'sample.html');
  writeFileSync(file,'<p>%20</p>'.repeat(1800));
  const cli = fileURLToPath(new URL('../../skills/plan-change/scripts/plan.ts',import.meta.url));
  const result = spawnSync(process.execPath,[cli,'ui-check',file],{encoding:'utf8'});
  assert.equal(result.status,1);
  assert.equal(JSON.parse(result.stdout).length,1800);
});

test('first load shows the guide with and without a gallery; measure even the last page', {
  skip:spawnSync('agent-browser',['--version']).status===0 ? false : 'agent-browser 未安裝，無法量測瀏覽器'
}, t => {
  const dir=mkdtempSync(join(tmpdir(),'reader-browser-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const pictures of [false,true]){
    const plan=poPlan();
    if(!pictures) for(const work of plan.works) delete work.figure;
    const html=renderHtml(plan);
    assert.equal(html.includes('id="reader-gallery"'),pictures);
    const file=join(dir,String(pictures)+'.html');
    writeFileSync(file,html.replace('</head>','<style>#appendix-codes{min-width:1400px}</style></head>'));
    const errors=browserCheck(file);
    assert.ok(!errors.some(e=>e.rule==='initial-content'));
    assert.deepEqual(errors.map(e=>[e.rule,e.page]),Array.from({length:4},()=>['page-width','appendix-codes']));
  }
});

test('browser exercises two groups, aligned short and long rows, zero-result filters and reference dialogs', {
  skip:spawnSync('agent-browser',['--version']).status===0 ? false : 'agent-browser 未安裝，無法量測瀏覽器'
},t=>{
  const dir=mkdtempSync(join(tmpdir(),'group-reader-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  mkdirSync(join(dir,'img'));
  for (const name of ['before','after']) writeFileSync(join(dir,'img',name+'.png'),
    Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aTwAAAAASUVORK5CYII=','base64'));
  const p=poPlan();
  const rules=['短句。','這是一條比較長而且需要換行的規格原句。'.repeat(5),'另一組的規則。'].map((text,i)=>({
    id:'S1-000'+(i+1),doc:'calendar.md',heading:'行事曆',text,hash:'a'.repeat(12),groups:[{key:i===2?'b':'a',title:i===2?'日期':'時區'}]
  }));
  const group = (key:string,title:string) => ({key,title});
  const dates = rules[2].groups;
  const periods = [...dates,group('period','日期區間')];
  for (const path of [periods,[...periods,group('end','結束日')],[group('next','提醒')]]) {
    rules.push({...rules[2],id:'S1-000'+(rules.length+1),groups:path});
  }
  p.ledger=rules.map(r=>({rule:r.id,status:'change',now:{text:'採用當地時區。',evidence:[{repo:'calendar',commit:'a'.repeat(40),file:'date.ts',symbol:'format',port:'web'}]},works:['T1'],change:'顯示所選時區。',pseudo:'format(zone)'}));
  p.ruleUpdates={versions:[{doc:'calendar.md',title:'時區規格',before:1,after:2}],changes:[
    {id:rules[0].id,kind:'changed',
      before:{rule:{...rules[0],media:[{src:'img/before.png',label:'月曆'}]},conclusion:p.ledger[0]},
      after:{rule:{...rules[0],media:[{src:'img/after.png',label:'月曆'}]},conclusion:p.ledger[0]}}
  ]};
  // Three distinct field references fit a desktop row and must wrap at tablet widths.
  const entity=p.po!.entities[0];
  const extraFields=Array.from({length:3},(_,i)=>({...entity.fields[0],code:'calendarDay'+i,name:'日期範圍對應的行事曆狀態'}));
  entity.fields.push(...extraFields);
  p.po!.rules[0].basis=extraFields.map(field=>entity.id+'.'+field.code);
  const api=p.apis.find(a=>a.spec)!;
  const html=renderHtml(p,{rules,snapshots:{[api.id]:{spec:api.spec!,sourceVersion:'1',capturedAt:'2026-01-01',html:'<h2>資料</h2><pre>{"example":{"days":[1,2]}}</pre>'}}});
  assert.match(html,/data-rule-group=/);
  assert.ok(html.includes('日期 › 日期區間'), '第三層可以顯示完整的母組路徑');
  const file=join(dir,'reader.html');
  writeFileSync(file,html);
  assert.deepEqual(browserCheck(file),[]);
  const overlaidLabels = `<style>
    [data-review-group] .review-heading>details{margin-inline-start:0!important}
    [data-review-group] .group-context{display:none!important}
    @media(max-width:768px){#diff-S1-0001 .shot .dev{position:absolute;top:8px;left:8px}}
    @media(min-width:1024px){#diff-S1-0001 .shot::after{content:'看大圖';position:absolute;bottom:0}}
  </style>`;
  writeFileSync(file,html.replace('</head>',overlaidLabels+'</head>').replace('</body>',`<script>document.addEventListener('change',e=>{if(e.target.matches('.sm-done'))document.querySelector('[data-rule-section]').open=false;});</script><style>.ui-update{border:0}.page[data-page=work] button.field-help{transform:translateY(10px)}.page[data-page=work] .ui-help-dialog{border-radius:0}.js a.api-chip[data-api]::after{content:' ↗'}@media(min-width:760px){.rule-row+.rule-row [data-column]{transform:translateX(9px)}}@media(min-width:768px) and (max-width:1024px){#decisions th:first-child{display:inline-block;width:1ch;min-width:0;padding:0;overflow:hidden}}@media(width:768px){.review-heading label{transform:translateX(-16px)}}@media(width:1024px){[data-review-group]:last-of-type>.review-heading{width:80%}}</style></body>`));
  const issues=browserCheck(file);
  for(const width of [375,768,1024,1280]) for(const rule of ['group-hierarchy','group-context'])
    assert.ok(issues.some(e=>e.rule===rule && e.text.startsWith(width+' px')),width+' '+rule);
  for(const width of [375,768,1024,1280])
    assert.ok(issues.some(e=>e.rule==='thumbnail-label' && e.page==='spec-map' && e.text.startsWith(width+' px')),width+' px 換圖對照');
  for(const width of [768,1024]) for(const rule of ['table-cell-width','group-alignment']) assert.ok(issues.some(e=>e.rule===rule && e.text.startsWith(width+' px')),width+' '+rule);
  for(const width of [375,768,1024,1280]) for(const rule of ['help-alignment','dialog-layout','api-link-label'])
    assert.ok(issues.some(e=>e.rule===rule && e.text.startsWith(width+' px')),width+' '+rule);
  for(const rule of ['checkbox-state','column-alignment','update-appearance']) assert.ok(issues.some(e=>e.rule===rule&&e.screenshot),rule);
});

test('the ledger reader uses shared controls for navigation and disclosures', async () => {
  const {readFileSync} = await import('node:fs');
  const source = readFileSync(new URL('../../skills/plan-change/scripts/plan-render.ts',import.meta.url),'utf8');
  assert.doesNotMatch(source,/document\.createElement\('a'\)|class="rule-aside"|class="rule-detail"/);
  assert.match(source,/continueButton\(firstGroup.id,firstGroup.title\)/);
});
