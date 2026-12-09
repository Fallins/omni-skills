import { reportFold, reportHeading, reportReference } from './plan-report-ui.ts';
import { workCardPresentation } from './plan-po-review.ts';
import type { Plan, Work, PlanIssue, ResourceAbsence } from './plan-schema.ts';
import { allFields, partitionCopy, type PoCopy } from './plan-po.ts';
import { copyRows, workCopies } from './plan-copy-render.ts';
import { localInputBehaviors, workInputs } from './plan-work-resources.ts';
import { apiChip } from './plan-po-render.ts';
import { escapeUi as esc, workTable, copyReferenceTitle, foldGroup, link, workApiSummary, READER_LABELS as R } from './plan-ui.ts';

const code = (s: string) => '<code>' + esc(s) + '</code>';
const small = (s: string) => '<small>' + s + '</small>';
export { workTable } from './plan-ui.ts';
export function workLocalBehavior(plan: Plan, work: Work, href = '', md = false): {html:string; count:number} {
  if(!workCardPresentation(plan)) return {html:'',count:0};
  const {groups,count}=localInputBehaviors(plan,work);
  const html=groups.map(g=>{
    const title = [...g.models.values()].join('、');
    return '<section class="po-work-local-behavior">' + (md ? '<h4>'+esc(title)+'</h4>' : reportHeading(title,4)) +
    '<ul>'+[...g.rules].map(([id,value])=>'<li>'+esc(value)+' '+
      (md ? link(href+'#rule-'+id,'規格 '+esc(id)) : reportReference({kind:'spec',id},'compact'))+'</li>').join('')+
    '</ul><p class="sub">'+[...g.models].map(([id,name])=>link(href+'#po-'+id,'查資料模型：'+esc(name))).join('、')+'</p></section>';
  }).join('');
  return {html,count};
}
export function workResourceTables(plan: Plan, work: Work, md = false, href = '', print = false, resourceWarnings?: PlanIssue[]): string {
  const review = work.resourceReview;
  if (!review || !plan.po) return '';
  const modern = !md && workCardPresentation(plan);
  const verification = (kind: string, subject: string) => {
    const issue = resourceWarnings?.find(i => i.code === kind && i.subject === work.id+':'+subject);
    if (issue) return small(esc(issue.message));
    return resourceWarnings ? '' : small(esc('未驗證 ' + subject + ' · 此輸出未附審核結果'));
  };
  const byQuestion = new Map<string,{title:string; fields:string[]}>();
  const inputGaps = workInputs(plan,work).missing.flatMap(field => {
    const issue = resourceWarnings?.find(w => w.code === 'work-input-unverified' && w.subject === work.id+':'+field);
    const qid = review.fieldQuestions?.[field];
    const q = plan.questions.find(item => item.id === qid);
    const dot=field.indexOf('.');
    const entity=plan.po?.entities.find(e=>e.id===field.slice(0,dot));
    const name=(entity && allFields(entity).find(f=>f.code===field.slice(dot+1))?.name) || field;
    const label=modern ? '<span title="'+esc(issue?.message ?? field)+'">'+esc(name)+'</span>' : code(field);
    if (!q) return ['<li>資料來源待確認：'+label+'</li>'];
    const item=byQuestion.get(q.id) ?? {title:q.title || q.id,fields:[]};
    item.fields.push(label);
    byQuestion.set(q.id,item);
    return [];
  });
  const questionGaps=[...byQuestion].map(([id,{title,fields}])=>
    '<li>'+link((md?href:'')+'#'+id,esc(id===title?id:id+' '+title))+
    '<br>受影響欄位：'+fields.join('、')+'</li>'
  );
  const shownInBehavior = workCardPresentation(plan) ? localInputBehaviors(plan,work).covered : new Set<string>();
  const localInputs = Object.entries(review.localInputs ?? {}).filter(([field])=>!shownInBehavior.has(field)).map(([field,rule]) =>
    '<li>前端取得 · '+code(field)+' · '+(modern ? reportReference({kind:'spec',id:rule},'compact') : link((md ? href : '')+'#rule-'+rule,esc(rule)))+'</li>');
  const empty = (proof: ResourceAbsence) =>
    '<p class="work-absence">' +
    esc(proof.reason) +
    ' ' +
    link(proof.source, '核對依據', { title: proof.quote }) +
    '</p>';
  const copies = review.translations,
    apis = review.apis;
  const ports = work.ports ?? [];
  const items = workCopies(plan, work);
  const { main, reused } = partitionCopy(items, ports, id => !!verification('copy-owner-unverified', id));
  const copyTable = (list: PoCopy[], kind: 'main' | 'reuse') =>
    copyRows(plan, list, kind, { work, href, warning: id => verification('copy-owner-unverified', id) });
  const apiRows = Array.isArray(apis)
    ? apis.flatMap((ref) => {
        const a = plan.apis.find((a) => a.id === ref.id);
        if (!a) return [];
        return [
          [
            esc(ref.use) + small(md ? link(href + '#api-' + a.id.slice(1), esc(a.name)) : apiChip(a, a.id)),
            code((a.method ?? '') + ' ' + a.path),
            ref.fields.map(field => code(field) + verification('api-field-unverified',ref.id+':'+field)).join('<br>'),
          ],
        ];
      })
    : [];
  const fold = (kind:'resource-copy'|'resource-reuse'|'resource-api', title:string, meta:string, body:string, open:boolean, legacyClass:string) =>
    modern ? reportFold(title,body,{kind,meta,open}) : foldGroup(title+meta,body,open,{class:legacyClass});
  const primary = !main.length && reused.length ? '' : fold('resource-copy', R.workCopy,'（'+main.length+' 筆）',
    Array.isArray(copies) ? copyTable(main,'main') : empty(copies), print || md,'work-resource work-copy-fold');
  const reference = reused.length ? modern ?
    reportFold(!main.length ? R.workCopy + ' · ' + R.copyAllReuse : R.copyReuse,copyTable(reused,'reuse'),
      {kind:'resource-reuse',meta:'（'+reused.length+' 筆）',open:print||md}) :
    foldGroup(copyReferenceTitle(reused.length,!main.length),copyTable(reused,'reuse'),print||md,{class:'work-resource work-copy-fold copy-reference'}) : '';
  const apiBody = Array.isArray(apis)
    ? workTable(R.workApi, ['本卡用途', 'Method 與路徑', '使用欄位或回應'], apiRows)
    : 'pending' in apis ? '<p class="work-pending">API 待交　' + esc(apis.reason) + ' · ' + link((md ? href : '') + '#' + apis.question, esc(apis.question)) + '</p>' : empty(apis);
  const apiMeta = workApiSummary(Array.isArray(apis) ? apiRows.length : 'pending' in apis ? 'pending' : 'absent');
  const gaps=[...questionGaps,...inputGaps,...localInputs];
  return (
    (gaps.length ? '<ul>'+gaps.join('')+'</ul>' : '') +
    (md ? '' : '<div data-work-resources>') +
    primary + reference +
    fold('resource-api',R.workApi,apiMeta,apiBody,print,'work-resource work-api-fold') +
    (md ? '' : '</div>')
  );
}

