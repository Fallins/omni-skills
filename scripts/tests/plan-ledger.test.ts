import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { checkCoverage, checkLedger, loadLedgerRules, resolveLedger } from '../../skills/plan-change/scripts/plan-coverage.ts';
import { renderHtml, renderMarkdown } from '../../skills/plan-change/scripts/plan-render.ts';
import { loadApiSnapshots, snapshotFileName } from '../../skills/plan-change/scripts/plan-po.ts';
import { resolveDesignNode, validatePlan, type Evidence, type LedgerEntry, type SpecRule } from '../../skills/plan-change/scripts/plan-schema.ts';
import { addImage, loadManifest } from '../../skills/plan-change/scripts/plan-images.ts';
import { checkPlanData, embedImage, renderPlan } from '../../skills/plan-change/scripts/plan.ts';
import { poFixtureDir, poPlan } from './fixtures/po-plan.ts';

const node = 'https://www.figma.com/design/Example/Screen?node-id=1-2';
const evidence: Evidence = { repo: 'web-client', commit: 'a'.repeat(40), file: 'src/page.ts', symbol: 'onOpen', port: 'web', lines: [7, 9] };
const now = { text: '顯示頁面。', evidence: [evidence] };
const id = (i: number) => 'S1-' + String(i).padStart(4, '0');
const rule = (i: number, parent?: string): SpecRule => ({ id: id(i), doc: 'spec.md', heading: '頁面', text: '原文 ' + i, hash: 'a'.repeat(12), parent });
const conclusions: LedgerEntry[] = [
  { rule: id(1), status: 'add', change: '顯示日期。', works: ['T1'], pseudo: 'L1' },
  { rule: id(2), status: 'change', change: '更新日期。', now, works: ['T1'], pseudo: 'nextDate()' },
  { rule: id(3), status: 'remove', now, works: ['T2'] },
  { rule: id(4), status: 'same', now, keep: true, works: ['T1'] },
  { rule: id(5), status: 'visual', design: [node], works: ['T1'] },
  { rule: id(6), status: 'other-port', port: 'app' },
  { rule: id(7), status: 'question', question: 'Q1' },
  { rule: id(8), status: 'info', note: '背景說明。' },
  { rule: id(9), status: 'add', kind: 'content', change: '替換標題。', works: ['T1'] },
];

function setup(t: TestContext) {
  const dir = poFixtureDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const p = poPlan();
  p.ledger = structuredClone(conclusions);
  p.works.forEach((w) => {
    w.keyPoints = [];
    w.designs = (w.screens ?? []).flatMap((screen) => p.po!.screens.find((s) => s.id === screen)!.states.map((state) => ({ screen, state, node })));
  });
  p.works[0].keyPoints = [{ text: '顯示日期。', rules: [id(1)] }];
  const rules = p.ledger.map((_, i) => rule(i + 1));
  const file = join(dir, p.ticket.toLowerCase() + '-rules.json');
  writeFileSync(file, JSON.stringify({ rules }));
  return { p, dir, file, rules };
}

test('all eight status contracts pass validate and render, including removal without a change and content without pseudo', (t) => {
  const { p, dir } = setup(t);
  const result = checkPlanData(p, dir);
  assert.deepEqual(result.errors, []);
  assert.ok(result.warnings.some((w) => w.code === 'ledger-questions'));
  const path = join(dir, 'plan.json');
  writeFileSync(path, JSON.stringify(p));
  assert.equal(renderPlan(path, { compress: null }).files.length, 2);
});

test('PO rule changes must state their outcome even when a copy annotation supplies the details', (t) => {
  const { p, dir } = setup(t);
  const entry = p.ledger![0];
  entry.change = '依下列情境呈現畫面文案。';
  entry.annotations = [{ mark: 'done', text: '載入失敗時保留已載入的項目，並顯示重試提示。', copyIds: [p.po!.copy[0].id] }];
  const result = checkPlanData(p, dir);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].path, 'ledger[0].change');
  assert.ok(result.errors[0].message.includes(entry.rule));
  const path = join(dir, 'plan.json');
  writeFileSync(path, JSON.stringify(p));
  assert.deepEqual(renderPlan(path).files, []);

  entry.change = '載入失敗時保留已載入的項目，並顯示重試提示。';
  assert.deepEqual(checkPlanData(p, dir).errors, []);
  writeFileSync(path, JSON.stringify(p));
  assert.equal(renderPlan(path, { compress: null }).files.length, 2);
});

