import assert from 'node:assert/strict';
import test from 'node:test';
import { renderHtml } from '../../skills/plan-change/scripts/plan-render.ts';
import type { DocIndex, LedgerEntry, SpecRule } from '../../skills/plan-change/scripts/plan-schema.ts';
import { poPlan } from './fixtures/po-plan.ts';

const heading = '日期規則';
const secondHeading = '日期規則（2）';
const main = 'calendar.md';
const reference = 'display.md';
const node = 'https://www.figma.com/design/Calendar?node-id=4-5';
const now = { text: '目前顯示整年。', evidence: [{ repo: 'calendar-web', commit: 'b'.repeat(40), file: 'src/year.ts', symbol: 'showWholeYear', port: 'web' as const }] };
const pseudo = 'showMonth(selectedMonth)';
const makeId = (doc: string, n: number) => (doc === main ? 'S1-' : 'S2-') + String(n).padStart(4, '0');

function fixture(referenceUrl = 'https://docs.example.org/display') {
  const plan = poPlan();
  plan.ledger = [];
  plan.works.forEach((w) => { w.keyPoints = []; });
  const rules: SpecRule[] = [];
  const add = (text: string, decision: Omit<LedgerEntry, 'rule'>, doc = main, section = heading, parent?: string) => {
    const id = makeId(doc, 1 + rules.filter((r) => r.doc === doc).length);
    const rule = { id, doc, heading: section, parent, text, hash: 'a'.repeat(12) };
    rules.push(rule);
    plan.ledger!.push({ rule: id, ...decision });
    return id;
  };
  const owner = add('顯示選取月份。', { status: 'change', change: '切換為單月。', now, works: ['T1'], pseudo, references: [{ doc: reference, heading, rules:[makeId(reference,1)], why:"指定選取月份的字型。" }] });
  const child = add('保留選取的日期。', { status: 'same', now }, main, heading, owner);
  add('日期欄位維持唯讀。', { status: 'same', now }, main, heading, child);
  // 直接渲染編輯中的草稿，以驗證四種未掛卡的規則仍能被篩選出來。
  add('加入週次。', { status: 'add', change: '新增週次欄。', pseudo: 'weekOf(date)', works: [] });
  add('調整欄寬。', { status: 'change', change: '依畫面調整。', now, pseudo, works: [] });
  add('移除上一年。', { status: 'remove', now });
  add('日期標示為粗體。', { status: 'visual', design: [node] });
  add('依原生介面處理。', { status: 'other-port', port: 'app' });
  add('跨年行為待確認。', { status: 'question', question: 'Q1' });
  add('平台共用日曆。', { status: 'info', note: '背景。' });
  add('另有摘要圖示。', { status: 'visual', design: [node], works: ['T2'] }, main, secondHeading);
  add('字型大小依設計。', { status: 'visual', design: [node], works: ['T1'] }, reference);
  for (const [i, rule] of rules.slice(0, 7).entries()) {
    rule.groups = [{ key: 'calendar', title: '月曆' }];
    if (i === 1 || i === 2) rule.groups.push({ key: 'dates', title: '日期' });
  }
  rules[0].displayText = rules[0].text;
  rules[0].text = '轉換器的標記' + rules[0].text;
  const index: DocIndex = { docs: {
    [main]: { title: '行事曆', url: 'https://docs.example.org/calendar', depth: 0,
      headings: [{ path: heading, anchor: 'calendar' }, { path: secondHeading, anchor: 'calendar-again' }],
      links: [{ heading, text: '字體規格', target: reference }] },
    [reference]: { title: '日曆顯示', url: referenceUrl, depth: 1, headings: [{ path: heading, anchor: 'display' }], links: [] },
  } };
  plan.coverage = { sources: [main], linked: [reference], index: 'index.json', omissions: [] };
  const texts = { [main]: '# ' + heading + '\n\n' + rules[0].text + '\n\n# ' + heading + '\n\n另有摘要圖示。', [reference]: '# ' + heading + '\n\n字型大小依設計。' };
  const sourceHashes = { [main]: 'c'.repeat(64), [reference]: 'd'.repeat(64) };
  const html = renderHtml(plan, { rules, coverage: { texts, index, sourceHashes, markdown: '' } });
  const start = html.indexOf('<section class="page" id="spec-map"');
  assert.ok(start >= 0);
  const page = html.slice(start, html.indexOf('<section class="page"', start + 1));
  return { rules, html, page };
}

