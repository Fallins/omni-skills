import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { arrange, attachReport, publishCopy, trackingMarkdown, trackings } from '../../skills/plan-change/scripts/plan-tracking.ts';
import { developmentPlanHash } from '../../skills/plan-change/scripts/plan-development.ts';
import { shareRepeatedQuotes, writePublication } from '../../skills/plan-change/scripts/plan.ts';
import { GENERATED_MARK } from '../../skills/plan-change/scripts/plan-render.ts';
import type { Plan } from '../../skills/plan-change/scripts/plan-schema.ts';

const plan = { ticket: 'X-1', works: [], questions: [], settled: { items: [] }, po: { development: { milestones: [] } } } as unknown as Plan;
const report = { ticket: 'X-1', digest: 'abc', issues: [] } as never;

test('without a tracking report the pages and markdown are unchanged', () => {
  const pages = [{ id: 'home', group: '開始', nav: '怎麼讀這份', body: '<h2>怎麼讀這份</h2>' }];
  assert.equal(arrange(plan, pages, false), pages);
  assert.equal(trackingMarkdown(plan, '# md'), '# md');
});

test('a report must match the plan ticket and digest and have no open issues', () => {
  assert.throws(() => attachReport(plan, 'other', report), /追蹤報告與計畫不一致/);
  assert.throws(() => attachReport(plan, 'abc', { ...(report as object), issues: ['x'] } as never), /追蹤報告與計畫不一致/);
  attachReport(plan, 'abc', report);
  assert.ok(trackings.has(plan));
});

test('the publish copy withholds unreviewed cards and never changes the source plan', () => {
  const source = {
    ticket: 'X-1', questions: [], settled: { items: [] },
    works: [{ id: 'A', name: '已審', summary: '公開摘要' }, { id: 'B', name: '未審', summary: '內部摘要' }],
    workGroups: [{ name: '組', works: ['B'], page: { id: 'g', file: 'g.html' } }],
    po: { development: { milestones: [], basis: { record: 'r', plan: '', evidence: 'e' } } },
  } as unknown as Plan;
  source.po!.development!.basis.plan = developmentPlanHash(source);
  const before = JSON.stringify(source);
  assert.throws(() => publishCopy(source), /待審核/);
  const base = { ...(report as object), affected: ['A', 'B'], affectedMs: [], branch: [{ path: 'b.ts', cards: ['B'] }], code: [], history: [{ at: '2026-12-17T00:00:00Z', note: '基準', head: '0'.repeat(40) }], docs: [], groups: [], principles: [], progress: {}, demos: [],
    delta: [{ id: 'd', label: 'x', kind: 'k', cards: ['B'] }, { id: 'e', label: 'y', kind: 'k', cards: ['A', 'B'] }], head: '0'.repeat(40), at: '2026-12-18T00:00:00Z', unreviewed: ['B'] };
  attachReport(source, 'abc', base as never);
  const { plan: copy, anchors, hidden } = publishCopy(source);
  assert.equal(JSON.stringify(source), before);
  assert.deepEqual(hidden, ['B']);
  assert.equal(copy.works[0].summary, '公開摘要');
  assert.doesNotMatch(JSON.stringify(copy), /內部摘要/);
  assert.equal(copy.po!.development!.basis.plan, developmentPlanHash(copy));
  const tracked = trackings.get(copy)!;
  assert.deepEqual(tracked.affected, ['A']);
  assert.deepEqual(tracked.branch, []);
  assert.deepEqual(tracked.delta.map((d) => [d.id, d.cards]), [['e', ['A']]]);
  const pages = () => [
    { id: 'development-plan', group: '開始', nav: '開發計畫', body: '<h2>開發計畫</h2>' },
    { id: 'overview', group: '開始', nav: '總覽', body: '<h2>工作總覽</h2>' },
    { id: 'appendix-questions', group: '附錄', nav: '待確認', body: '<h2>待確認</h2>' },
    { id: 'decisions', group: '開始', nav: '決策頁', body: '<h3 data-block="scope">範圍</h3><h3 data-block="settled">已定</h3><h3 data-block="critical">交付前</h3>' },
    { id: 'A', group: '工作卡', nav: 'A 已審', body: '<h2>A 已審</h2><p>公開內文</p>' },
    { id: 'B', group: '工作卡', nav: 'B 未審', body: '<h2>B 未審</h2><p id="B-part">內部內文</p>' },
    { id: 'g', group: '工作卡', nav: '組', body: '<h2>組</h2><p>內部導讀</p>' },
    { id: 'spec-map', group: '共用規格', nav: '規格對照', body: '<h2>規格對照</h2><p>規則</p>' },
    { id: 'po-copy', group: '共用規格', nav: '文案', body: '<div><header class="po-title"><h2>文案</h2><button>!</button></header><p>內容</p></div>' },
  ];
  const out = new Map(arrange(copy, pages(), false).map((p) => [p.id, p.body]));
  assert.match(out.get('A')!, /公開內文/);
  assert.match(out.get('B')!, /B 未審<\/h2>.*審核中，尚未發布/);
  assert.doesNotMatch([...out.values()].join(''), /內部內文|內部導讀/);
  assert.match(out.get('spec-map')!, /還有 1 張工作卡在審核/);
  assert.match(out.get('po-copy')!, /<button>!<\/button><\/header><p class="track-note">還有 1 張/);
  assert.equal(anchors.get('B-part'), 'B');
  assert.match(arrange(source, pages(), false).find((p) => p.id === 'B')!.body, /內部內文/);
});