test('long blocking lists retain each question in both the authored Markdown and its lint view', t => {
  const {p, dir, rules} = setup(t);
  const base = p.questions[0];
  p.questions = Array.from({length:13}, (_, i) => ({...base, id:'Q' + (i+1), title:'日曆顯示條件確認' + (i+1)}));
  p.works[0].blockedBy = p.questions.map(q => q.id);
  p.works[0].blockedNote = '等跨日結果。';
  assert.deepEqual(checkPlanData(p,dir).errors, []);
  for (const forLint of [true,false]) {
    const md = renderMarkdown(p, {rules, forLint});
    const list = md.split('- 卡住的問題\n')[1].split('\n\n')[0].split('\n');
    assert.equal(list.length, p.questions.length + 1);
    for (const [i, q] of p.questions.entries()) assert.ok(list[i].startsWith('  - <a href="#' + q.id + '">' + q.title + '</a>（'));
    assert.equal(list.at(-1), '  - 等跨日結果。');
  }
});

test('image lint recognizes displayable, locally resolved review assets; an unused manifest entry or missing thumbnail still warns', t => {
  const {p, dir, file, rules} = setup(t);
  for (const w of p.works) delete w.figure;
  const noImage = () => {
    const result = checkPlanData(p, dir);
    assert.deepEqual(result.errors, []);
    return result.warnings.some(w => w.message.startsWith('no-image：'));
  };
  assert.ok(noImage()); // fixture has a manifest but no rule points to an exported image
  writeFileSync(join(dir, 'img/day.png'), dot);
  addImage(dir, {file:'img/day.png',screen:'日期',device:'mobile',origin:'figma',version:'2',source:node});
  assert.equal(noImage(), false);
  p.ledger![4].design = [node.replace('1-2', '4-5')];
  assert.ok(noImage()); // different Figma node
  rules[0].media = [{src:'img/day.png', label:'原規格的日期圖'}];
  writeFileSync(file, JSON.stringify({rules}));
  assert.equal(noImage(), false);
  writeFileSync(join(dir, 'img/day.png'), '<svg/>');
  assert.ok(noImage()); // wrong format cannot render
  rmSync(join(dir, 'img/day.png'));
  assert.ok(noImage());
});

test('missing status fields, bad links, short hashes and unsafe evidence all identify an actionable field', (t) => {
  const { p, dir } = setup(t);
  const invalid: [Partial<LedgerEntry>, string][] = [
    [{ status: 'unknown' } as unknown as LedgerEntry, 'status'],
    [{ status: 'add', works: ['T1'], pseudo: 'next()' }, 'change'],
    [{ status: 'change', change: '調整。', now, works: ['T1'] }, 'pseudo'],
    [{ status: 'same' }, 'now.evidence'],
    [{ status: 'remove', works: ['T1'] }, 'now.text'],
    [{ status: 'same', keep: true, now }, 'works'],
    [{ status: 'same', now, pseudo: 'next()' }, 'pseudo'],
    [{ status: 'visual', works: ['T1'] }, 'design'],
    [{ status: 'visual', design: [node], works: ['T9'] }, 'works'],
    [{ status: 'other-port' }, 'port'],
    [{ status: 'question', question: 'Q9' }, 'question'],
    [{ status: 'info' }, 'note'],
    [{ status: 'add', change: '顯示。', works: ['T1'], pseudo: 'L999' }, 'pseudo'],
    [{ status: 'info', note: '說明。', references: [{ doc: '../sub.md', heading: '次頁' }] }, 'references[0]'],
  ];
  for (const [key, value] of Object.entries({ repo: '../client', file: 'src/../other', symbol: ' ', commit: 'abc123', lines: [4, 1], port: 'server' })) {
    invalid.push([{ status: 'same', now: { text: '顯示。', evidence: [{ ...evidence, [key]: value }] } }, 'now.evidence[0].' + key]);
  }
  for (const [entry, path] of invalid) {
    p.ledger = [{ rule: id(1), ...entry } as LedgerEntry];
    assert.ok(validatePlan(p, dir).some((e) => e.path === 'ledger[0].' + path), path);
  }
});

