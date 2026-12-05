import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { renderWorkMarkdown } from '../../skills/plan-change/scripts/plan-render.ts';
import type { Evidence, SpecRule } from '../../skills/plan-change/scripts/plan-schema.ts';
import { renderPlan } from '../../skills/plan-change/scripts/plan.ts';
import { poFixtureDir, poPlan } from './fixtures/po-plan.ts';

const evidence: Evidence = {
  port: 'web', repo: 'calendar-web', commit: 'abcdef0123'.repeat(4),
  file: 'src/calendar/activity.ts', symbol: 'retainMarkedDay', lines: [8, 12],
};
const preserve = '已記錄的日期沿用伺服器結果。';
const change = '兩處入口共用同一個提示。';
const add = '清單增加活動起始日。';
const remove = '移除舊的提醒圖示。';
const inlinePseudo = 'showPeriodStart(calendarDay)';
const referencedCode = 'count = 0';
const priorSymbol = 'showLegacyToast';
const node = 'https://www.figma.com/design/CalendarView?node-id=11-22';
const originals = ['簽到完成後應以共通提示告知結果。', '活動清單標記起始日期。', '已記錄的日期必須保留。', '提示圖示停用。', '提示列依節點設計。'];
const rules: SpecRule[] = originals.map((text, i) => ({
  id: 'S1-' + String(i + 1).padStart(4, '0'), doc: 'activity.md', heading: '活動提示', text, hash: 'a'.repeat(12),
}));

function setup(t: TestContext) {
  const dir = poFixtureDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const plan = poPlan();
  const [first, second] = plan.works;
  for (const work of plan.works) {
    work.keyPoints = [];
    work.designs = (work.screens ?? []).flatMap((screen, screenIndex) =>
      plan.po!.screens.find((s) => s.id === screen)!.states.map((state, stateIndex) => ({
        screen, state, node: node.replace('11-22', (screenIndex + 20) + '-' + (stateIndex + 1)),
      })),
    );
  }
  plan.ledger = [
    { rule: rules[0].id, status: 'change', now: { text: '提示各自顯示。', evidence: [{ ...evidence, symbol: priorSymbol }] }, change, works: [first.id, second.id], pseudo: 'L1' },
    { rule: rules[1].id, status: 'add', now: { text: '已查證目前缺少起始日。', evidence: [evidence] }, change: add, works: [first.id], pseudo: inlinePseudo },
    { rule: rules[2].id, status: 'same', now: { text: preserve, evidence: [evidence] }, keep: true, works: [first.id] },
    { rule: rules[3].id, status: 'remove', now: { text: '列表有舊圖示。', evidence: [evidence] }, change: remove, works: [first.id] },
    { rule: rules[4].id, status: 'visual', works: [first.id], design: [node] },
  ];
  plan.scope.rationale = [{ text: '活動識別方式已與客服核對。' }];
  plan.scope.sources = [{ label: '活動識別會議紀錄', href: 'guide.md' }];
  writeFileSync(join(dir, plan.ticket.toLowerCase() + '-rules.json'), JSON.stringify({ rules }));
  const path = join(dir, 'plan.json');
  writeFileSync(path, JSON.stringify(plan));
  return { path, plan };
}

/** Keep the summary of a closed disclosure visible, including in nested HTML or Markdown disclosures. */
function firstView(source: string): string {
  const folds: { open: boolean; summary: boolean }[] = [];
  source = source.replace(/<dialog\b[\s\S]*?<\/dialog>/g,'').replace(/<div class="ui-panel"[^>]* hidden>[\s\S]*?data-collapse=""[\s\S]*?<\/button><\/div>/g,'');
  let result = '';
  for (const token of source.split(/(<\/?(?:details|summary)\b[^>]*>)/gi)) {
    if (/^<details\b/i.test(token)) folds.push({ open: /\sopen\b/i.test(token), summary: false });
    else if (/^<\/details/i.test(token)) folds.pop();
    else if (/^<\/?summary\b/i.test(token) && folds.length) folds[folds.length - 1].summary = /^<summary\b/i.test(token);
    else if (folds.every((f) => f.open || f.summary)) result += token;
  }
  return result;
}

function htmlPage(html: string, id: string): string {
  const start = html.indexOf('<section class="page" id="' + id + '"');
  assert.notEqual(start, -1, id);
  const next = html.indexOf('<section class="page"', start + 1);
  return html.slice(start, next < 0 ? html.indexOf('</main>', start) : next).replace(/<nav class="pager">[\s\S]*?<\/nav>/g, '');
}

function between(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, start + ' … ' + end);
  return source.slice(from, to);
}

