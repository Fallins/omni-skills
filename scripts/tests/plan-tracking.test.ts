import assert from 'node:assert/strict';
import test from 'node:test';
import { arrange, attachReport, trackingMarkdown, trackings } from '../../skills/plan-change/scripts/plan-tracking.ts';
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
