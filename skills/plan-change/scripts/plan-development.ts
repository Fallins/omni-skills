import { reviewVersion } from './plan-po-review.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isPlanRelativeFile, loadManifest, planJsonPath } from './plan-files.ts';
import { isRuleImage, type Plan } from './plan-schema.ts';

export interface Milestone {
  id: string;
  name: string;
  outcome: string;
  done: string;
  stages: string[];
  works?: string[];
  subtasks?: string[];
  when?: string;
}
export interface DemoSession {
  id?: string;
  purpose?: 'pre-release' | 'interim';
  reason?: string;
  date?: string;
  preparation?: string[];
  agenda?: {title: string; scenarios: string[]}[];
  notes?: string;
  name: string;
  after: string;
  covers: string[];
  show: string;
  scenarios: string[];
  audience?: 'internal' | 'public';
  attendees?: string[];
}
export interface DevelopmentBasis {
  record: string;
  plan: string;
  evidence: string;
}
export interface Development {
  format: 1;
  status?: 'proposal';
  basis: DevelopmentBasis;
  purpose: string;
  scope?: string;
  schedule?: string;
  photos?: { caption: string; items: { src: string; title: string; alt: string }[] };
  milestones: Milestone[];
  demos: DemoSession[];
}
const hash = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
}
export function developmentPlanHash(plan: Plan): string {
  const { po, coverage, ruleUpdates: _, updateSummary: _summary, ...base } = plan;
  // Published summaries and baseline pointers are generated from the plan. The rules and conclusions remain inputs.
  const { updates: baselineFile, ...analysisCoverage } = coverage ?? {};
  const { development: __, ...inputs } = po ?? {};
  return hash(canonical({ ...base, coverage: analysisCoverage, po: inputs }));
}
export function developmentBasis(plan: Plan, dir: string, record: string): DevelopmentBasis {
  const prefix = plan.ticket.toLowerCase() + '-po-log';
  assert.ok(
    record === prefix + '.json' ||
      (record.startsWith(prefix + '.') && /^\.[a-zA-Z0-9_-]+\.json$/.test(record.slice(prefix.length))),
    '分析紀錄檔名與計劃書不符',
  );
  const log = JSON.parse(readFileSync(planJsonPath(dir, record, '分析紀錄'), 'utf8'));
  assert.equal(log.ticket, plan.ticket, '分析紀錄與計劃書不符');
  const coverage = plan.coverage;
  const files = new Set(
    [
      ...(coverage?.sources ?? []),
      ...(coverage?.linked ?? []),
      coverage?.rules ?? log.rules?.file,
      coverage?.index ?? log.index?.file,
      plan.imageManifest ?? 'images.json',
      plan.apiSnapshots ?? plan.ticket.toLowerCase() + '-api-snapshots.json',
    ].filter((f): f is string => typeof f === 'string'),
  );
  const artifacts = Array.from(files)
    .sort()
    .map((f) => {
      assert.ok(isPlanRelativeFile(f), '分析來源需在計劃書內');
      const file = join(dir, f);
      return [f, existsSync(file) ? hash(readFileSync(file)) : null];
    });
  const evidence = hash(
    canonical({
      artifacts,
      scope: log.scope,
      specs: log.specs,
      refs: log.refs,
      stops: log.refStops,
      rules: log.rules,
      index: log.index,
      sources: log.sources,
    }),
  );
  return { record, plan: developmentPlanHash(plan), evidence };
}
export function completeAnalysisProblems(plan: Plan): string[] {
  const issues: string[] = [];
  if (plan.coverage?.reviewHeadings !== undefined) issues.push('目前為分批審閱，完成全案後才能編製開發計畫');
  if (!plan.ledger?.length || !plan.coverage?.sources?.length) issues.push('開發計畫需要全案原文與規則帳');
  if (!plan.works?.length || !plan.po?.ports?.length || !plan.po.stages?.length || !plan.po.scenarios?.length)
    issues.push('開發計畫需要工作卡、負責端、驗收階段與情境');
  return issues;
}
export function developmentReceiptProblems(plan: Plan, dir: string): string[] {
  const dev = plan.po?.development;
  if (dev === undefined) return [];
  try {
    const current = developmentBasis(plan, dir, dev.basis.record);
    const log = JSON.parse(readFileSync(planJsonPath(dir, current.record, '分析紀錄'), 'utf8'));
    if (
      !log.developmentAnalysis ||
      canonical(current) !== canonical(dev.basis) ||
      canonical(current) !== canonical(log.developmentAnalysis)
    )
      return ['全案分析尚未通過或來源已更新，請重新核對開發計畫'];
    if (dev.photos) {
      const registered = new Map(loadManifest(dir, plan.imageManifest).map((e) => [e.file, e.sha256]));
      for (const { src } of dev.photos.items) {
        if (
          !isRuleImage(src) ||
          !registered.has(src) ||
          !existsSync(join(dir, src)) ||
          hash(readFileSync(join(dir, src))) !== registered.get(src)
        )
          return ['開發計畫附圖須與登記的圖檔一致'];
      }
    }
    return [];
  } catch (e) {
    return [(e as Error).message];
  }
}