export const workTableCss = `
.copy-id{font-size:var(--small);font-weight:var(--normal);overflow-wrap:anywhere}
.rule-annotation{display:grid;grid-template-columns:6em minmax(0,1fr);align-items:baseline;
  column-gap:var(--s2);margin:var(--s3) 0;overflow-wrap:anywhere}
.rule-annotation>b{font-size:var(--small);color:var(--muted)}
.annotation-body{min-width:0}
.annotation-copy,.annotation-body>button{margin-top:var(--s1)}
.annotation-link{overflow-wrap:anywhere;font-size:var(--small);color:var(--muted)}
@media(max-width:480px){
  .rule-annotation{grid-template-columns:minmax(0,1fr);row-gap:var(--s1)}
}
tr[data-copy-kind]:target{outline:2px solid var(--act);outline-offset:-2px}
.work-resource,.work-changes-table{margin-block:var(--s4)}
:is(.work-copy-fold,.work-api-fold){padding:0 var(--s4);background:var(--paper)}
:is(.work-copy-fold,.work-api-fold)>summary{padding:var(--s3) 0;color:var(--ink)}
:is(.work-copy-fold,.work-api-fold)[open]>summary{margin:0}
:is(.work-copy-fold,.work-api-fold)>.ui-fold-body{padding:var(--s2) 0;margin:0;border:0;background:transparent}
:is(.work-copy-fold,.work-api-fold) .ui-end{border:0;text-align:right}
details.copy-reference>summary{font-size:var(--small);font-weight:var(--normal);color:var(--muted)}
.work-copy-fold:has(+.copy-reference){margin-bottom:0;border-bottom-left-radius:0;border-bottom-right-radius:0}
.work-copy-fold+.copy-reference{margin-top:0;border-top:0;border-top-left-radius:0;border-top-right-radius:0}
.work-copy-fold+.copy-reference>summary{padding:var(--s2) 0}
.work-table,.work-changes-table{border-collapse:collapse;width:100%;table-layout:fixed}
.work-table th,.work-table td,.work-changes-table th,.work-changes-table td{padding:var(--s2) var(--s3);text-align:left;vertical-align:top;overflow-wrap:anywhere}
.work-table thead th,.work-changes-table thead th{color:var(--muted);font-size:var(--small);font-weight:var(--medium);background:var(--soft);border-block-end:1px solid var(--line)}
.work-table td,.work-changes-table tbody{border-block-end:1px solid var(--line)}
.work-table small{display:block;color:var(--muted);font-size:var(--small);margin-block-start:var(--s1)}
.work-table code{font-size:var(--small);white-space:normal;overflow-wrap:anywhere}
.work-absence{padding-block:var(--s2);border-block-end:1px solid var(--line)}
.work-changes-table tbody.card-rule-line{display:table-row-group}
.work-changes-table tbody th{background:transparent;font-weight:var(--normal)}
.work-changes-table th:first-child{width:22%}
.work-changes-table th .chip{display:block;width:fit-content;margin-top:var(--s1)}
.work-changes-table .tools-cell{padding-block-start:0}
.work-changes-table .ui-row-tools{margin:0}
@media(max-width:800px){
 .work-table,.work-table tbody,.work-table tr,.work-table td,.work-changes-table,.work-changes-table tbody,.work-changes-table tr,.work-changes-table td,.work-changes-table th[scope="row"]{display:block;width:auto}
 .work-table thead,.work-changes-table thead{display:none}
 .work-changes-table tbody.card-rule-line{display:block}
 .work-table tr{border-block-end:1px solid var(--line);padding-block:var(--s2)}
 .work-table td,.work-changes-table td{border:0;padding-block:var(--s1)}
 .work-table td[data-label]::before,.work-changes-table td[data-label]::before{display:block;content:attr(data-label);color:var(--muted);font-size:var(--small)}
 .work-changes-table th .chip{display:inline-block;margin-inline-start:var(--s2)}
}`;
