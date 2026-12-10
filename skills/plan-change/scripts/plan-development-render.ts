import { reportHeading, reportStatus, reportTable } from './plan-report-ui.ts';
import type { ImageEntry } from './plan-images.ts';
import { internalReviewScenarios, reviewVersion } from './plan-po-review.ts';
import { scenarioMarkdown } from './plan-po-review-render.ts';
import { readFileSync } from 'node:fs';
import type { Plan } from './plan-schema.ts';
import { escapeUi as esc } from './plan-ui.ts';
import { batchFlow } from './plan-development-flow.ts';
import { demoAudience, developmentProblems, milestoneWorks, plannedTeams, planningMilestone } from './plan-development.ts';
import { modelSummary, poSubtasks } from './plan-po-render.ts';
export const DEVELOPMENT_CSS = readFileSync(new URL('./plan-development.css', import.meta.url), 'utf8');
const anchor = (id: string, label: string) => '<a href="#' + esc(id) + '">' + esc(label) + '</a>';
function checked(plan: Plan) {
  const names = poSubtasks(plan).map(([name]) => name);
  const problems = developmentProblems(plan, names);
  if (problems.length) throw new Error(problems.join('；'));
  return { b: plan.po!.development!, all: [planningMilestone, ...plan.po!.development!.milestones], jira: names };
}
export function developmentHtml(plan: Plan, image: (src: string) => string,
  embedded?: { model: string; acceptance: string }, print = false) {
  const { b, all, jira } = checked(plan);
  const ms = new Map(all.map((m) => [m.id, m])),
    works = new Map(plan.works.map((w) => [w.id, w]));
  const scenarios = new Map(plan.po!.scenarios.map((x) => [x.id, x]));
  const support = jira.filter((name) => !works.has(name.split(/\s/, 1)[0]));

  const ports = plannedTeams(plan.po!.ports);

  const role = (title: string, txt: string) => '<div><h4>' + esc(title) + '</h4><p>' + esc(txt) + '</p></div>';
  const heading = (title: string, end = '', help = '') =>
    '<div class="brief-heading"><div class="brief-heading-label"><h3>' + title + '</h3>' + help + '</div>' + end + '</div>';
  const photos = b.photos?.items.length
    ? '<figure class="gallery cover-compare" aria-label="畫面對照">' +
      b.photos.items
        .map((x, i) => {
          return (
            (i ? '<span class="compare-arrow" aria-hidden="true">→</span>' : '') +
            '<button type="button" class="shot" data-i="' +
            i +
            '" data-ui="thumbnail"><span class="dev">' +
            esc(x.title) +
            '</span><img src="' +
            esc(image(x.src)) +
            '" alt="' +
            esc(x.alt) +
            '"></button>'
          );
        })
        .join('') +
      '<figcaption>' +
      esc(b.photos.caption) +
      '</figcaption></figure>'
    : '';

  const roadmap = all
    .map((m) => {
      const presented = b.demos.map((d, i) => (d.covers.includes(m.id) ? 'Demo ' + (i + 1) : null)).filter(Boolean);

      const ids = milestoneWorks(plan, m);
      const taskLinks = ids.map((id) => anchor(id, id + ' ' + works.get(id)!.name));
      const subtasks = (m.subtasks ?? []).map((t) => anchor('po-jira', t)).join('、');
      const workList =
        ids.length > 2
          ? '<details class="work-lookup"><summary>對應工作卡（' +
            ids.length +
            ' 張）</summary><ul>' +
            taskLinks.map((a) => '<li>' + a + '</li>').join('') +
            '</ul></details>'
          : taskLinks.join('、');
      const tasks =
        (subtasks ? '<small class="mile-scope">子任務　' + subtasks + '</small>' : '') +
        (ids.length > 2 ? workList : workList ? '<small class="mile-scope">工作卡　' + workList + '</small>' : '');
      return `<li id="brief-ms-${esc(m.id)}" class="mile-row"><div class="mile-id">${esc(m.id)}</div><div class="mile-name"><h4>${esc(m.name)}</h4><p>${esc(m.outcome)}</p>${tasks}</div><div class="mile-done"><span>完成條件</span><p>${esc(m.done)}</p>${m.when ? '<small>' + esc(m.when) + '</small>' : ''}</div><div class="mile-demo">${presented.map((x) => '<span>' + x + '</span>').join('')}</div></li>`;
    })
    .join('');
  const groups = [
    ...all.map((m) => ({ id: m.id, kind: 'milestone' as const, short: m.id, label: m.id + ' ' + m.name, works: milestoneWorks(plan, m), note: m.outcome + ' 完成條件：' + m.done })),
    ...b.demos.map((d, i) => ({ id: 'demo-' + (d.id ?? i + 1), kind: 'demo' as const, short: 'Demo ' + (i + 1), label: /^Demo\s*\d/.test(d.name) ? d.name : 'Demo ' + (i + 1) + ' ' + d.name,
      works: [...new Set(d.covers.flatMap((id) => { const m = ms.get(id); return m ? milestoneWorks(plan, m) : []; }))], note: d.show })),
  ];
  const flow = batchFlow(plan.works, print, groups);
  const demoRows = b.demos
    .map((d, i) => {
      const audience = demoAudience(d, plan.po!.ports);
      return `<div class="kick-demo"><div class="demo-id">Demo ${i + 1}</div><div><h4>${esc(d.name)}</h4><div class="demo-audience"><span>場次類型　<b>${esc(audience.label)}</b></span><span>預計參與　${audience.participants.map(esc).join('、') || '待確認'}</span></div><div class="demo-when">安排在 ${esc(d.after)}「${esc(ms.get(d.after)!.name)}」之後</div><div class="demo-covers">展示里程碑　${d.covers.map((id) => anchor('brief-ms-' + id, id + ' ' + ms.get(id)!.name)).join('、')}</div><p>${esc(d.show)}</p>${d.scenarios.length ? '<details class="work-lookup"><summary>驗收情境（' + d.scenarios.length + ' 項）</summary><ul>' + d.scenarios.map((x) => '<li>' + anchor('po-' + x, scenarios.get(x)!.name) + '</li>').join('') + '</ul></details>' : ''}</div></div>`;
    })
    .join('');
  return `<div class="brief"><header class="brief-cover ${photos ? '' : 'copy-only'}"><div class="cover-copy"><div class="brief-meta"><span>開發計畫${b.status === 'proposal' ? '（提案）' : ''}</span><span>${esc(plan.revision?.label ?? plan.status)}</span></div><h2>${esc(plan.title)}</h2>${b.status === 'proposal' ? '<p class="brief-proposal" role="note"><strong>提案待確認</strong> · 人員、日期與工時以已確認資料為準。</p>' : ''}<p class="brief-purpose">${esc(b.purpose)}</p><div class="cover-facts"><span>${flow.count} 個開工批次</span><span>${works.size} 張工作卡</span><span>${b.demos.length} 場 Demo</span></div>${b.scope ? '<p class="cover-scope">' + esc(b.scope) + '</p>' : ''}</div>${photos}</header>
 <section class="brief-band">${heading('分工與子任務', anchor('po-jira', '子任務清單 →'), flow.help)}<div class="brief-split"><div class="role-list">${role('PO', '確認範圍、彙整估工與排程，主持 kickoff 與 Demo，追蹤各階段交付。')}${ports.map((name) => role(name, '確認本端的承接與估工，逐卡開發、自驗、串接，在 Demo 展示成果並完成回歸。')).join('')}</div><div class="ticket-composition"><h4>擬開 ${jira.length} 張 Jira 子任務</h4><meter class="jira-meter" min="0" max="${jira.length}" value="${works.size}" aria-label="實作卡占擬開子任務比重"></meter><p>${works.size} 張實作卡，另有 ${reviewVersion(plan) ? anchor('po-jira-support', support.length + ' 張配套子任務') : support.length + ' 張配套子任務'}。</p><p class="support-list">${support.map(esc).join('、')}</p></div></div>${flow.html}</section>
 <section class="brief-band"><div class="brief-heading"><h3>交付里程碑</h3><span>${esc(b.schedule ?? '排程待估')}</span></div><ol class="mile-list">${roadmap}</ol></section>
 ${embedded ? '<section class="brief-band" id="brief-review-sections">' + heading('內部驗收與資料模型') +
   (embedded.acceptance ? briefFold('brief-acceptance', '內部驗收重點（' + internalReviewScenarios(plan).length + ' 筆）', 'review-acceptance', embedded.acceptance, print) : '') +
   (embedded.model ? '<div id="brief-model"><h4>資料模型與介面</h4>' + embedded.model + '</div>' : '') + '</section>' : ''}
 <section class="brief-band">${heading('Demo 安排')}${reviewVersion(plan) ? demoSessionsHtml(plan, false) : demoRows || '<p>本次 Demo 安排待確認。</p>'}</section>
 </div>`;
}