test('inheritance covers all descendants and rejects overlaps, unknown IDs, missing conclusions and invalid parents', () => {
  const rules = [rule(3, id(2)), rule(2, id(1)), rule(1)];
  const parent: LedgerEntry = { rule: id(1), covers: 'children', status: 'info', note: '說明。' };
  assert.deepEqual(resolveLedger(rules, [parent]).errors, []);
  assert.equal(resolveLedger(rules, [parent]).entries.get(id(3)), parent);
  assert.match(resolveLedger(rules, [parent, { ...parent, rule: id(2) }]).errors[0].message, /重疊/);
  assert.match(resolveLedger(rules, [parent, parent]).errors[0].message, /多筆/);
  assert.match(resolveLedger(rules, [{ ...parent, rule: id(9) }]).errors[0].message, /規則檔沒有/);
  assert.ok(resolveLedger(rules, [{ ...parent, covers: undefined }]).errors.some((e) => e.path === 'ledger.' + id(3)));
  for (const invalid of [[rule(1), rule(1)], [rule(1, id(9))], [rule(1, id(2)), rule(2, id(1))]]) {
    assert.ok(resolveLedger(invalid, [parent]).errors.length);
  }
});

test('only a specific Figma node or a Figma image with a unique node can cover a state', (t) => {
  const { p, dir } = setup(t);
  const image = { id: 'fig:a', file: 'img/a.png', screen: '頁面', origin: 'figma', source: node };
  for (const value of [image.id, image.file, image.screen, node]) assert.equal(resolveDesignNode(value, [image])?.nodeId, '1-2');
  const branch = resolveDesignNode('https://figma.com/design/Main/branch/Branch?node-id=I1%3A2%3B3%3A4&version-id=7');
  assert.equal(branch?.fileKey, 'Branch');
  assert.equal(branch?.nodeId, 'I1-2;3-4');
  assert.match(branch!.url, /version-id=7/);
  for (const bad of [
    { ...image, origin: 'capture' }, { ...image, source: node.split('?')[0] },
    { ...image, source: node.replace('www.figma.com', 'figma.example.org') },
    { ...image, source: node.replace('www.figma.com', 'viewer@www.figma.com') },
  ]) assert.equal(resolveDesignNode(image.id, [bad]), undefined);
  assert.equal(resolveDesignNode(image.screen, [image, { ...image, source: node.replace('1-2', '3-4') }]), undefined);
  const w = p.works[0];
  const removed = w.designs!.shift()!;
  assert.ok(validatePlan(p, dir).some((e) => e.path === 'works[0].designs' && e.message.includes(removed.state)));
  w.designs!.push({ ...removed, node: node.split('?')[0] });
  assert.ok(validatePlan(p, dir).some((e) => e.path.endsWith('.node')));
});

test('a missing or malformed rules file stops render, while legacy plans can still validate without it', (t) => {
  const { p, dir, file } = setup(t);
  const valid = conclusions.map((_, i) => rule(i + 1));
  writeFileSync(file, JSON.stringify({ rules: valid.map(r => ({ ...r, displayText: '', groups: [{ key: 'topic', title: '日期' }] })) }));
  assert.deepEqual(checkPlanData(p, dir).errors, []);
  const badDisplay = [{ displayText: 0 }, { groups: {} }, { groups: [null] }, { groups: [{ key: 'topic' }] }];
  for (const corrupt of ['{}', '{', '{"rules":[null]}', ...badDisplay.map(extra => JSON.stringify({ rules: [{ ...valid[0], ...extra }] }))]) {
    writeFileSync(file, corrupt);
    assert.equal(checkPlanData(p, dir).errors[0].path, 'rules');
  }
  rmSync(file);
  const path = join(dir, 'plan.json');
  writeFileSync(path, JSON.stringify(p));
  assert.deepEqual(renderPlan(path).files, []);
  assert.deepEqual(checkPlanData(poPlan(), dir).errors, []);
});