const attr = (tag: string, name: string) => tag.match(new RegExp('\\s' + name + '="([^"]*)"'))?.[1];
type Fold = { tag: string; start: number; end: number; summary: string; content: string };

/** Read only disclosure boundaries; nested rule rows and reference previews each keep their own summary. */
function disclosures(source: string): Fold[] {
  const folds: Fold[] = [], stack: Fold[] = [];
  let summaryStart = 0;
  for (const match of source.matchAll(/<\/?(?:details|summary)\b[^>]*>/gi)) {
    const tag = match[0], at = match.index!;
    if (/^<details\b/i.test(tag)) {
      const fold = { tag, start: at, end: -1, summary: '', content: '' };
      folds.push(fold);
      stack.push(fold);
    } else if (/^<summary\b/i.test(tag)) summaryStart = at + tag.length;
    else if (/^<\/summary/i.test(tag)) stack.at(-1)!.summary = source.slice(summaryStart, at);
    else {
      const fold = stack.pop()!;
      fold.end = at + tag.length;
      fold.content = source.slice(fold.start, fold.end);
    }
  }
  assert.equal(stack.length, 0);
  return folds;
}

const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

const articles = (page: string) => [...page.matchAll(/(<article\b[^>]*data-rule-id[^>]*>)([\s\S]*?)<\/article>/g)]
  .map(([markup, tag, content]) => ({ markup, tag, content }));

test('each actual subheading and ungrouped run has one check; rows have unique anchors and each child belongs to its group', () => {
  const { page, rules, html } = fixture();
  const folds = disclosures(page);
  const sections = folds.filter((f) => /\sdata-rule-section\b/.test(f.tag));
  assert.deepEqual(sections.map(s => /\sopen\b/.test(s.tag)), [true]);
  assert.equal((page.match(/<section class="sm-sec rule-section" data-rule-section/g) ?? []).length, 2);
  const rows = articles(page);
  assert.equal(rows.length, rules.length);
  const rowById = new Map(rows.map(row => [attr(row.tag, 'data-rule-id'), row]));
  assert.deepEqual(rules.slice(0, 3).map(rule => Number(attr(rowById.get(rule.id)!.tag, 'data-rule-depth'))), [0, 1, 2]);
  for (const rule of rules) {
    assert.equal(html.split('id="rule-' + rule.id + '"').length - 1, 1);
    assert.ok(rowById.get(rule.id)!.content.includes(rule.displayText ?? rule.text));
  }
  assert.ok(!page.includes('轉換器的標記'));
  const buttons = [...page.matchAll(/(<summary\b[^>]*data-rule-group=[^>]*>)([\s\S]*?)<\/summary>/g)];
  assert.deepEqual(buttons.map(([, tag]) => attr(tag, 'data-group-title')), ['月曆', '日期', heading, secondHeading, heading]);
  assert.match(plain(buttons[0][2]), /月曆\s*（7 條/);
  assert.match(plain(buttons[1][2]), /日期\s*（2 條/);
  const root = attr(buttons[0][1], 'data-rule-group')!;
  assert.ok(rules.slice(0, 7).every(rule => attr(rowById.get(rule.id)!.tag, 'data-group-path')!.split(' ').includes(root)));
  const keys = [...page.matchAll(/<input\b[^>]*>/g)].map(m => attr(m[0], 'data-key')).filter(Boolean);
  assert.equal(keys.length, 5);
  assert.equal(new Set(keys).size, 5);
  assert.deepEqual(keys.slice(0, 2).map(key => JSON.parse(key!.replaceAll('&quot;', '"'))),
    [[main, heading, 'calendar'], [main, heading, 'calendar', 'dates']]);
  assert.match(plain(page), /已核對\s*0\s*[／/]\s*5\s*組/);
  const record = folds.find(f => plain(f.summary).includes('檢查紀錄'));
  assert.ok(record && !/\sopen\b/.test(record.tag));
  assert.match(plain(record.summary), /2 份來源/);
  assert.match(plain(record.content), /12 條規則/);
  for (const text of [main, reference, 'c'.repeat(64), 'd'.repeat(64)]) assert.ok(record.content.includes(text));
});