function assertCard(card: string, plan: ReturnType<typeof poPlan>, originalsInCard: boolean) {
  const visible = firstView(card);
  const [work, shared] = plan.works;
  for (const text of [work.name, '★★★', work.summary, work.owner, work.start, '要等', '卡住的問題', work.acceptance[0], work.risk,
    change, add, remove, preserve, shared.name, '設計稿', 'node-id=11-22']) assert.ok(visible.includes(text), '第一眼缺少 ' + text);
  for (const id of [rules[0].id, rules[1].id, rules[3].id]) assert.ok(visible.includes('#rule-' + id));
  for (const binding of work.designs!) assert.ok(visible.includes(new URL(binding.node).search), binding.screen + ' ' + binding.state);
  for (const text of [evidence.repo, evidence.file, evidence.commit, evidence.symbol, inlinePseudo, referencedCode, 'DSM', '陰影']) {
    assert.ok(card.includes(text), '展開後缺少 ' + text);
    assert.ok(!visible.includes(text), '收合時已顯示 ' + text);
  }
  for (const [now,target] of [['提示各自顯示。',change],['沒有',add],['列表有舊圖示。',remove]]) {
    const row = between(visible, 'data-change="now" data-label="現在">'+now, '</tr>');
    assert.ok(row.includes('data-change="target" data-label="改成">'+target));
  }
  const changed = between(card, 'data-label="改成">'+change, '</tbody>');
  assert.match(changed, /虛擬碼（1 段）/);
  assert.match(changed, /程式證據（1 筆）/);
  assert.ok(changed.includes(referencedCode) && changed.includes(priorSymbol));
  const kept = between(card, '<span>' + preserve + '</span>', card.includes('work-card-v6') ? '</tbody>' : '</details></li>');
  assert.ok(kept.includes(evidence.symbol));
  assert.match(kept, /8–12/);
  assert.ok(card.includes('完整規則清單（5）'));
  if (originalsInCard) for (const text of originals) assert.ok(card.includes(text) && !visible.includes(text), text);
  assert.ok(visible.includes('#po-F1') && card.includes('#po-K1'), '連到此卡負責的流程與文案');
  assert.ok(!visible.includes('#po-K1') && visible.includes('文案與翻譯（1 筆）'), '文案預設收合');
  assert.equal(card.includes(plan.po!.flows[0].failures[0].handling), card.includes('work-card-v6'), 'HTML 就地列出本卡流程，Markdown 保留來源入口');
  let depth = 0;
  for (const tag of card.matchAll(/<\/?details\b[^>]*>/g)) {
    depth += tag[0].startsWith('</') ? -1 : 1;
    assert.ok(depth === 0 || depth === 1, '工作卡的摺疊不可巢狀');
  }
}

test('renderPlan publishes visible card responsibilities, changes, retained behaviour and state design, with adjacent evidence and pseudo controls', (t) => {
  const { path, plan } = setup(t);
  const result = renderPlan(path, { compress: null });
  assert.deepEqual(result.errors, []);
  const [md, html] = result.files.map((f) => readFileSync(f, 'utf8'));
  const card = htmlPage(html, 'T1');
  assertCard(card, plan, true);
  assert.match(card, /aria-controls="card-list-T1"/);
  assertCard(between(md, '### T1 ', '### T2 '), plan, false);
  assert.ok(card.includes('href="#T2"'));
  for (const rule of rules) {
    assert.equal(html.split('id="rule-' + rule.id + '"').length - 1, 1, rule.id);
    assert.equal(md.split('id="rule-' + rule.id + '"').length - 1, 1, rule.id);
  }
  for (const target of ['po-S1', 'po-F1', 'po-K1', 'api-2']) {
    assert.ok(md.includes('plan.html#' + target));
    assert.ok(html.includes('id="' + target + '"'));
  }
  const second = htmlPage(html, 'T2');
  assert.match(firstView(second), /href="#T1"/);
  assert.ok(second.includes(originals[0]) && !second.includes(originals[1]));
});

test('extracted Markdown has local rule anchors and precise links to shared specs in the named full plan', (t) => {
  const { path, plan } = setup(t);
  const namedPath = join(dirname(path), 'calendar review.json');
  writeFileSync(namedPath, JSON.stringify(plan));
  const rendered = renderPlan(namedPath, { compress: null });
  assert.deepEqual(rendered.errors, []);
  assert.ok(readFileSync(rendered.files[0], 'utf8').includes('calendar%20review.html#po-F1'));
  const first = renderWorkMarkdown(plan, 'T1', { rules, planHref: 'calendar-review.html' });
  assertCard(first, plan, true);
  assert.ok(first.includes('calendar-review.html#po-F1') && first.includes('calendar-review.html#T2'));
  for (const rule of rules) assert.ok(first.includes('id="rule-' + rule.id + '"'));
  const second = renderWorkMarkdown(plan, 'T2', { rules });
  assert.ok(second.includes(referencedCode) && !firstView(second).includes(referencedCode));
  assert.ok(!second.includes(inlinePseudo));
});

