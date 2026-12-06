import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { loadUpdateSummary, updateLines } from '../../skills/plan-change/scripts/plan-update-summary.ts';

test('更新摘要綁定計畫內容，採已記錄的時間顯示，沒有紀錄的舊計畫可照常讀取', (t) => {
  const d = mkdtempSync(join(tmpdir(), 'plan-summary-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const path = join(d, 'plan.json');
  writeFileSync(path, '{}');
  assert.equal(loadUpdateSummary(path), undefined);
  const data = {
    schemaVersion: 1,
    updateId: 'review-a',
    planHash: createHash('sha256').update('{}').digest('hex'),
    approvedAt: '2025-01-01T19:00:00Z',
    appliedAt: null,
    items: [
      {
        kind: 'review_feedback',
        target: 'Q1',
        reason: '確認清單範圍',
        works: ['T1'],
        observedAt: null,
        sourceAt: null,
      },
    ],
  };
  writeFileSync(join(d, 'plan.update.json'), JSON.stringify(data));
  const lines = updateLines(loadUpdateSummary(path)!);
  assert.match(lines[0], /2025-01-02 03:00:00/);
  assert.match(lines[1], /審閱回饋 · Q1/);
  assert.deepEqual(updateLines(loadUpdateSummary(path)!), lines);
  writeFileSync(path, '{ }');
  assert.throws(() => loadUpdateSummary(path), /摘要與計畫不符/);
});