test('a publication folder externalizes images, retargets withheld anchors and refuses foreign folders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'plan-publish-'));
  try {
    writeFileSync(join(dir, 'lesson.html'), '<a href="draft.html">草稿</a><a href="#x">內</a>');
    writeFileSync(join(dir, 'draft.html'), 'internal');
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const image = `<img src="data:image/png;base64,${png}" alt="a">`;
    const html = `<!-- ${GENERATED_MARK} -->${image}${image}<a href="#B-part">x</a><a href="lesson.html#x">課</a><a href="https://example.test">外</a>`;
    const out = join(dir, 'publish');
    const files = writePublication(dir, 'plan', out, html, new Map([['B-part', 'B']]));
    assert.equal(files.length, 3);
    const page = readFileSync(join(out, 'plan.html'), 'utf8');
    assert.doesNotMatch(page, /data:image|#B-part/);
    assert.match(page, /href="#B"/);
    const name = /src="(img\/[a-f0-9]+\.png)"/.exec(page)![1];
    assert.equal(readFileSync(join(out, name)).toString('base64'), png);
    assert.equal(readFileSync(join(out, 'lesson.html'), 'utf8'), '草稿<a href="#x">內</a>');
    assert.equal(existsSync(join(out, 'draft.html')), false);
    writePublication(dir, 'plan', out, html, new Map());
    mkdirSync(join(dir, 'other'));
    writeFileSync(join(dir, 'other', 'mine.txt'), 'keep');
    assert.throws(() => writePublication(dir, 'plan', join(dir, 'other'), html, new Map()), /已有其他檔案/);
    assert.throws(() => writePublication(dir, 'plan', dir, html, new Map()), /發布資料夾不能是/);
    assert.throws(() => writePublication(dir, 'plan', out, '<a href="../secret.md">x</a>', new Map()), /不在計畫資料夾內/);
    assert.equal(readFileSync(join(dir, 'other', 'mine.txt'), 'utf8'), 'keep');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('repeated quotes are stored once and restored to the same markup when the page opens', () => {
  const quote = (n: number, text: string) => `<li><a href="#rule-S1-${n}" class="chip">S1-${n}</a> ${text}</li>`;
  const fold = (id: string) => `<button type="button" data-collapse="" aria-controls="${id}" aria-expanded="true" data-ui="secondary">收合</button>`;
  const panel = (id: string, body: string) => `<div class="ui-panel" id="${id}" hidden>${body}${fold(id)}</div>`;
  const a = quote(1, '甲 <a href="https://example.test">外</a>'), b = quote(2, '乙<br>"引號" & 斜線');
  const local = `<ul>${quote(3, '<a href="ref.md">本機</a>')}</ul>`;
  const body = panel('q-1', `<ul>${a}${b}</ul>`) + panel('q-2', `<ul>${b}${a}</ul>`) + local;
  const out = shareRepeatedQuotes(`<html><body>${body}<script>const x="\\u003cp>a\\u003c/p>\\u003c/pre>\\u003cscript>";</script></body></html>`);
  assert.equal(out.split('甲').length, 2);
  assert.ok(out.includes(local));
  assert.ok(out.includes('const x="<p>a<\\/p>\\u003c/pre>\\u003cscript>";'));
  const table = JSON.parse(/id="shared-quotes">([\s\S]*?)<\/script>/.exec(out)![1]) as string[];
  const restored = out
    .replace(/<ul data-quotes="([^"]*)"><\/ul>/g, (_w, ids: string) => `<ul>${ids.split(' ').map((i) => table[Number(i)]).join('')}</ul>`)
    .replace(/id="([^"]+)" hidden>((?:(?!<i data-fold)[\s\S])*)<i data-fold><\/i>/g, (_w, id: string, inner: string) => `id="${id}" hidden>${inner}${fold(id)}`);
  assert.ok(restored.includes(body));
  assert.equal(shareRepeatedQuotes('<body><p>無清單</p></body>'), '<body><p>無清單</p></body>');
});