test('warnings count effective rules and manual highlights must reference work assigned to the card', (t) => {
  const { p } = setup(t);
  const rules = [rule(1), rule(2, id(1)), rule(3, id(1)), rule(4), rule(5, id(4))];
  p.ledger = [
    { rule: id(1), covers: 'children', status: 'same', now, keep: true, works: ['T1', 'T2', 'T3', 'T4'] },
    { rule: id(4), covers: 'children', status: 'question', question: 'Q1' },
  ];
  const { errors, warnings } = checkLedger(p, rules);
  assert.deepEqual(errors, []);
  assert.ok(warnings.some((w) => w.code === 'ledger-questions' && w.message.startsWith('2')));
  assert.ok(warnings.some((w) => w.code === 'ledger-many-works' && w.subject === id(3)));
  assert.ok(warnings.some((w) => w.code === 'ledger-keep-no-pseudo' && w.subject === 'T1'));
  p.works[0].keyPoints[0].rules = [id(4)];
  assert.ok(checkLedger(p, rules).errors.some((e) => e.path.endsWith('keyPoints[0].rules')));
});

test('ledger replaces heading and work-highlight traces, validates selected references, and keeps decision traces', (t) => {
  const { p, dir, file, rules } = setup(t);
  writeFileSync(join(dir, 'spec.md'), '# 頁面\n顯示日期，細節見次頁。');
  writeFileSync(join(dir, 'sub.md'), '# 次頁\n顯示時區。');
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ docs: {
    'spec.md': { title: '頁面', depth: 0, headings: [{ path: '頁面' }], links: [{ heading: '頁面', text: '次頁', target: 'sub.md' }] },
    'sub.md': { title: '次頁', depth: 1, headings: [{ path: '次頁' }], links: [] },
  } }));
  rules.push({ ...rule(10), doc: 'sub.md', heading: '次頁', text: '顯示時區。' });
  writeFileSync(file, JSON.stringify({ rules }));
  p.ledger![0].references = [{ doc: 'sub.md', heading: '次頁', rules:[id(10)], why:'日期需顯示時區。' }];
  p.ledger!.push({ rule: id(10), status: 'info', note: '時間說明。' });
  p.coverage = { sources: ['spec.md'], linked: ['sub.md'], index: 'index.json', sections: [], omissions: [] };
  const valid = { doc: 'spec.md', heading: '頁面', quote: '顯示日期' };
  const invalid = { ...valid, quote: '錯的原句' };
  p.works[0].keyPoints[0].trace = [[invalid]];
  p.scope.rows = [{ area: '首頁', now: '省略日期。', change: '顯示日期。', trace: [[valid]] }];
  p.settled.items[0].trace = [[valid]];
  assert.deepEqual(checkPlanData(p, dir).errors, []);
  p.settled.items[0].trace = [[invalid]];
  p.scope.rows[0].trace = [[invalid]];
  p.ledger![0].references[0].heading = '未知標題';
  const errors = checkPlanData(p, dir).errors;
  for (const field of ['settled.items', 'scope.rows', 'ledger.' + id(1)]) assert.ok(errors.some((e) => e.path.startsWith(field)), field);
});

const dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO9WgZkAAAAASUVORK5CYII=', 'base64');