test('one complete-list disclosure includes the full outer group, descendant headings, clean rule text and aggregate counts', (t) => {
  const { path, plan } = setup(t);
  const parentId = 'S1-0047';
  const outer = { key: 'summary', title: '週次摘要' };
  const local: SpecRule[] = Array.from({ length: 16 }, (_, i) => ({
    ...rules[0], id: 'S1-' + String(47 + i).padStart(4, '0'), parent: i ? parentId : undefined,
    text: 'raw-asset-marker-' + i, displayText: i === 9 ? '' : '週次條件' + (i + 1) + '。',
    groups: i < 5 || i === 15 ? [outer] : [outer, i < 10 ? { key: 'color', title: '標記色' } : { key: 'time', title: '時間' }],
  }));
  plan.ledger = [{ rule: parentId, status: 'change', covers: 'children', now: { text: '目前不顯示週次。', evidence: [evidence] },
    change, works: ['T1'], pseudo: inlinePseudo }];
  writeFileSync(path, JSON.stringify(plan));
  writeFileSync(join(dirname(path), plan.ticket.toLowerCase() + '-rules.json'), JSON.stringify({ rules: local }));
  const result = renderPlan(path, { compress: null });
  assert.deepEqual(result.errors, []);
  const [md, html] = result.files.map((f) => readFileSync(f, 'utf8'));
  const single = renderWorkMarkdown(plan, 'T1', { rules: local });
  for (const output of [md, single, htmlPage(html, 'T1')]) {
    assert.ok(!output.includes('raw-asset-marker'));
    const label = '<summary>週次摘要（調整 16）</summary>';
    const pos = output.indexOf(label);
    assert.ok(pos >= 0 && output.indexOf(label, pos + 1) === -1);
    const group = output.slice(pos, output.indexOf('</details>', pos));
    for (const r of local) assert.ok(group.includes(r.id), r.id);
    assert.ok(group.includes('標記色（調整 5）') && group.includes('時間（調整 5）'));
    assert.ok(group.indexOf('週次條件16。') > group.indexOf('週次條件15。'));
  }
  for (const card of [htmlPage(html, 'T1'), between(md, '### T1 ', '### T2 '), single]) {
    assert.equal(firstView(card).split(change).length - 1, 1, '涵蓋子規則的變更短句只列一次');
  }
});

test('reviewers can read the decisions, scope and guide immediately and look up question context in the appendix', (t) => {
  const { path, plan } = setup(t);
  plan.scope.rows = [{ area: '獎勵提示', now: '各入口各自顯示。', change: '統一提醒。', inferred: '依入口需求判讀。' }];
  writeFileSync(path, JSON.stringify(plan));
  const result = renderPlan(path, { compress: null });
  assert.deepEqual(result.errors, []);
  const [md, html] = result.files.map((f) => readFileSync(f, 'utf8'));
  for (const decisions of [htmlPage(html, 'decisions'), between(md, '## 1. 決策頁', '## 2. 工作總覽')]) {
    for (const text of [plan.questions[0].ask, plan.scope.rows[0].change, plan.settled.items[0].text, plan.criticalPath[0].text]) {
      assert.ok(firstView(decisions).includes(text), text);
    }
    assert.ok(decisions.includes('#Q1'));
    assert.ok(!decisions.includes(plan.questions[0].canDoNow!));
    for (const text of [plan.scope.rationale[0].text, plan.scope.sources[0].label]) {
      assert.ok(decisions.includes(text), text);
      assert.ok(!firstView(decisions).includes(text), text);
    }
  }
  assert.match(htmlPage(html, 'decisions'), /aria-controls="impact-definitions"/);
  const appendix = htmlPage(html, 'appendix-questions');
  assert.ok(appendix.includes('id="Q1"') && appendix.includes(plan.questions[0].canDoNow!));
  assert.doesNotMatch(htmlPage(html, 'home'), /<details/);
  assert.match(htmlPage(html, 'overview'), /<summary>分批流程圖（\d+ 項工作）<button[^>]+aria-controls="overview-flow-help"/);
  for (const id of ['po-model', 'po-data', 'po-logic']) {
    const page = htmlPage(html, id);
    assert.match(page, /aria-controls=/);
    assert.doesNotMatch(page, /<details\b/);
  }
});

test('unassigned retained rules publish their evidence in Markdown and render source markup as text', (t) => {
  const { path, plan } = setup(t);
  const unassigned: SpecRule = { ...rules[0], id: 'S1-0006', text: '保留 </details><script>sourceText</script> 的字樣。' };
  const repoEvidence = { ...evidence, repo: 'calendar-engine', commit: 'b'.repeat(40), file: 'src/calendar/parser.ts', symbol: 'parseRetainedText' };
  plan.ledger!.push({ rule: unassigned.id, status: 'same', now: { text: '解析器保留原字樣。', evidence: [repoEvidence] } });
  writeFileSync(path, JSON.stringify(plan));
  writeFileSync(join(dirname(path), plan.ticket.toLowerCase() + '-rules.json'), JSON.stringify({ rules: [...rules, unassigned] }));
  const result = renderPlan(path, { compress: null });
  assert.deepEqual(result.errors, []);
  const [md, html] = result.files.map((f) => readFileSync(f, 'utf8'));
  for (const value of [repoEvidence.repo, repoEvidence.commit, repoEvidence.file, repoEvidence.symbol]) assert.ok(md.includes(value), value);
  assert.ok(!firstView(md).includes(repoEvidence.symbol));
  for (const output of [md, html]) {
    assert.ok(output.includes('&lt;/details&gt;&lt;script&gt;sourceText&lt;/script&gt;'));
    assert.ok(!output.includes('</details><script>sourceText</script>'));
  }
});
