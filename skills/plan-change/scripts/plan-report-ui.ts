import { escapeUi as esc, link, foldGroup } from './plan-ui.ts';

/** Page templates choose semantic variants; typography, tone and markup live here. */
export function reportHeading(label: string, level: 2 | 3 | 4 | 5, variant: 'section' | 'step' | 'column' | 'model-title' | 'copy-title' = 'section', continued = false): string {
  return '<h' + level + ' class="po-report-heading" data-report-heading="' + variant + '"' +
    (continued ? ' data-report-continued' : '') + '>' + esc(label) + '</h' + level + '>';
}

/** Shared disclosure for work-card report sections and their explicitly supported children. */
export function reportFold(title: string, body: string, opts: {
  kind: 'section' | 'design-nodes' | 'flow-steps' | 'rule-bucket' | 'rule-scope' | 'rule-group' | 'test-cases' | 'resource-copy' | 'resource-reuse' | 'resource-api';
  meta: string; open?: boolean; number?: string; id?: string; source?: {id:string;parent:string}; block?: 'changes'|'keep';
}): string {
  if (!body) return '';
  return foldGroup(title,body,opts.open ?? false,{
    class:'po-report-fold'+(opts.kind==='rule-group'?' card-source-group':opts.kind==='resource-copy'?' work-resource work-copy-fold':opts.kind==='resource-reuse'?' work-resource work-copy-fold copy-reference':opts.kind==='resource-api'?' work-resource work-api-fold':''),
    'data-report-fold':opts.kind, ...(opts.id ? {id:opts.id} : {}),
    ...(opts.source ? {'data-source-group':opts.source.id,'data-source-parent':opts.source.parent} : {}),
    ...(opts.block ? {'data-block':opts.block} : {}),
  },{compact:true,meta:opts.meta,kicker:opts.number});
}

export type ReportTone = 'info' | 'pending' | 'neutral' | 'mock' | 'real';
export function reportStatus(label: string, tone: ReportTone, density: 'compact' | 'regular' | 'schedule' = 'compact'): string {
  return '<span class="po-report-status" data-report-tone="' + tone + '" data-report-density="' + density + '">' + esc(label) + '</span>';
}

export interface ReportReference {
  id: string;
  kind: 'spec' | 'work' | 'question' | 'plan';
  title?: string;
  target?: string;
}
const referencePrefix = { spec:'規格', work:'工作卡', question:'待確認', plan:'' };
export function reportReference(ref: ReportReference, mode: 'compact' | 'id' | 'title' = 'id'): string {
  const target = ref.target ?? (ref.kind === 'spec' ? 'rule-' + ref.id : ref.kind === 'plan' ? 'po-' + ref.id : ref.id);
  const label = mode === 'compact' ? [referencePrefix[ref.kind],ref.id].filter(Boolean).join(' ') :
    mode === 'title' && ref.title ? ref.id + ' ' + ref.title : ref.id;
  return link('#' + target, esc(label), mode === 'compact' ? { class:'po-report-ref', ...(ref.title ? { title:ref.title } : {}) } : {});
}
export function reportReferences(refs: ReportReference[]): string {
  const links = new Map<string,string>();
  for (const ref of refs) {
    const key = JSON.stringify([ref.kind, ref.id, ref.target]);
    if (!links.has(key)) links.set(key, reportReference(ref, 'compact'));
  }
  return links.size ? '<div class="po-report-refs">' + [...links.values()].join('') + '</div>' : '';
}

export function reportNotice(title: string, escapedBody: string): string {
  return '<aside class="po-report-notice"><b>' + esc(title) + '</b>' + escapedBody + '</aside>';
}