test('isolated image manifests feed validation and rendering; originals and exact versioned design exports open in the group lightbox', t => {
  const { p, dir, rules, file } = setup(t);
  const original = readFileSync(join(dir, 'images.json'), 'utf8');
  p.imageManifest = 'review/images.json';
  mkdirSync(join(dir, 'review'));
  writeFileSync(join(dir, p.imageManifest), original);
  for (const name of ['original', 'design', 'older', 'unrelated']) writeFileSync(join(dir, 'review', name + '.png'), dot);
  const current = node + '&version-id=9';
  for (const [name, version, source] of [['design', '9', current], ['older','8',node + '&version-id=8'], ['unrelated','9',current.replace('1-2','3-4')]]) {
    addImage(dir, { file: 'review/' + name + '.png', screen: name, device:'mobile', origin:'figma', version, source }, undefined, p.imageManifest);
  }
  p.ledger![0].design = [current];
  p.ledger![4].design = ['review/design.png'];
  rules[0].groups = [{key:'calendar',title:'日曆'}];
  rules[0].media = [{ src: 'review/original.png', label: '月份標示' }];
  writeFileSync(file, JSON.stringify({rules}));
  const path = join(dir, 'review-plan.json');
  writeFileSync(path, JSON.stringify(p));
  const result = renderPlan(path, {compress:null});
  assert.deepEqual(result.errors, []);
  const html = readFileSync(result.files[1], 'utf8');
  const group = html.split('data-group-title="日曆"')[1].split('class="review-changes"')[0];
  assert.equal((group.match(/class="shot"/g) ?? []).length, 2);
  assert.ok(group.includes('規格原圖 · 月份標示') && group.includes('對應設計稿 · design'));
  assert.ok(!group.includes(' · older') && !group.includes(' · unrelated'));
  // 兩張圖內容相同，HTML 只內嵌一份，兩個縮圖都指向共用清單。
  assert.equal((group.match(/<img data-plan-img="\d+"/g) ?? []).length, 2);
  assert.equal(html.split('data:image/png;base64,' + dot.toString('base64')).length - 1, 1);
  assert.equal(readFileSync(join(dir, 'images.json'), 'utf8'), original);
  assert.equal(loadManifest(dir).length, 1);
  assert.equal(loadManifest(dir, p.imageManifest).length, 4);
  p.ledger![0].design = [node]; // multiple export versions for this node
  writeFileSync(path, JSON.stringify(p));
  const ambiguous = readFileSync(renderPlan(path, {compress:null}).files[1], 'utf8').split('data-group-title="日曆"')[1].split('class="review-changes"')[0];
  assert.match(ambiguous, /設計稿缺圖/);
  assert.equal((ambiguous.match(/class="shot"/g) ?? []).length, 1);
  delete p.imageManifest;
  assert.ok(checkPlanData(p, dir).errors.some(issue => issue.path.endsWith('.design')));
});

test('custom manifests and media cannot select remote URLs, traversal, symlink aliases or active formats', t => {
  const { p, dir, file, rules } = setup(t);
  symlinkSync(join(dir, 'images.json'), join(dir, 'alias.json'));
  for (const target of ['../images.json', 'alias.json', 'https://example.org/file.json', '%2e%2e/images.json', 'missing.json']) {
    p.imageManifest = target;
    assert.ok(checkPlanData(p, dir).errors.some(issue => issue.path === 'imageManifest'), target);
  }
  delete p.imageManifest;
  for (const src of ['../x.png','https://example.org/x.png','img/x.svg','%2e%2e/x.png','img/.private.png']) {
    rules[0].media = [{src,label:'原圖'}];
    writeFileSync(file, JSON.stringify({rules}));
    assert.ok(checkPlanData(p, dir).errors.some(issue => issue.path === 'rules'), src);
  }
  const outside = poFixtureDir();
  t.after(() => rmSync(outside, {recursive:true, force:true}));
  writeFileSync(join(outside, 'other.png'), dot);
  symlinkSync(join(outside, 'other.png'), join(dir, 'other.png'));
  writeFileSync(join(dir, 'wrong.png'), '<svg/>');
  mkdirSync(join(dir, 'folder.png'));
  const image = embedImage(dir);
  for (const src of ['other.png','wrong.png','missing.png','../other.png','folder.png']) assert.equal(image(src, true), '', src);
  assert.equal(image('wrong.png').startsWith('data:image/png;'), true);
  assert.equal(image('wrong.png', true), ''); // the compatibility cache cannot bypass raster checks
});