function modelSummaryLine(plan: Plan, planHref = '') {
  const m = modelSummary(plan);
  return m.screens + ' 個畫面要取資料，共 ' + m.data + ' 份資料、' + m.types + ' 個型別' + (m.pending ? '；' + m.pending + ' 個欄位的來源待確認' : '') +
    '。[開啟資料模型與介面](' + planHref + '#po-model)';
}

export function developmentMarkdown(plan: Plan, manifest?: readonly ImageEntry[], planHref?: string): string[] {
  const { b, all, jira } = checked(plan);
  const out = [
    b.status === 'proposal' ? '## 開發計畫（提案）' : '## 開發計畫',
    '',
    b.purpose,
    '',
    ...(b.scope ? [b.scope, ''] : []),
    '### 分工與子任務',
    '',
    'PO、' + plannedTeams(plan.po!.ports).join('、'),
    '',
    ...jira.map((n) => '- ' + n),
    '',
    '### 交付里程碑',
    '',
    b.schedule ?? '排程待估',
    '',
  ];
  for (const m of all) {
    const refs = [...milestoneWorks(plan, m), ...(m.subtasks ?? [])];
    out.push(
      '#### ' + m.id + ' ' + m.name,
      '',
      m.outcome,
      '',
      '完成條件　' + m.done,
      '',
      '對應工作　' + refs.join('、'),
      '',
    );
    if (m.when) out.push(m.when, '');
  }
  if (reviewVersion(plan)) {
    out.push('<a id="review-acceptance"></a>', '', '### 內部驗收重點', '', ...scenarioMarkdown(plan, 'internal', 'brief-case-'),
      '### 資料模型與介面', '', modelSummaryLine(plan, planHref), '', ...demoSessionsMarkdown(plan));
    return out;
  }
  out.push('### Demo 安排', '');
  if (!b.demos.length) out.push('本次 Demo 安排待確認。', '');
  b.demos.forEach((d, i) => {
    const a = demoAudience(d, plan.po!.ports);
    out.push(
      '#### Demo ' + (i + 1) + ' ' + d.name,
      '',
      a.label + ' · ' + (a.participants.join('、') || '待確認'),
      '',
      '安排在 ' + d.after + ' 之後，展示 ' + d.covers.join('、') + '。',
      '',
      d.show,
      '',
    );
    if (d.scenarios.length) out.push('驗收情境　' + d.scenarios.join('、'), '');
  });
  return out;
}

