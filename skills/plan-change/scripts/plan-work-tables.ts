import type { Plan, Work, PlanIssue, ResourceAbsence } from './plan-schema.ts';
import { COPY_CHANGE_LABEL, PORT_LABEL, partitionCopy, type PoCopy } from './plan-po.ts';
import { apiChip } from './plan-po-render.ts';
import { escapeUi as esc, workTable, copyReferenceTitle, foldGroup, link, READER_LABELS as R } from './plan-ui.ts';

const code = (s: string) => '<code>' + esc(s) + '</code>';
const small = (s: string) => '<small>' + s + '</small>';
export { workTable } from './plan-ui.ts';
export function workResourceTables(plan: Plan, work: Work, md = false, href = '', print = false, resourceWarnings?: PlanIssue[]): string {
  const review = work.resourceReview;
  if (!review || !plan.po) return '';
  const verification = (kind: string, subject: string) => {
    const issue = resourceWarnings?.find(i => i.code === kind && i.subject === work.id+':'+subject);
    if (issue) return small(esc(issue.message));
    return resourceWarnings ? '' : small(esc('未驗證 ' + subject + ' · 此輸出未附審核結果'));
  };
  const empty = (proof: ResourceAbsence) =>
    '<p class="work-absence">' +
    esc(proof.reason) +
    ' ' +
    link(proof.source, '核對依據', { title: proof.quote }) +
    '</p>';
  const copies = review.translations,
    apis = review.apis;
  const ports = work.ports ?? [];
  const items = Array.isArray(copies) ? copies.flatMap(id => plan.po!.copy.find(c => c.id === id) ?? []) : [];
  const { main, reused } = partitionCopy(items, ports, id => !!verification('copy-owner-unverified', id));
  const copyTable = (list: PoCopy[], kind: 'main' | 'reuse') => workTable(
    R.workCopy, ['用途與時機', '顯示文案', ...ports.map(p => PORT_LABEL[p] + ' 翻譯 key')],
    list.map(item => [
      link(href + '#po-' + item.id, esc(item.name)) +
        small(esc(item.when ?? '')) + verification('copy-owner-unverified', item.id),
      (item.before !== undefined && item.before !== item.after ? small('原文　' + esc(item.before)) : '') + esc(item.after),
      ...ports.map(port =>
        esc(COPY_CHANGE_LABEL[item.change[port]!] ?? '待確認') +
        (item.keys[port] ? small(code(item.keys[port]!)) : '') +
        (item.keyStatus === 'pending' || !item.keys[port] ? small('key 待交付') : '')),
    ]),
    { rowAttrs: () => ({'data-copy-kind':kind}) },
  );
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
  const primary = !main.length && reused.length ? '' : foldGroup(
    R.workCopy + '（' + main.length + ' 筆）',
    Array.isArray(copies) ? copyTable(main, 'main') : empty(copies),
    print, { class: 'work-resource work-copy-fold' },
  );
  const reference = reused.length ? foldGroup(
    copyReferenceTitle(reused.length, !main.length), copyTable(reused, 'reuse'),
    print, { class: 'work-resource work-copy-fold copy-reference' },
  ) : '';
  const apiTitle = R.workApi + '（' + apiRows.length + ' 筆）';
  const apiBody = Array.isArray(apis)
    ? workTable(R.workApi, ['本卡用途', 'Method 與路徑', '使用欄位或回應'], apiRows)
    : empty(apis);
  return (
    (md ? '' : '<div data-work-resources>') +
    primary + reference +
    foldGroup(apiTitle, apiBody, print, { class: 'work-resource work-api-fold' }) +
    (md ? '' : '</div>')
  );
}

export const workTableCss = `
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