test('a review batch uses the complete versioned files, validates only its rules and atoms, and retains real cross-section evidence', t => {
  const {p, dir} = setup(t);
  const doc = 'calendar.md', linked = 'reference.md';
  const selected = {doc, heading:'本月'}, other = {doc, heading:'隔月'}, ref = {doc:linked, heading:'日期'};
  const all: SpecRule[] = [
    {...rule(1), ...selected, text:'新增 10ms 提示。'}, {...rule(2), ...selected, text:'保留日期。'},
    {...rule(3), ...other, text:'隔月更新 30ms。'}, {...rule(4), ...ref, text:'日期採當地時區。'},
  ];
  writeFileSync(join(dir, doc), '# 本月\n新增 10ms 提示。\n保留日期。\n# 隔月\n隔月更新 30ms。\n');
  writeFileSync(join(dir, linked), '# 日期\n日期採當地時區。\n');
  p.coverage = {sources:[doc], linked:[linked], index:'index.v2.json', rules:'rules.v2.json', reviewHeadings:[selected], omissions:[]};
  writeFileSync(join(dir,p.coverage.index!), JSON.stringify({docs:{
    [doc]:{title:'日曆', depth:0, headings:[{path:'本月',anchor:'current'},{path:'隔月',anchor:'later'}],
      links:[{heading:'本月',text:'參考日期',target:linked},{heading:'隔月',text:'下次審查的連結',url:'https://example.org/later'}]},
    [linked]:{title:'參考',url:'https://example.org/cal',depth:1,headings:[{path:'日期',anchor:'date'}],links:[]},
  }}));
  writeFileSync(join(dir,p.coverage.rules!), JSON.stringify({rules:all}));
  p.ledger = [
    {rule:id(1),status:'add',change:'加入提示。',works:['T1'],pseudo:'show()',references:[{...ref,rules:[id(4)],why:"使用當地時區。"}]},
    {rule:id(2),status:'same',now},
  ];
  p.apiSnapshots = 'api.v2.json';
  const snapshot = {spec:p.apis[0].spec!,sourceVersion:'2',capturedAt:'2026-01-01',html:'<p>這版的欄位</p>'};
  writeFileSync(join(dir,p.apiSnapshots), JSON.stringify({'#1':snapshot}));
  writeFileSync(join(dir,snapshotFileName(p.ticket)), JSON.stringify({'#1':{...snapshot,html:'<p>其他版的欄位</p>'}}));
  assert.deepEqual(loadLedgerRules(p,dir), JSON.parse(JSON.stringify(all)));
  const path = join(dir,'batch.json');
  writeFileSync(path,JSON.stringify(p));
  const result = renderPlan(path,{compress:null});
  assert.deepEqual(result.errors,[]);
  assert.equal(result.coverageTotal,1);
  for (const output of [renderHtml(p,{rules:all}),renderMarkdown(p,{rules:all}), ...result.files.map(f=>readFileSync(f,'utf8'))]) {
    assert.ok(output.includes('主規格本批 2／3 條 · 引用 1 條'));
    assert.ok(!output.includes('隔月更新 30ms'));
  }
  const html = readFileSync(result.files[1],'utf8');
  assert.ok(html.includes('這版的欄位') && !html.includes('其他版的欄位'));
  assert.ok(html.includes('日期採當地時區。') && html.includes('使用當地時區。') && html.includes('https://example.org/cal#date'));
  assert.ok(!html.includes('href="#rule-' + id(4) + '"'));
  assert.ok(checkCoverage(p,dir,'沒有來源的數字').errors.some(i=>i.message.includes('10ms')));
  const errors = (update: (copy: typeof p) => void) => {
    const copy = structuredClone(p);
    update(copy);
    return checkPlanData(copy,dir).errors;
  };
  assert.ok(errors(copy=>{copy.ledger!.pop();}).some(i=>i.message.includes(id(2)) && i.message.includes('缺少')));
  assert.ok(errors(copy=>{copy.ledger!.push({rule:id(3),status:'info',note:'待後續。'});}).some(i=>i.message.includes(id(3)) && i.message.includes('不在本批')));
  assert.ok(errors(copy=>{delete copy.coverage!.reviewHeadings;}).some(i=>i.message.includes(id(3)) && i.message.includes('缺少')));
  assert.ok(errors(copy=>{copy.coverage!.reviewHeadings=[];}).some(i=>i.path==='coverage.reviewHeadings'));
  assert.ok(errors(copy=>{copy.coverage!.reviewHeadings=[{doc,heading:'不存在'}];}).some(i=>i.path.startsWith('coverage.reviewHeadings')));
  assert.ok(errors(copy=>{copy.coverage!.reviewHeadings=[selected,selected];}).some(i=>i.message.includes('重複')));
  assert.deepEqual(errors(copy=>{copy.ledger![0].references![0].rules=[];}), [], '章節層級引用可以省略規則清單');
  assert.ok(errors(copy=>{copy.ledger![0].references![0].rules=[id(3)];}).some(i=>i.message.includes('子章節')));
  assert.ok(errors(copy=>{copy.ledger![0].references![0].why='文'.repeat(61);}).some(i=>i.path.endsWith('.why')));
  assert.ok(errors(copy=>{copy.ledger![0].references=[{doc:linked,heading:'錯誤章節'}];}).some(i=>i.path.includes('references')));
  assert.ok(errors(copy=>{copy.settled.items=[{text:'確認日期。',trace:[[{...selected,quote:'找不到的句子'}]]}];}).some(i=>i.message.includes('找不到的句子')));
  for (const bad of ['missing.json','../outside.json']){
    assert.ok(errors(copy=>{copy.coverage!.rules=bad;}).some(i=>i.path==='coverage.rules'));
    assert.ok(errors(copy=>{copy.apiSnapshots=bad;}).some(i=>i.path==='apiSnapshots'));
    assert.throws(()=>loadApiSnapshots(dir,p.ticket,bad));
  }
});