function briefFold(id: string, label: string, target: string, body: string, print: boolean) {
  return '<details id="' + id + '"' + (print ? ' open' : '') + '><summary>' + label + '</summary>' +
    '<p>' + anchor(target, '開啟獨立頁') + '</p>' + body + '</details>';
}

export function demoSessionsHtml(plan: Plan, detailed: boolean) {
  const po = plan.po!;
  const dev = po.development!;
  const all = [planningMilestone, ...dev.milestones];
  const order = all.map(m => m.id);
  const scenarios = new Map(po.scenarios.map(x => [x.id, x]));
  return dev.demos.toSorted((a,b) => order.indexOf(a.after) - order.indexOf(b.after)).map(d => {
    const ref = (x: string) => anchor('po-' + x, x + ' ' + (scenarios.get(x)?.name ?? ''));
    const id = 'demo-' + (d.id ?? '');
    const milestone = anchor('brief-ms-' + d.after, d.after + ' ' + (all.find(x => x.id === d.after)?.name ?? ''));
    const audience = demoAudience(d,po.ports);
    const type = d.purpose === 'pre-release' ? '交付前對外成果' : audience.label;
    const meta = '<div class="po-demo-time"><span>' + milestone + ' 後</span><span aria-hidden="true">→</span>' +
      reportStatus(type,'info','regular') + '<span aria-hidden="true">→</span><span>' + esc(d.date ?? '日期待定') + '</span></div>' +
      '<dl class="po-demo-meta"><dt>預計參與</dt><dd>' + esc(audience.participants.join('、') || '待確認') + '</dd>' +
      '<dt>主持／展示</dt><dd>PO 主持 · 展示 ' + po.ports.map(port=>port === 'web' ? 'Web' : 'App').join('、') + '</dd>' +
      '<dt>涵蓋里程碑</dt><dd>' + d.covers.map(mid=>anchor('brief-ms-'+mid,mid+' '+(all.find(x=>x.id===mid)?.name ?? ''))).join('、')+'</dd></dl>';
    const rows = d.agenda?.length ? d.agenda : d.scenarios.length ? [{title:'展示情境',scenarios:d.scenarios}] : [];
    const agenda = rows.length ? reportHeading('議程',5,'column') + reportTable(
      [{label:'展示段落',width:23},{label:'對照情境',width:29},{label:'要看到的結果',width:48}],
      rows.map(row=>[esc(row.title),row.scenarios.map(ref).join('<br>'),row.scenarios.map(id=>{
        const expectation = scenarios.get(id)?.expect?.trim();
        return expectation ? '<div class="po-demo-result"><small>'+esc(id)+'</small> '+esc(expectation)+'</div>' : '';
      }).join('') || '—']),'wide') : '';
    return '<article class="po-review-card po-demo-session" id="' + esc(detailed ? id : 'brief-' + id) + '">' +
      reportHeading(d.name,4) + meta + '<p>' + esc(d.show) + '</p>' + (d.reason ? '<p>' + esc(d.reason) + '</p>' : '') +
      (detailed ? agenda + (d.preparation?.length ? reportHeading('會前準備',5,'column') + '<ul>' + d.preparation.map(item=>'<li>'+esc(item)+'</li>').join('')+'</ul>' : '') +
        reportHeading('會後紀錄',5,'column') + '<p class="po-review-text">' + esc(d.notes ?? '會後由 PO 提供資訊補上') + '</p>' +
        '<p>' + anchor('brief-' + id,'回開發計畫') + '</p>' :
        '<p>' + anchor(id,'開啟議程與準備事項') + '</p>') + '</article>';
  }).join('');
}

