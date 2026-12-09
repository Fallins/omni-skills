import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { poFixtureDir, poPlan } from './fixtures/po-plan.ts';
import { developmentHtml, developmentMarkdown } from '../../skills/plan-change/scripts/plan-development-render.ts';
import {
  developmentBasis,
  developmentProblems,
  developmentReceiptProblems,
} from '../../skills/plan-change/scripts/plan-development.ts';
import { poSubtasks } from '../../skills/plan-change/scripts/plan-po-render.ts';

function sample(dir: string) {
  const plan = poPlan(),
    record = plan.ticket.toLowerCase() + '-po-log.json';
  plan.coverage = { sources: ['guide.md'], omissions: [] };
  plan.ledger = [{ rule: 'S1-0001', status: 'info', note: '原文說明' }];
  const path = join(dir, record);
  writeFileSync(path, JSON.stringify({ ticket: plan.ticket }));
  const basis = developmentBasis(plan, dir, record);
  plan.po!.development = {
    format: 1,
    basis,
    purpose: '交付可驗收的清單。',
    milestones: [
      { id: 'M1', name: '畫面交付', outcome: '呈現清單', done: '通過本機驗收', stages: ['G1'] },
      { id: 'M2', name: '資料交付', outcome: '連接資料', done: '通過聯測', stages: ['G2'] },
    ],
    demos: [
      { name: '內部預覽', after: 'M1', covers: ['M1'], show: '展示第一筆資料', scenarios: ['X1'], audience: 'internal' },
    ],
  };
  return {
    plan,
    path,
    basis,
    problems: () =>
      developmentProblems(
        plan,
        poSubtasks(plan).map(([name]) => name),
      ),
  };
}
test('全案分析紀錄須已通過；規則與原文變動須重新核對，大綱基準與查閱紀錄不影響分析', (t) => {
  const dir = poFixtureDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { plan, path, basis, problems } = sample(dir);
  assert.deepEqual(problems(), []);
  assert.ok(developmentReceiptProblems(plan, dir).length);
  writeFileSync(path, JSON.stringify({ ticket: plan.ticket, developmentAnalysis: basis, events: [{ action: 'check' }] }));
  plan.coverage!.updates = 'changes.json';
  plan.updateSummary = { schemaVersion: 1, updateId: 'new-update', planHash: 'a'.repeat(64),
    appliedAt: null, approvedAt: null, items: [] };
  assert.deepEqual(developmentReceiptProblems(plan, dir), []);
  plan.works[0].summary += '新摘要';
  assert.ok(problems().length);
  assert.ok(developmentReceiptProblems(plan, dir).length);
  plan.works[0].summary = poPlan().works[0].summary;
  writeFileSync(join(dir, 'guide.md'), readFileSync(join(dir, 'guide.md'), 'utf8') + '新規則');
  assert.ok(developmentReceiptProblems(plan, dir).length);
});
test('正式頁的里程碑覆蓋全部工作；Demo 只能引用已到達里程碑中的驗收情境', (t) => {
  const dir = poFixtureDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { plan, problems } = sample(dir),
    dev = plan.po!.development!;
  dev.demos[0].covers = ['M2'];
  assert.match(problems()[0], /尚未到達/);
  dev.demos[0].covers = ['M1'];
  dev.demos[0].scenarios = ['X4'];
  assert.match(problems()[0], /驗收情境/);
  dev.demos = [];
  dev.milestones.forEach((m) => (m.works = ['T1']));
  assert.match(problems()[0], /T2/);
  plan.coverage!.reviewHeadings = [];
  assert.match(problems()[0], /分批審閱/);
});
test('同一份輸入固定輸出 HTML 與 Markdown，零場 Demo 及多場 Demo 的版面一致', (t) => {
  const dir = poFixtureDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { plan } = sample(dir),
    dev = plan.po!.development!;
  const html = () => developmentHtml(plan, (s) => s),
    md = () => developmentMarkdown(plan).join('\n');
  dev.demos.push({ ...dev.demos[0], name: '公開展示', audience: 'public' });
  const h = html(),
    m = md();
  assert.equal(html(), h);
  assert.equal(md(), m);
  assert.match(h, /分工與子任務[\s\S]*交付里程碑[\s\S]*Demo 安排/);
  assert.match(h, /公開展示/);
  assert.match(m, /公開展示/);
  assert.ok(!h.includes('</div></div>,<div class="kick-demo">'));
  dev.demos = [];
  assert.match(html(), /本次 Demo 安排待確認/);
  assert.match(md(), /本次 Demo 安排待確認/);
});
test('選用既有登記附圖；檔案被替換時禁止輸出', (t) => {
  const dir = poFixtureDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { plan, path, basis } = sample(dir);
  writeFileSync(path, JSON.stringify({ ticket: plan.ticket, developmentAnalysis: basis }));
  plan.po!.development!.photos = { caption: '畫面示意', items: [{ src: 'img/checkin.png', title: '畫面', alt: '清單' }] };
  assert.deepEqual(developmentReceiptProblems(plan, dir), []);
  writeFileSync(join(dir, 'img/checkin.png'), 'different');
  assert.match(developmentReceiptProblems(plan, dir)[0], /圖檔一致/);
});