test('a linked section in the same source needs specific rules or a documented disposition', t => {
  const { p, dir, file, rules } = setup(t);
  writeFileSync(join(dir,'spec.md'),'## 頁面\n參考備援規則。\n## 備援\n使用唯讀清單。');
  p.coverage = {sources:['spec.md'], index:'index.json', omissions:[], reviewHeadings:[{doc:'spec.md',heading:'頁面'}]};
  writeFileSync(join(dir,'index.json'), JSON.stringify({docs:{'spec.md':{title:'規格',depth:0,headings:[{path:'備援',anchor:'fallback'}],links:[]}}}));
  rules[0].display = [{text:'參考'},{link:{label:'備援',href:'#fallback'}}];
  rules.push({...rule(10),heading:'備援'});
  writeFileSync(file,JSON.stringify({rules}));
  const check = () => checkPlanData(p,dir).errors;
  assert.ok(check().some(e => e.message.includes('S1-0001') && e.message.includes('備援')));
  p.ledger![0].references = [{doc:'spec.md',heading:'備援',rules:[id(10)],why:'空清單時套用唯讀排列'}];
  assert.deepEqual(check(),[]);
  delete p.ledger![0].references;
  p.ledger![0].referenceExceptions = [{href:'#fallback',question:'Q1',reason:'等待確認是否採用此備援'}];
  assert.deepEqual(check(),[]);
  delete p.coverage;
  assert.ok(check().some(e => e.path === 'coverage' && e.message.includes('引用')));
});