test('actionable rules show their original, current, target and work; other statuses and the counted evidence remain reachable', () => {
  const { page, rules } = fixture();
  const first = articles(page)[0].content;
  const summary = first.slice(0, first.indexOf('<div class="ui-panel"'));
  assert.ok(summary.includes('切換為單月。') && summary.includes('#T1'));
  assert.ok(!first.includes('<details'));
  for (const [label, text] of [['規格原句', rules[0].displayText!], ['現在', now.text], ['改成', '切換為單月。'], ['工作卡', '#T1']]) {
    assert.ok(summary.split('data-column="' + label + '"')[1]?.includes(text), label);
  }
  assert.ok(!summary.includes('現況（1 筆）'));
  const removal = articles(page).find(row => attr(row.tag, 'data-rule-id') === rules[5].id)!;
  assert.match(removal.content, /data-column="改成">移除此行為</);
  assert.ok(removal.content.includes(now.text));
  assert.match(page, /<summary>不用動手的規則[^<]*已符合 2/);
  assert.match(page, /<summary>不用動手的規則[^<]*依設計稿 1/);
  assert.match(page, /<summary>不用動手的規則[^<]*說明 1/);
  const other = articles(page).filter(row => [rules[7].id,rules[8].id].includes(attr(row.tag,'data-rule-id')!)).map(row => row.content).join('');
  assert.ok(other.includes('另一端') && other.includes('待確認') && other.includes('#Q1'));
  for (const [label, text] of [['程式證據（1 筆）', now.evidence[0].symbol],
    ['虛擬碼（1 段）', pseudo], ['引用原文（1 節）', rules.at(-1)!.text]]) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const id = new RegExp('aria-controls="([^"]+)"[^>]*>' + escaped).exec(first)?.[1];
    assert.ok(id, label);
    const panel = first.split('<div class="ui-panel" id="' + id + '"')[1].split('</button></div>')[0];
    assert.ok(panel.includes(text) && !summary.includes(text), text);
  }
  assert.ok(first.includes('#rule-' + rules.at(-1)!.id));
});

test('all five filters are available; unassigned includes just the four actionable statuses without work', () => {
  const { page, rules } = fixture();
  const controls = [...page.matchAll(/<button\b[^>]*>/g)].map(m => attr(m[0], 'data-rule-filter')).filter(Boolean);
  assert.deepEqual(new Set(controls), new Set(['all', 'changes', 'unassigned', 'question', 'other-port']));
  const membership = new Map(articles(page).map(row => [attr(row.tag, 'data-rule-id'), attr(row.tag, 'data-rule-filters')!.split(/\s+/)]));
  const matching = (filter: string) => rules.filter(r => membership.get(r.id)?.includes(filter)).map(r => r.id);
  assert.deepEqual(matching('all'), rules.map(r => r.id));
  assert.deepEqual(matching('unassigned'), rules.slice(3, 7).map(r => r.id));
  assert.deepEqual(matching('question'), [rules[8].id]);
  assert.deepEqual(matching('other-port'), [rules[7].id]);
  assert.deepEqual(matching('changes'), [rules[0], ...rules.slice(3, 6)].map(r => r.id));
});

test('section links point to the indexed original and reject unsafe or credential-bearing source URLs', () => {
  const { page } = fixture();
  for (const url of ['https://docs.example.org/calendar#calendar', 'https://docs.example.org/calendar#calendar-again', 'https://docs.example.org/display#display']) {
    assert.ok(page.includes('href="' + url + '"'), url);
  }
  for (const unsafe of ['javascript:alert(1)', 'https://name:private@docs.example.org/display']) {
    const bad = fixture(unsafe).page;
    assert.ok(!bad.includes('href="' + unsafe));
    assert.ok(!bad.includes('name:private@'));
  }
});