export const planningMilestone: Milestone = {
  id: 'M0',
  name: 'PO 規劃與提案',
  outcome: '完成 PO 計劃書、提案與人力安排，由開發團隊估算工時。',
  done: '確認投入人力、工時估算與排程。',
  stages: [],
  subtasks: ['開發計劃'],
};
export const plannedTeams = (ports: readonly string[]) =>
  [
    ['web', 'Web 開發團隊'],
    ['app', 'APP 開發團隊'],
  ]
    .filter(([id]) => ports.includes(id))
    .map(([, label]) => label);
export function demoAudience(d: DemoSession, ports: readonly string[]) {
  const rd = [
    ['web', 'Web RD'],
    ['app', 'APP RD'],
  ]
    .filter(([id]) => ports.includes(id))
    .map(([, label]) => label);
  return {
    label: d.audience === 'internal' ? '內部' : d.audience === 'public' ? '公開' : '待確認',
    participants:
      d.attendees ?? (d.audience ? ['主管', 'PO', ...rd, ...(d.audience === 'public' ? ['QA', 'PM', 'BA'] : [])] : []),
  };
}
export function milestoneWorks(plan: Plan, m: Milestone): string[] {
  return m.works ?? [...new Set(m.stages.flatMap((id) => plan.po!.stages.find((s) => s.id === id)!.works))];
}
export function developmentProblems(plan: Plan, subtasks: string[]): string[] {
  const dev = plan.po?.development;
  if (dev === undefined) return [];
  try {
    assert.ok(dev && dev.format === 1, '開發計畫格式需為 1');
    assert.ok(dev.status === undefined || dev.status === 'proposal', '開發計畫狀態無效');
    const issues = completeAnalysisProblems(plan);
    assert.ok(!issues.length, issues.join('；'));
    assert.ok(dev.basis && dev.basis.plan === developmentPlanHash(plan), '計畫內容已變動，請重新核對里程碑與 Demo');
    const text = (s: unknown): void => {
      assert.ok(typeof s === 'string' && s.trim(), '開發計畫文字不可空白');
    };
    const ids = (list: unknown, choices: Set<string>, label: string): void => {
      assert.ok(Array.isArray(list) && new Set(list).size === list.length, label + ' 必須為不重複清單');
      for (const id of list) assert.ok(choices.has(id), label + ' 找不到 ' + id);
    };
    text(dev.purpose);
    for (const s of [dev.scope, dev.schedule]) if (s !== undefined) text(s);
    if (dev.photos) {
      text(dev.photos.caption);
      assert.ok(dev.photos.items?.length >= 1 && dev.photos.items.length <= 2, '封面最多兩張圖');
      for (const p of dev.photos.items) {
        assert.ok(isRuleImage(p.src), '圖片須登記在本計畫');
        text(p.title);
        text(p.alt);
      }
    }
    const allWorks = new Set(plan.works.map((w) => w.id)),
      stageMap = new Map(plan.po!.stages.map((s) => [s.id, s]));
    const allStages = new Set(stageMap.keys()),
      covered = new Set<string>(),
      milestones = new Map<string, Milestone>();
    assert.ok(Array.isArray(dev.milestones) && dev.milestones.length, 'M0 之後至少要有一個實作里程碑');
    for (const m of dev.milestones) {
      assert.ok(/^M[1-9]\d*[a-z]?$/.test(m.id) && !milestones.has(m.id), '里程碑編號須唯一，M0 由腳本產生');
      [m.name, m.outcome, m.done].forEach(text);
      if (m.when !== undefined) text(m.when);
      ids(m.stages, allStages, '驗收階段');
      if (m.works !== undefined) ids(m.works, allWorks, '工作卡');
      if (m.subtasks !== undefined) ids(m.subtasks, new Set(subtasks), '子任務');
      const works = milestoneWorks(plan, m);
      assert.ok(works.length || m.subtasks?.length, '里程碑需要對應工作卡或子任務');
      works.forEach((id) => covered.add(id));
      milestones.set(m.id, m);
    }
    for (const id of allWorks) assert.ok(covered.has(id), '工作卡尚未對到里程碑 ' + id);
    assert.ok(Array.isArray(dev.demos), 'Demo 場次須使用清單');
    const order = ['M0', ...milestones.keys()];
    const demoIds = new Set<string>();
    if (reviewVersion(plan)) {
      assert.equal(dev.demos.filter(d => d.purpose === 'pre-release').length, 1, '全案須有一場交付前對外成果 Demo');
    }
    for (const d of dev.demos) {
      if (reviewVersion(plan)) {
        assert.ok(d.id && /^[a-z][\w-]*$/i.test(d.id) && !demoIds.has(d.id), 'Demo 場次 ID 無效或重複');
        demoIds.add(d.id);
        if (d.purpose === 'pre-release')
          assert.ok(d.audience === 'public' && d.after === order.at(-1) && order.slice(1).every(id => d.covers.includes(id)),
            '交付前 Demo 須在最後一個里程碑後對外展示，涵蓋全部交付里程碑');
        else {
          assert.ok(d.purpose === 'interim' && d.reason && d.audience, '額外 Demo 需要場次類型及安排原因');
          text(d.reason);
        }
      }
      [d.name, d.show].forEach(text);
      assert.ok(d.audience === undefined || ['internal', 'public'].includes(d.audience), '未知的 Demo 類型');
      if (d.attendees !== undefined) {
        assert.ok(Array.isArray(d.attendees), 'Demo 參與角色須使用清單');
        d.attendees.forEach(text);
      }
      assert.ok(order.includes(d.after) && d.covers?.length, 'Demo 需要排程與涵蓋里程碑');
      ids(d.covers, new Set(order), '展示里程碑');
      const available = new Set<string>();
      for (const id of d.covers) {
        assert.ok(order.indexOf(id) <= order.indexOf(d.after), 'Demo 不能展示尚未到達的里程碑 ' + id);
        for (const s of milestones.get(id)?.stages ?? []) stageMap.get(s)!.scenarios.forEach((x) => available.add(x));
      }
      ids(d.scenarios, available, '里程碑驗收情境');
      for (const row of d.agenda ?? []) {
        text(row.title);
        ids(row.scenarios, new Set(d.scenarios), 'Demo 議程情境');
      }
      for (const note of d.preparation ?? []) text(note);
      if (d.notes) text(d.notes);
      if (d.date) text(d.date);
    }
    return [];
  } catch (e) {
    return [(e as Error).message];
  }
}