test('a page-style anchor finds a unique heading under another top section of the same source', t => {
  const { p, dir, file, rules } = setup(t);
  writeFileSync(join(dir,'spec.md'),'## 頁面\n同通則 1-b。\n## 通則\n### 1-b. A 組｜大廳 ↔ 我的\n顯示大廳。');
  p.coverage = {sources:['spec.md'], index:'index.json', omissions:[], reviewHeadings:[{doc:'spec.md',heading:'頁面'}]};
  const index = (headings: {path:string}[]) => writeFileSync(join(dir,'index.json'), JSON.stringify({docs:{'spec.md':{title:'規格',depth:0,headings,links:[]}}}));
  index([{path:'頁面'},{path:'通則'},{path:'通則 › 1-b. A 組｜大廳 ↔ 我的'}]);
  rules[0].display = [{text:'同通則 '},{link:{label:'1-b',href:'#1-b.-A-%E7%B5%84%EF%BD%9C%E5%A4%A7%E5%BB%B3-%E2%86%94-%E6%88%91%E7%9A%84'}}];
  rules.push({...rule(10),heading:'通則 › 1-b. A 組｜大廳 ↔ 我的'});
  writeFileSync(file,JSON.stringify({rules}));
  assert.ok(checkPlanData(p,dir).errors.some(e => e.message.includes('S1-0001') && e.message.includes('「通則 › 1-b. A 組｜大廳 ↔ 我的」')), '未處理時訊息列出解析後的完整標題');
  p.ledger![0].references = [{doc:'spec.md',heading:'通則 › 1-b. A 組｜大廳 ↔ 我的',rules:[id(10)],why:'底部按鈕依 A 組切換'}];
  assert.deepEqual(checkPlanData(p,dir).errors,[]);
  index([{path:'頁面'},{path:'通則'},{path:'通則 › 1-b. A 組｜大廳 ↔ 我的'},{path:'附錄'},{path:'附錄 › 1-b. A 組｜大廳 ↔ 我的'}]);
  assert.ok(checkPlanData(p,dir).errors.some(e => e.message.includes('S1-0001') && e.message.includes('1-b.-A-組')), '同名標題不只一個時不猜');
});

test('an unmapped input is traceable on the consuming card in both formats', t => {
  const {p,dir} = setup(t);
  const path = join(dir,'plan.json');
  const q = p.questions[0];
  p.works[1].resourceReview!.fieldQuestions = {'M1.status':q.id};
  writeFileSync(path,JSON.stringify(p));
  const out = renderPlan(path,{compress:null});
  assert.ok(out.warnings.some(w => w.code==='work-input-unverified' && w.subject==='T2:M1.status'));
  assert.deepEqual(out.errors,[]);
  for(const f of out.files){
    const body=readFileSync(f,'utf8');
    const coverage = body.split('\n').find(line => line.includes('M1.status') && line.includes('#Q1'));
    assert.ok(coverage, '同一筆缺欄記錄指向待確認問題');
    assert.match(body,/資料來源待確認/);
  }
  p.works[1].resourceReview!.fieldQuestions!['M1.status']='Q999';
  assert.ok(checkPlanData(p,dir).errors.some(e=>e.message.includes('Q999')));
});

test('a calculated decision has one implementation and a separate acceptance example', t => {
  const {p,dir} = setup(t);
  const e=p.ledger![0];
  e.pseudo='ratio = total/count'; e.note='畫面從回應取 ratio。';
  assert.ok(checkPlanData(p,dir).errors.some(x=>x.path.includes('pseudo') && x.message.includes('計算')));
  const logic=p.po!.logic[0];
  logic.work='T1'; logic.purpose='畫面顯示服務回傳的比率。'; logic.code='display(row.ratio)';
  logic.examples=[{input:'測資總量十、筆數二',output:'顯示回傳值五'}];
  e.decision=logic.id;
  assert.ok(checkPlanData(p,dir).errors.some(x=>x.path.includes('decision')));
  delete e.change; delete e.pseudo; delete e.note;
  const path=join(dir,'plan.json'); writeFileSync(path,JSON.stringify(p));
  const out=renderPlan(path,{compress:null}); assert.deepEqual(out.errors,[]);
  for(const f of out.files){
    const body=readFileSync(f,'utf8');
    assert.ok(body.includes(logic.purpose));
    assert.match(body,/測資總量十、筆數二[^<]* → 顯示回傳值五/);
    assert.ok(!body.includes('total/count'));
  }
});

test('struck source text stays readable as deleted, including around a link', (t) => {
  const { p, rules } = setup(t);
  rules[0].text = '~~舊規則 <b>~~ 新規則';
  rules[1].text = '~~照 [舊頁](https://example.com/a) 做~~';
  rules[1].display = [{ text: '~~照 ' }, { link: { label: '舊頁', href: 'https://example.com/a' } }, { text: ' 做~~' }];
  const html = renderHtml(p, { rules });
  assert.ok(html.includes('<del>舊規則 &lt;b&gt;</del> 新規則'));
  assert.match(html, /<del>照 <a [^>]*>舊頁<\/a> 做<\/del>/);
});