export type ReportTableColumn = string | { label: string; width?: number };
export type ReportTableRow = string[] | { id?: string; cells: string[] };
type TableVariant = 'base' | 'compact' | 'wide';
/** Labels/ids are text. Cells are trusted fragments assembled with escaping helpers by the caller. */
export function reportTable(cols: readonly ReportTableColumn[], rows: readonly ReportTableRow[], variant: TableVariant = 'base'): string {
  const widths = cols.some(c=>typeof c !== 'string' && c.width !== undefined);
  const wrappers = variant === 'base' ? 'class="scroll"' :
    'class="scroll po-report-scroll" data-report-table="' + variant + '" tabindex="0" role="region" aria-label="可橫向捲動的報告表格"';
  return '<div ' + wrappers + '><table>' + (widths ? '<colgroup>' + cols.map(c=>{
    const width = typeof c === 'string' ? undefined : c.width;
    return typeof width === 'number' && Number.isFinite(width) && width > 0 && width <= 100 ? '<col style="width:' + width + '%">' : '<col>';
  }).join('') + '</colgroup>' : '') + '<thead><tr>' +
    cols.map(c => '<th scope="col">' + esc(typeof c === 'string' ? c : c.label) + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(row=>{
      const {id,cells} = Array.isArray(row) ? {id:undefined,cells:row} : row;
      return '<tr' + (id ? ' id="' + esc(id) + '"' : '') + '>' + cells.map(cell=>'<td>' + cell + '</td>').join('') + '</tr>';
    }).join('') + '</tbody></table></div>';
}

export const REPORT_UI_CSS = `


.po-flow-map{margin:var(--s3) 0;padding:var(--s3);border:1px solid var(--po-visual-line);border-radius:var(--s2);background:var(--po-visual-panel);min-width:0}
.po-flow-map figcaption{font-weight:700;color:var(--po-visual-section);margin-bottom:var(--s1)}
.po-flow-junction{width:fit-content;margin:var(--s2) auto;padding:var(--s1) var(--s2);border-radius:var(--s1);background:var(--po-visual-head);font-weight:700}
.po-flow-branches{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--s2)}
.po-flow-branch{min-width:0;background:var(--paper);border:1px solid var(--po-visual-line);border-top:var(--stripe) solid var(--po-visual-arrow);border-radius:var(--s2);padding:var(--s2) var(--s3)}
.po-flow-branch:nth-child(even){border-top-color:var(--po-visual-warn-stripe)}
.po-flow-branch h4{margin:0;font-weight:700}.po-flow-branch h4 small{font:700 var(--small)/1.45 ui-monospace,monospace}
.po-flow-branch p,.po-flow-branch ol{margin:var(--s1) 0}.po-flow-branch ol{padding-inline-start:var(--s4)}
.po-flow-branch li+li{margin-top:var(--s1)}
.po-flow-supplement,.po-demo-result+.po-demo-result{margin-top:var(--s2)}
.po-demo-result small{color:var(--po-visual-muted)}
@media(max-width:720px){.po-flow-branches{grid-template-columns:minmax(0,1fr)}}
.po-endpoint+.po-endpoint{margin-top:var(--s2)}
.po-endpoint code{white-space:normal;overflow-wrap:anywhere}
.po-seq-branch{margin-block:var(--s3);padding:var(--s3);border:1px solid var(--po-visual-line);border-radius:var(--s2);background:var(--po-visual-panel)}
.po .po-seq-branch .scroll{background:var(--paper)}
.scroll:has(>svg.po-seq){width:100%;max-width:100%;min-width:0;overflow-x:auto}
.scroll:has(>svg.po-seq)>svg.po-seq{display:block;margin-inline:auto}
.po-demo-time{display:flex;flex-wrap:wrap;align-items:center;gap:var(--s2);padding:var(--s2);background:var(--po-visual-panel);border-radius:var(--s2)}
.po-demo-meta{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:var(--s1) var(--s3);margin:var(--s3) 0}
.po-demo-meta dt{font-weight:700;color:var(--po-visual-muted)}.po-demo-meta dd{margin:0;overflow-wrap:anywhere}
.po-demo-session .po-report-heading[data-report-heading=column]{margin-top:var(--s3)}
.po-jira-implementation{margin-top:var(--s3)}
.jira-compact{display:flex;gap:var(--s1) var(--s3);flex-wrap:wrap}.jira-compact .copy{flex:0 1 100%}


.po-question-review .po-question-main{background:var(--po-visual-panel);border-inline-start:var(--stripe) solid var(--po-visual-arrow);padding:var(--s2) var(--s3);border-radius:var(--s1);margin-block:var(--s2)}
.po-question-review .po-question-main .ask{margin:0;font-weight:600}
.po-question-api{margin-top:var(--s1)}
.po .po-rule-review header{background:var(--po-model-head,var(--po-visual-head));margin:calc(-1 * var(--s3)) calc(-1 * var(--s4)) var(--s3);padding:var(--s2) var(--s4);border-radius:var(--s2) var(--s2) 0 0}
.po .po-rule-review .po-report-refs{margin-bottom:var(--s2)}
.po-report-heading{font-family:system-ui,-apple-system,'PingFang TC',sans-serif}
.po-title:has(> .po-report-heading:is([data-report-heading=model-title],[data-report-heading=copy-title])){border-bottom:2px solid var(--po-visual-ink);padding-bottom:var(--s2);margin-bottom:var(--s4)}
.po-title>.po-report-heading[data-report-heading=model-title]{font:700 var(--po-report-model-title-size)/1.18 system-ui,-apple-system,'PingFang TC',sans-serif;color:var(--po-visual-ink);letter-spacing:-.025em}
.po-title>.po-report-heading[data-report-heading=copy-title]{font:700 var(--po-report-copy-title-size)/1.3 system-ui,-apple-system,sans-serif;color:var(--po-copy-ink)}
.po-report-heading[data-report-heading=section]{font-size:17px;line-height:1.6;font-weight:700;margin:0 0 calc(var(--s2) - var(--hairline));color:var(--po-copy-ink)}
.po-report-heading[data-report-heading=step]{font-size:21px;line-height:1.55;font-weight:700;margin:0 0 var(--s2);color:var(--po-visual-ink)}
.po-report-heading[data-report-continued]{margin-top:var(--s4)}
.po-report-heading[data-report-heading=column]{font-size:12px;line-height:1.55;margin:0;padding:0 var(--stripe) var(--stripe);color:var(--po-visual-section)}

.po-report-status{display:inline-block;font-family:system-ui,-apple-system,'PingFang TC',sans-serif;font-weight:400;border-radius:var(--s1);font-size:11px;line-height:1.55;padding:var(--hairline) calc(var(--s2) - var(--s1) / 2);background:var(--po-visual-info);color:var(--po-visual-link-text)}
.po-report-status[data-report-tone=pending]{background:var(--po-copy-status);color:var(--po-visual-warn-ink)}
.po-report-status[data-report-tone=neutral]{background:var(--soft);color:var(--muted)}
.po-report-status[data-report-density=regular]{font-size:12px;line-height:1.6;padding:calc(var(--s1) / 2) calc(var(--s2) - var(--s1) / 2)}
.po-report-schedule{display:flex;align-items:baseline;gap:var(--s1);flex-wrap:wrap;font-size:12px;line-height:1.55}
.po-report-schedule + .po-report-schedule{margin-top:var(--s1)}
.po-report-status[data-report-density=schedule]{font-weight:600;white-space:nowrap}
.po-report-status[data-report-tone=mock]{background:color-mix(in srgb,var(--link) 10%,var(--paper));color:var(--ink)}
.po-report-status[data-report-tone=real]{background:color-mix(in srgb,var(--warn) 14%,var(--paper));color:var(--warn)}

.po-report-refs{display:flex;flex-wrap:wrap;align-items:baseline;gap:calc(var(--s1) / 2) var(--s2);margin:0;font:400 13px/1.6 system-ui,-apple-system,sans-serif}
a[href].po-report-ref{white-space:nowrap;color:var(--po-copy-anchor);text-decoration:underline;text-underline-offset:2px}

.po-report-notice{font:400 14px/1.55 system-ui,-apple-system,'PingFang TC',sans-serif;padding:calc(var(--s2) + var(--hairline)) calc(var(--s2) + var(--s1) / 2);background:var(--po-visual-warn);border:1px solid var(--po-visual-warn-line);border-inline-start:var(--stripe) solid var(--po-visual-warn-stripe);border-radius:6px}

.po-report-scroll{border:1px solid var(--po-visual-line);border-radius:7px;background:var(--paper);max-width:100%;overflow:auto}
.po-report-scroll table{width:100%;table-layout:fixed;margin:0;background:var(--paper);font:400 15px/1.6 system-ui,-apple-system,sans-serif;color:var(--po-copy-ink)}
.po-report-scroll[data-report-table=compact] table{min-width:570px}
.po-report-scroll[data-report-table=wide] table{min-width:750px}
.po-report-scroll td,.po-report-scroll th{padding:calc(var(--s2) + var(--s1) / 2) var(--s3);vertical-align:top;overflow-wrap:anywhere;border-bottom:1px solid var(--po-visual-row-line)}
.po-report-scroll th{background:var(--po-copy-head);font-size:13px;line-height:1.6;font-weight:700;color:var(--po-visual-thead-ink)}
.po-report-scroll tr:last-child td{border-bottom:0}
.po-report-scroll tr:hover td{background:var(--po-visual-hover)}
`;

// Visual variants are scoped to the common report disclosure, not to a ticket or work card ID.
export const REPORT_FOLD_CSS = `
.po-card-toc{position:static;display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--s1) var(--s3);padding:var(--s2) var(--s3);margin:var(--s2) 0 var(--s4);background:var(--po-visual-panel);border:1px solid var(--po-visual-line);border-radius:var(--s2)}
.po-card-toc ul{display:flex;flex-wrap:wrap;gap:var(--s1) var(--s3);list-style:none;margin:0;padding:0}
.po-card-toc a[href]{text-decoration:underline;text-underline-offset:2px}
.po-card-target,[data-card-section]{scroll-margin-top:var(--s3)}
.po-report-fold{min-width:0;margin:var(--s2) 0;border:1px solid var(--po-visual-line);background:var(--paper);border-radius:var(--s2);padding:0}
.po-report-fold>summary{display:flex;align-items:baseline;flex-wrap:wrap;gap:var(--s1) var(--s2);list-style:none;color:var(--po-visual-section);font-weight:var(--medium);padding:var(--s3);margin:0;cursor:pointer}
.po-report-fold:not([open])>summary{border-bottom:0}
.po-report-fold>summary::-webkit-details-marker{display:none}
.po-report-fold>summary::before{content:"";display:inline-block;flex:none;width:.42em;height:.42em;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:translateY(-.12em) rotate(-45deg);margin-right:var(--s1)}
.po-report-fold[open]>summary::before{transform:translateY(-.18em) rotate(45deg)}
.po-report-fold>summary:focus-visible{outline:2px solid var(--act);outline-offset:-2px}
.po-report-fold>summary:hover,.po-report-fold[data-report-fold="section"]>summary{background:var(--po-visual-panel)}
.po-report-fold[data-report-fold="section"]>summary{font-size:var(--section);font-weight:var(--bold)}
.ui-fold-meta,.ui-fold-kicker{font-size:var(--small);font-weight:var(--normal);color:var(--muted);overflow-wrap:anywhere}
.ui-fold-kicker{font-variant-numeric:tabular-nums}
.po-report-fold>.ui-fold-body{padding:var(--s2) var(--s3) var(--s3);margin:0;border:0;background:transparent;min-width:0}
.po-report-fold[data-report-fold="rule-scope"]{margin-block:var(--s2)}
.po-report-fold[data-report-fold="rule-group"]{border:0;border-bottom:1px solid var(--po-visual-line);border-radius:0;margin:0}
.po-report-fold[data-report-fold="rule-group"]>summary{padding:var(--s2) var(--s1)}
.po-report-fold[data-report-fold="rule-group"]>.ui-fold-body{padding:0 0 var(--s2)}
[data-card-rule-children]{margin-inline-start:var(--s2);border-inline-start:1px solid var(--po-visual-line);padding-inline-start:var(--s2)}
.work-design-node-row .po-report-refs{margin-block:var(--s1)}
`;
