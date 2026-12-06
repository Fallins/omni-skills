import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { planJsonPath } from './plan-files.ts';

const labels = { review_feedback: '審閱回饋', spec_revision: '規格改版', design_revision: '設計改版' } as const;
export interface UpdateSummary {
  schemaVersion: 1;
  updateId: string;
  planHash: string;
  approvedAt: string | null;
  appliedAt: string | null;
  items: {
    kind: keyof typeof labels;
    target: string;
    reason: string;
    works: string[];
    observedAt: string | null;
    sourceAt: string | null;
  }[];
}
export function loadUpdateSummary(planPath: string): UpdateSummary | undefined {
  const dir = dirname(planPath),
    file = basename(planPath).replace(/\.json$/, '.update.json');
  const path = join(dir, file);
  if (!existsSync(path)) return;
  const data: UpdateSummary = JSON.parse(readFileSync(planJsonPath(dir, file, '本次更新'), 'utf8'));
  const time = (value: unknown) =>
    value === null ||
    (typeof value === 'string' && Number.isFinite(Date.parse(value)) && /(?:Z|[+-]\d\d:\d\d)$/.test(value));
  if (
    data.schemaVersion !== 1 ||
    data.planHash !== createHash('sha256').update(readFileSync(planPath)).digest('hex') ||
    !/^[A-Za-z0-9_-]{1,80}$/.test(data.updateId) ||
    !time(data.approvedAt) ||
    !time(data.appliedAt) ||
    !Array.isArray(data.items) ||
    !data.items.every(
      (i) =>
        Object.hasOwn(labels, i.kind) &&
        typeof i.target === 'string' &&
        typeof i.reason === 'string' &&
        Array.isArray(i.works) &&
        i.works.every((w) => typeof w === 'string') &&
        time(i.sourceAt) &&
        time(i.observedAt),
    )
  )
    throw new Error('本次更新摘要與計畫不符');
  return data;
}
export function updateLines(s: UpdateSummary): string[] {
  const format = (v: string) =>
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(
      new Date(v),
    );
  const times = [s.approvedAt && '確認 ' + format(s.approvedAt), s.appliedAt && '套用 ' + format(s.appliedAt)].filter(
    Boolean,
  );
  return [
    s.updateId + ' · ' + (times.length ? times.join(' · ') + '（台灣時間）' : '待確認'),
    ...s.items.map((i) =>
      [
        labels[i.kind],
        i.target,
        i.reason.replace(/\s+/g, ' ').trim(),
        i.works.join('、'),
        i.sourceAt && (i.kind === 'review_feedback' ? '提出回饋 ' : '來源改版 ') + format(i.sourceAt) + '（台灣時間）',
        i.observedAt && '查核 ' + format(i.observedAt) + '（台灣時間）',
      ]
        .filter(Boolean)
        .join(' · '),
    ),
  ];
}