export function demoSessionsMarkdown(plan: Plan): string[] {
  const po = plan.po!;
  const dev = po.development!;
  const order = ['M0', ...dev.milestones.map(m => m.id)];
  const scenarios = new Map(po.scenarios.map(x=>[x.id,x.expect]));
  return ['<a id="po-demo"></a>', '', '### Demo 安排', '', ...dev.demos.toSorted((a,b) => order.indexOf(a.after) - order.indexOf(b.after)).flatMap(d => [
    '<a id="demo-' + (d.id ?? '') + '"></a>', '', '#### ' + d.name, '',
    '- 時點：' + d.after + ' 後 · ' + (d.date ?? '日期待定'),
    '- 主持 PO · 展示 ' + po.ports.map(port => port === 'web' ? 'Web' : 'App').join('、'),
    '- 預計參與：' + demoAudience(d, po.ports).participants.join('、'),
    '- 涵蓋：' + d.covers.join('、'), d.show,
    ...(d.reason ? [d.reason] : []),
    ...(d.agenda?.length ? d.agenda : d.scenarios.length ? [{title:'展示情境',scenarios:d.scenarios}] : []).flatMap(row => [
      '- ' + row.title + ' · ' + row.scenarios.map(x => '[' + x + '](#po-' + x + ')').join('、'),
      ...row.scenarios.flatMap(id=>{const expect=scenarios.get(id)?.trim();return expect ? ['  - '+id+' 預期：'+expect.replace(/\n/g,' ')] : [];}),
    ]),
    ...(d.preparation ?? []).map(item => '- 會前準備：' + item),
    '- 會後紀錄：' + (d.notes ?? '會後由 PO 提供資訊補上'), '',
  ])];
}
