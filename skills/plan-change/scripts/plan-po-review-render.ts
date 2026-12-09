import { copyPortState, COPY_DECISION_LABEL as decisionLabel } from './plan-copy-state.ts';
import { designImages, type ImageEntry } from './plan-images.ts';
import { DEVICE_LABEL, resolveDesignNode } from './plan-schema.ts';
import type { Api, Plan } from './plan-schema.ts';
import { apiPath } from './plan-schema.ts';
import { ACTOR_LABEL, EVIDENCE_LABEL, FETCH_LABEL, PORT_LABEL, SCENARIO_KIND_LABEL } from './plan-po.ts';
import type { Port, PoCopy, PoSection } from './plan-po.ts';
import type { FlowBranch, LogicType, ReviewLinks, ViewContract } from './plan-po-review.ts';
import { internalReviewScenarios, scenarioWorks } from './plan-po-review.ts';
import { escapeUi as esc, link, thumbnail } from './plan-ui.ts';

import { REPORT_UI_CSS, reportHeading, reportStatus, reportReference, reportReferences, reportNotice, reportTable as table } from './plan-report-ui.ts';

type ApiChip = (id: string) => string;
const anchor = (id: string, label: string) => link('#' + id, esc(label));
const code = (text: string) => '<code>' + esc(text) + '</code>';
const work = (plan: Plan, id: string, target = id) =>
  reportReference({ kind:'work', id, target, title:plan.works.find(w=>w.id===id)?.name }, 'title');
const rule = (id: string) => reportReference({kind:'spec',id});
const poLink = (id: string) => reportReference({kind:'plan',id});
const question = (id: string) => reportReference({kind:'question',id});
const text = (value: string) => '<div class="po-review-text">' + esc(value) + '</div>';
const block = (value: string, syntax = 'typescript') => {
  const highlighted = value.split(/(\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:type|interface|const|let|function|return|if|else|switch|case|number|string|boolean|unknown|readonly|true|false|null|undefined)\b)/g)
    .map((token, i) => i % 2 ? '<span class="syntax-' + (token.startsWith('/') ? 'comment' : /^["'`]/.test(token) ? 'string' : 'word') + '">' + esc(token) + '</span>' : esc(token)).join('');
  return '<div class="po-review-code"><small>' + (syntax === 'typescript' ? 'TypeScript 示意' : 'JSON 示例') + '</small><pre><code>' + highlighted + '</code></pre></div>';
};
export const tsIllustration = (code?: string) => code ? block(code) : '';
export const mdTsIllustration = (source?: string) => source ? ['~~~typescript', source, '~~~', ''] : [];

export const PO_REVIEW_CSS = REPORT_UI_CSS + `
/* Scoped to the two reviewed page bodies; never changes the work-card or report shell. */
.po-pilot{--p-ink:var(--po-visual-ink);--p-muted:var(--po-visual-muted);--p-line:var(--po-visual-line);--p-blue:var(--po-visual-model);--p-head:var(--po-visual-head);--p-green:var(--po-visual-component);--p-navy:var(--po-visual-code);--p-amber:var(--po-visual-warn);color:var(--p-ink);font-size:15px;line-height:1.55}
.po-pilot h3{color:var(--p-ink);font-size:19px}.po-pilot h4{color:var(--p-ink);font-size:15px}
.po-pilot small{font-size:12px;color:var(--p-muted)}.po-pilot a{text-underline-offset:3px}
.po-pilot-view{margin-block:var(--s4) var(--s6);padding:var(--s4) 0 0;border-top:1px solid var(--p-line)}
.po-pilot-workrefs{margin:0 0 calc(var(--s3) + var(--hairline));font-size:13px}
.po-pilot-intro{display:grid;grid-template-columns:minmax(0,4fr) minmax(0,6fr);gap:var(--s4);align-items:start}
.po-pilot-intro>*{min-width:0}.po-pilot-intro .po-review-code{background:var(--p-navy);margin:0;padding:var(--s3) calc(var(--s4) - var(--hairline));border-radius:7px}

.po-pilot-shot{margin:0;padding:calc(var(--s2) + var(--hairline));border:1px solid var(--p-line);background:var(--po-visual-shot);border-radius:7px;color:var(--p-muted);font-size:13px;min-width:0}
.po-pilot-shot .model-design{margin:0}.po-pilot-shot .shot{min-width:0;max-width:100%}.po-pilot-shot img{max-height:260px;width:100%;object-fit:contain;display:block}
.po-pilot-basis{font-size:12px;color:var(--p-muted);margin:calc(var(--s1) + var(--hairline)) 0 0}
.po-pilot-flow{margin:calc(var(--s4) + var(--s1) / 2) 0 0;padding:var(--s3);background:var(--po-visual-panel);border:1px solid var(--p-line);border-radius:8px}

.po-pilot-wires{display:grid;grid-template-columns:minmax(125px,.91fr) minmax(0,2.1fr);gap:var(--s1) calc(var(--s3) + var(--s1) / 2);align-items:start}
.po-pilot-sources{display:grid;gap:calc(var(--s2) - var(--s1) / 2);min-width:0}
.po-pilot-source,.po-pilot-value,.po-pilot-component{border:1px solid var(--p-line);background:var(--paper);border-radius:6px;padding:var(--s2) calc(var(--s2) + var(--s1) / 2);overflow-wrap:anywhere;min-width:0}
.po-pilot-fields,.po-pilot-field{display:grid;grid-template-columns:minmax(0,1.4fr) 24px minmax(0,1fr);gap:calc(var(--s2) - var(--hairline));align-items:stretch;min-width:0}
.po-pilot-field{grid-column:1/-1}.po-pilot-fields>h5:last-of-type{grid-column:3}
.po-pilot-value{background:var(--p-blue);border-color:var(--po-visual-model-line)}.po-pilot-component{display:flex;flex-direction:column;justify-content:center;background:var(--p-green);border-color:var(--po-visual-component-line)}
.po-pilot-component ul{margin:calc(var(--s1) + var(--hairline)) 0 0;padding-inline-start:var(--s4)}
.po-pilot-value pre{white-space:pre-wrap;overflow-wrap:anywhere;background:none;color:var(--po-visual-mono);margin:calc(var(--s1) + var(--hairline)) 0 0;padding:0;font-size:12px}
.po-pilot-arrow{align-self:center;color:var(--po-visual-arrow);text-align:center;font-size:19px;font-weight:700}
.po-pilot-transform{grid-column:1/-1;margin:calc(var(--s1) + var(--hairline)) 0 0;font-size:13px;color:var(--p-muted)}
.po-pilot-copy{margin-top:var(--s3)}.po-pilot-copy section+section{margin-top:var(--s6)}
.po-pilot-copy .po-pilot-caption{font-size:13px;color:var(--p-muted);margin:0 0 var(--s2)}
.po-pilot-copy .copy-wording{font-weight:var(--medium)}.po-pilot-copy .copy-id{color:var(--po-visual-id)}.po-pilot-copy td code{white-space:normal;overflow-wrap:anywhere;background:none;color:var(--po-visual-key)}
.po-pilot-copy td>div+div{margin-top:var(--s1)}.po-pilot-copy .copy-port{display:block;color:var(--p-muted);font-size:11px}
.po-pilot-copy details{margin:calc(var(--s2) - var(--s1) / 2) 0 0;padding:var(--s1) calc(var(--s2) - var(--s1) / 2);font-size:12px}
.po-pilot-copy .copy-export{display:flex;justify-content:flex-end;margin-bottom:calc(var(--s2) + var(--s1) / 2);font-size:13px}
@media(max-width:800px){.po-pilot-intro,.po-pilot-wires{grid-template-columns:minmax(0,1fr)}.po-pilot-fields{margin-top:calc(var(--s2) - var(--s1) / 2)}}
@media(max-width:480px){.po-pilot-field,.po-pilot-fields{grid-template-columns:minmax(0,1fr)}.po-pilot-fields>h5:last-of-type{display:none}.po-pilot-arrow{transform:rotate(90deg)}}
/* Keep the ID legible independently of the scrollable table's percentage columns. */
.po-pilot-copy :is(th,td):first-child{min-width:56px}

/* Match the approved desktop type scales at the component level. */
.po-pilot-model{font:14px/1.55 system-ui,-apple-system,'PingFang TC',sans-serif}
.po-pilot-copy{font:15px/1.6 system-ui,-apple-system,sans-serif;color:var(--po-copy-ink)}
.po-pilot-model .po-pilot-shot{font:inherit;color:inherit;padding:calc(var(--s3) - var(--hairline)) calc(var(--s3) + var(--hairline)) calc(var(--s2) + var(--hairline))}
.po-pilot-model .po-pilot-shot .shot{display:block;margin-inline:auto;max-width:274px}
.po-pilot-model .po-pilot-shot .shot .dev{font-size:11px}
.po-pilot-model .po-pilot-intro .po-review-code{padding:calc(var(--s3) + var(--s1) / 2) calc(var(--s4) + var(--hairline))}
.po-pilot-model .po-pilot-value pre,.po-pilot-model .po-pilot-component code{font:400 12px/1.45 ui-monospace,monospace;color:var(--po-visual-mono);background:transparent;padding:0}
.po-pilot-model .po-pilot-component ul{font:400 12px/1.45 ui-monospace,monospace;list-style:none;padding:0;margin:var(--s1) 0 0}
.po-pilot-model .po-pilot-flow{padding:calc(var(--s3) + var(--hairline));margin-top:0}

.po-pilot-model .po-pilot-component b,.po-pilot-model .po-pilot-value b{font-size:13px}
.po-pilot-copy section+section{margin-top:calc(var(--s6) - var(--s1) / 2)}
.po-pilot-copy .po-pilot-caption{margin:0 0 calc(var(--s2) - var(--hairline));color:var(--po-copy-caption)}
.po-pilot-copy .copy-wording{font-weight:680}
.po-pilot-copy small{font:400 12px/1.6 system-ui,-apple-system,sans-serif;color:var(--po-copy-label)}
.po-pilot-copy td code{font:400 13px/1.6 ui-monospace,monospace;padding:0;color:var(--po-copy-ink)}
.po-pilot-copy td:nth-child(4){font-size:13px}
.po-pilot-copy .copy-export a[href]{color:var(--po-copy-anchor)}
.po-pilot-copy details{background:transparent;border:0;padding:0;margin-top:var(--s1)}
.po-pilot-copy details summary{font-size:11px;font-weight:var(--medium);color:var(--po-copy-label)}

.po-pilot-aligned,.po-pilot-aligned .po-pilot-field{grid-template-columns:minmax(0,.9fr) 24px minmax(0,1.43fr) 24px minmax(0,.94fr)}
.po-pilot-aligned>h5:nth-child(2){grid-column:3}.po-pilot-aligned>h5:last-of-type{grid-column:5}
.po-pilot-ranked-source{min-width:0;align-self:center;overflow-wrap:anywhere}.po-pilot-ranked-source .po-pilot-source+.po-pilot-source{margin-top:var(--s1)}
.po-pilot-source code{font:400 12px/1.45 ui-monospace,monospace;background:transparent;padding:0}
.po-pilot-source>a[href]{display:inline-block;background:var(--po-visual-info);padding:0 var(--s1);border:1px solid var(--po-visual-line);border-radius:var(--s1);margin-bottom:var(--s1)}
.po-pilot-unbound{display:grid;gap:var(--s2);margin-top:var(--s2);font-size:13px}
.po-pilot-api-context{margin-top:var(--s1)}
@media(max-width:620px){
 .po-pilot-aligned,.po-pilot-aligned .po-pilot-field{grid-template-columns:minmax(0,1fr)}
 .po-pilot-aligned>h5:nth-child(n){display:none}.po-pilot-aligned .po-pilot-arrow{transform:rotate(90deg)}
 .po-pilot-aligned .po-pilot-arrow:empty{display:none}
}
.po-review-text{white-space:pre-wrap;overflow-wrap:anywhere}
.po-review-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--s3)}
.po-rule-layout{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:var(--s3)}
.po-review-grid>section,.po-review-card{min-width:0;border:var(--hairline) solid var(--line);border-radius:var(--s2);padding:var(--s3);margin-block:var(--s2);overflow-wrap:anywhere}
.po-review-text+ .po-review-text{margin-top:var(--s2)}
.po-review-code{margin-block:var(--s2);padding:var(--s2) var(--s3);border-radius:var(--s2);background:var(--po-visual-code);color:var(--po-model-code-ink);max-width:100%}
.po-review-code small{color:var(--po-visual-code-label)}
:is(.po,.page) .po-review-code :is(pre,code){font:400 13px/1.46 ui-monospace,SFMono-Regular,monospace;padding:0;margin:0;background:none;color:inherit;white-space:pre-wrap;overflow-wrap:anywhere}
.po-review-code .syntax-word{color:var(--po-visual-code-word)}.po-review-code .syntax-string{color:var(--po-visual-code-string)}.po-review-code .syntax-comment{color:var(--po-visual-code-comment)}
.po-review-filter{display:flex;align-items:center;flex-wrap:wrap;gap:var(--s2);margin-block:var(--s2)}
.po-review-filter select{max-width:100%}
.po-review-cases td{vertical-align:top}
.po-review-cases tr>:last-child{min-width:7em}
@media(min-width:1025px){
 .po-review-cases table{width:100%;table-layout:fixed}
 .po-review-cases .scroll:not(.po-report-scroll) th:nth-child(1){width:24%}
 .po-review-cases .scroll:not(.po-report-scroll) th:nth-child(2),.po-review-cases .scroll:not(.po-report-scroll) th:nth-child(3){width:32%}
 .po-review-cases .scroll:not(.po-report-scroll) th:last-child{width:12%}
}.po-review-cases td:nth-child(2),.po-review-cases td:nth-child(3){min-width:12em}
.po-review-cases [hidden]{display:none!important}
.jira-task .jira-compact{display:flex;gap:var(--s1) var(--s3);flex-wrap:wrap}.jira-task .jira-compact .copy{flex:0 1 100%}
@media(max-width:750px){.po-review-code pre{white-space:pre-wrap;overflow-wrap:anywhere}.po-review-grid,.po-rule-layout{grid-template-columns:minmax(0,1fr)}.jira-task{display:grid}}
`;
const acceptanceFocus = { integration: '整合', performance: '效能', experience: '體驗' };
const reviewCategory = (scenario: PoSection['scenarios'][number]) => scenario.review?.category ?? SCENARIO_KIND_LABEL[scenario.kind];
export function stageScenarioAnchors(plan: Plan): ReadonlyMap<string, string> {
  const valid = new Set(plan.po?.scenarios.map(x => x.id));
  const targets = new Map<string, string>();
  for (const stage of plan.po?.stages ?? []) {
    const scenario = stage.scenarios.find(id => valid.has(id));
    if (scenario) targets.set('po-' + stage.id, scenario);
  }
  return targets;
}
function stageAliases(targets: ReadonlyMap<string, string>, caseId: string): string[] {
  return [...targets].filter(([, scenario]) => scenario === caseId).map(([anchor]) => anchor);
}
export function scenarioHtml(plan: Plan, mode: 'internal' | 'all', prefix: string, print: boolean): string {
  const po = plan.po!;
  const stageTargets = stageScenarioAnchors(plan);
  const entries = (mode === 'internal' ? internalReviewScenarios(plan) : po.scenarios);
  const grouped = Map.groupBy(entries, x => x.review?.function ?? '既有測試情境');
  const selected = !print && grouped.size > 1 ? '<label class="po-review-filter">功能 <select data-case-filter><option value="">全部</option>' +
    [...grouped.keys()].map(name => '<option>' + esc(name) + '</option>').join('') + '</select></label>' : '';
  const sections = [...grouped].map(([name, rows]) => {
    const items = rows.map(x => {
      const stages = po.stages.filter(g => g.scenarios.includes(x.id));
      const schedule = stages.map(g => {
        const label = g.evidence === 'mock' ? '測資自驗' : g.evidence === 'real' ? '正式聯測' : EVIDENCE_LABEL[g.evidence];
        return '<div class="po-report-schedule">' + reportStatus(label, g.evidence === 'mock' ? 'mock' : g.evidence === 'real' ? 'real' : 'neutral','schedule') + poLink(g.id) + '</div>';
      }).join('') || reportStatus('待安排','neutral','schedule');
      const works = scenarioWorks(plan, x.id).map(id => work(plan, id)).join('、');
      const refs = (x.review?.rules ?? []).map(rule).join('、');
      const previous = mode === 'all' && x.review?.internal !== true ?
        '<span id="review-' + x.id + '"></span><span id="brief-case-' + x.id + '"></span>' : '';
      const legacy = mode === 'all' ? stageAliases(stageTargets, x.id).map(id => '<span id="' + esc(id) + '"></span>').join('') : '';
      const title = legacy + previous + '<b>' + esc(x.name) + '</b><br><small>' + (mode === 'internal' ? poLink(x.id) : esc(x.id)) +
        ' · ' + esc(reviewCategory(x)) + (x.review?.proposal ? ' · 補測提案' : '') + '</small>';
      const derived = x.review?.derivedFrom ? '拆自 ' + poLink(x.review.derivedFrom) : '';
      const source = [works, refs, x.review?.evidence && esc(x.review.evidence), derived].filter(Boolean).join(' · ');
      const selection = mode === 'internal' ? x.review?.acceptance : undefined;
      const rationale = selection ? '<div><small>' + esc(acceptanceFocus[selection.focus] + ' · ' + selection.reason) +
        '</small></div>' : '';
      const proof = selection ? '<div><small>驗證證據　' + esc(selection.evidence) + '</small></div>' : '';
      return { id:prefix + x.id, cells:[
        title + (source ? '<div><small>' + source + '</small></div>' : '') + rationale, text(x.data),
        text(x.expect) + proof, mode === 'internal' ? schedule : works || '待核對',
      ] };
    });
    return '<section data-case-group="' + esc(name) + '"><h3>' + esc(name) + '</h3>' +
      table([{label:'驗收項目',width:24},{label:'怎麼驗',width:32},{label:'通過條件',width:32},{label:mode === 'internal' ? '驗證安排' : '工作卡',width:12}], items,'wide') + '</section>';
  }).join('');
  return '<div class="po-review-cases">' + selected + (sections || '<p>目前沒有適用案例。</p>') + '</div>';
}

export function scenarioMarkdown(plan: Plan, mode: 'internal' | 'all', prefix: string): string[] {
  const stageTargets = stageScenarioAnchors(plan);
  return [...Map.groupBy((mode === 'internal' ? internalReviewScenarios(plan) : plan.po!.scenarios), x => x.review?.function ?? '既有測試情境')]
    .flatMap(([name, rows]) => ['#### ' + name, '', ...rows.flatMap(x => {
      const stages = plan.po!.stages.filter(g => g.scenarios.includes(x.id));
      const selection = mode === 'internal' ? x.review?.acceptance : undefined;
      return ['<a id="' + prefix + x.id + '"></a>',
        ...(mode === 'all' ? stageAliases(stageTargets, x.id).map(id => '<a id="' + id + '"></a>') : []),
        ...(mode === 'all' && x.review?.internal !== true ? [
          '<a id="review-' + x.id + '"></a>', '<a id="brief-case-' + x.id + '"></a>',
        ] : []), '',
        '**' + x.id + ' ' + x.name + '** · ' + reviewCategory(x) + (x.review?.proposal ? ' · 補測提案' : ''),
        '', '- 怎麼驗：' + x.data, '- 通過條件：' + x.expect,
        '- 工作卡：' + (scenarioWorks(plan, x.id).map(id => '[' + id + '](#' + id + ')').join('、') || '待核對'),
        ...((x.review?.rules ?? []).length ? ['- 規格：' + x.review!.rules!.map(id => '[' + id + '](#rule-' + id + ')').join('、')] : []),
        ...(x.review?.evidence ? ['- 依據：' + x.review.evidence] : []),
        ...(x.review?.derivedFrom ? ['- 拆自 [' + x.review.derivedFrom + '](#po-' + x.review.derivedFrom + ')'] : []),
        ...(selection ? ['- 入選 · ' + acceptanceFocus[selection.focus] + ' · ' + selection.reason,
          '- 驗證證據 · ' + selection.evidence] : []),
        ...(mode === 'internal' ? ['- 驗證安排：' + (stages.map(g => '[' + EVIDENCE_LABEL[g.evidence] + ' ' + g.id + '](#po-' + g.id + ')').join('、') || '待安排')] : []),
        '',
      ];
    })]);
}

type DataNeed = PoSection['dataNeeds'][number];
const viewDefinition = (view: ViewContract, compact = false) => [view, ...(view.itemTypes ?? [])].map(type => {
  const name = 'type' in type ? type.type : type.name;
  const fields = type.fields.map(f => {
    const item = 'items' in f ? f.items : undefined;
    const typeName = f.type === 'array' ? (typeof item === 'string' ? item : item?.ref ?? 'unknown') + '[]' : f.type;
    return f.name + (f.optional ? '?' : '') + ': ' + typeName + ';';
  });
  const line = 'interface ' + name + ' { ' + fields.join(' ') + ' }';
  return compact && type !== view && line.length <= 88 ? line :
    'interface ' + name + ' {\n' + fields.map(f => '  ' + f).join('\n') + '\n}';
}).join('\n\n');

function viewLayout(po: PoSection) {
  const viewsByScreen = Map.groupBy(po.viewContracts ?? [], view => view.screen);
  const screenData = new Map<string, DataNeed[]>();
  const viewData = new Map<string, DataNeed[]>();
  const screenLinks = new Map<string, DataNeed[]>();
  const shared: DataNeed[] = [];
  const unassigned: DataNeed[] = [];
  const add = (map: Map<string, DataNeed[]>, key: string, need: DataNeed) => {
    const items = map.get(key) ?? [];
    items.push(need);
    map.set(key, items);
  };
  for (const need of po.dataNeeds) {
    const refs = (po.viewContracts ?? []).filter(view => view.data.includes(need.id));
    const screens = [...new Set([...need.screens, ...refs.map(view => view.screen)])];
    if (!screens.length) {
      unassigned.push(need);
    } else if (screens.length > 1) {
      shared.push(need);
      for (const id of screens) add(screenLinks, id, need);
    } else if (refs.length === 1) {
      add(viewData, refs[0].id, need);
    } else {
      add(screenData, screens[0], need);
    }
  }
  const screens = po.screens.flatMap(screen => {
    const views = viewsByScreen.get(screen.id) ?? [];
    const needs = screenData.get(screen.id) ?? [];
    const links = (screenLinks.get(screen.id) ?? []).filter(need => !views.some(view => view.data.includes(need.id)));
    return views.length || needs.length || links.length ? [{ screen, views, needs, links }] : [];
  });
  return { screens, viewData, shared, unassigned };
}

function viewFieldSources(view: ViewContract) {
  return (view.itemTypes ?? []).flatMap(type => type.fields.flatMap(field =>
    field.basis ? [{ name: type.name + '.' + field.name, basis: field.basis }] : []));
}

export interface ModelMedia {
  manifest: readonly ImageEntry[];
  image?: (src: string, rasterOnly?: boolean) => string;
}

function modelDesigns(plan: Plan, screen: string, works: string[], manifest: readonly ImageEntry[]) {
  const unique = new Set<string>();
  return plan.works.filter(card => !works.length || works.includes(card.id)).flatMap(card =>
    (card.designs ?? []).filter(binding => binding.screen === screen).flatMap(binding => {
      const node = resolveDesignNode(binding.node, manifest);
      if (!node || unique.has(node.url)) return [];
      unique.add(node.url);
      return [{ node, images: designImages(binding.node, manifest) }];
    })
  );
}

function modelDesignHtml(plan: Plan, screen: string, works: string[], media?: ModelMedia) {
  const designs = modelDesigns(plan, screen, works, media?.manifest ?? []);
  const seen = new Set<string>();
  const missing = [];
  const shots = [];
  for (const {node, images} of designs) {
    let found = false;
    for (const image of images) {
      const src = media?.image?.(image.file, true);
      if (!src) continue;
      found = true;
      if (seen.has(image.file)) continue;
      seen.add(image.file);
      shots.push(thumbnail(shots.length, '<img src="' + esc(src) + '" alt="' + esc(image.screen) + '" loading="lazy">',
        DEVICE_LABEL[image.device] + ' · ' + image.screen));
    }
    if (!found) missing.push(link(node.url, 'Figma ' + node.nodeId));
  }
  return (shots.length ? '<figure class="gallery model-design">' + shots.join('') + '</figure>' : '') +
    (missing.length ? '<p>未附可預覽的設計圖 · ' + missing.join('、') + '</p>' : !shots.length ? '<p>未附此畫面的設計圖。</p>' : '');
}

function viewWiring(plan: Plan, view: ViewContract, chip: ApiChip): string {
  const verified = new Set(view.sources.filter(s => s.status === 'verified' && s.api).map(s => s.api!));
  const mappings = (plan.po?.backend?.mappings ?? []).filter(m =>
    m.work && view.works.includes(m.work) && verified.has(m.api));
  const explained = new Set<string>();
  const rows = view.fields.map(field => {
    const consumers = view.components.flatMap(component => {
      const props = Object.entries(component.props).filter(([, source]) => source === field.name || source.startsWith(field.name + '.'));
      return props.length ? ['<b>' + esc(component.name) + '</b><ul>' +
        props.map(([prop, source]) => '<li>' + code(prop) + ' ← ' + code(source) + '</li>').join('') + '</ul>'] : [];
    });
    const itemRef = typeof field.items === 'object' ? field.items.ref : undefined;
    const bases = (view.itemTypes ?? []).find(t => t.name === itemRef)?.fields.filter(f => f.basis) ?? [];
    const entries = [...Map.groupBy(mappings.flatMap(m => bases.filter(f => f.basis === m.field).map(f => ({ m, target:f.name }))), x=>x.m.api)];
    const source = entries.map(([api, fields]) => {
      explained.add(api);
      const matched = new Set(fields.map(x=>x.m.path));
      const leaf = (path: string) => path.split('.').at(-1) ?? path;
      const byLeaf = Map.groupBy([...matched],leaf);
      const sourceLabel = (path: string) => '<code title="' + esc(path) + '">' +
        esc((byLeaf.get(leaf(path))?.length ?? 0) > 1 ? path : leaf(path)) + '</code>';
      const context = [...new Set(view.works.flatMap(id => {
        const refs = plan.works.find(w=>w.id===id)?.resourceReview?.apis;
        return Array.isArray(refs) ? refs.filter(ref=>ref.id===api).flatMap(ref=>ref.fields ?? []) : [];
      }))].filter(path=>path.startsWith('header.') && !matched.has(path));
      return '<div class="po-pilot-source">' + chip(api) +
        [...new Set(fields.map(({m,target})=>sourceLabel(m.path) + (leaf(m.path) === target ? '' : ' → ' + code(target))))].map(line=>'<div>' + line + '</div>').join('') +
        (context.length ? '<div class="po-pilot-api-context"><small>請求條件</small> ' + context.map(code).join('、') + '</div>' : '') + '</div>';
    }).join('');
    const example = Object.hasOwn(view.example, field.name) ?
      '<pre>' + esc(JSON.stringify({ [field.name]: view.example[field.name] }, null, 2)) + '</pre>' :
      '<div><small>此範例未提供這個欄位。</small></div>';
    return '<div class="po-pilot-field"><div class="po-pilot-ranked-source">' +
      (source || '<small>欄位來源待核對</small>') + '</div><span class="po-pilot-arrow po-pilot-first-arrow" aria-hidden="true">' +
      (source ? '→' : '') + '</span><div class="po-pilot-value"><b>' + code(field.name) + '</b>' + example +
      '</div><span class="po-pilot-arrow" aria-hidden="true">' + (consumers.length ? '→' : '') + '</span><div class="po-pilot-component">' +
      (consumers.join('') || '<small>尚未指定接收元件或 props。</small>') + '</div></div>';
  }).join('');
  const missing = view.sources.filter(s => !s.api);
  const extra = view.sources.filter(s => s.api && !explained.has(s.api));
  const apiNotes = extra.map(s => '<div>' + chip(s.api!) + ' ' + reportStatus(s.status === 'verified' ? '已有可對照版本' : '待核對',s.status === 'verified' ? 'info' : 'pending', 'regular') + ' ' + esc(s.use) + '</div>').join('');
  const missingCard = !verified.size || missing.length ?
    reportNotice(verified.size ? '部分資料尚未提供' : '後端尚未提供可核對的 API 契約',missing.map(s=>text(s.use)).join('')) : '';
  return reportHeading('來源 → 前端 model → 畫面元件',4,'step',true) + '<div class="po-pilot-flow">' +
    '<div class="po-pilot-fields po-pilot-aligned">' + ['來源 API','前端 model · JSON 範例','接收元件 · props'].map(label=>reportHeading(label,5,'column')).join('') +
    rows + '</div>' + (missingCard || apiNotes ? '<div class="po-pilot-unbound">'+ missingCard +
    (apiNotes ? '<div><small>畫面使用的其他 API（未對應到上方欄位）</small>' + apiNotes + '</div>' : '') + '</div>' : '') +
    '<div class="po-pilot-transform"><b>轉換規則</b>' + text(view.transform) +
    ((view.logic ?? []).length ? '<p>' + view.logic!.map(poLink).join('、') + '</p>' : '') + '</div></div>';
}

export function modelHtml(plan: Plan, prefix: string, chip: ApiChip, models: string,
  flowDiagram?: (id: string, location: string) => string, media?: ModelMedia): string {
  const { screens, viewData, shared, unassigned } = viewLayout(plan.po!);
  const data = (d: DataNeed) =>
    '<div class="po-review-card" id="' + prefix + d.id + '"><b>' + esc(d.id + ' ' + d.name) + '</b>' +
    text(d.meaning) + text(d.timing.map(t => FETCH_LABEL[t]).join('、')) +
    text('更新與失效　' + d.refresh) + text('失敗處理　' + d.onError) + text('限制　' + d.limits) + '</div>';
  const jump = (id: string) => '<p>' + anchor(prefix + id, '資料與更新 ' + id) + '</p>';
  const sections = screens.map(({screen, views, needs, links}) =>
    '<section class="po-review-card" id="' + prefix + 'screen-' + screen.id + '"><h3>' + esc(screen.name) + '</h3>' +
    (!views.length ? modelDesignHtml(plan, screen.id, [], media) : '') +
    views.map(view => {
      const owned = viewData.get(view.id) ?? [];
      const sources = viewFieldSources(view);
      return '<section class="po-pilot-view" id="' + esc(prefix + view.id) + '">' + reportHeading(view.name,4,'step') +
        '<p class="po-pilot-workrefs">' + view.works.map(id => work(plan, id)).join('、') + '</p>' +
        '<div class="po-pilot-intro"><div class="po-pilot-shot">' + modelDesignHtml(plan, screen.id, view.works, media) + '</div>' +
        '<div>' + block(viewDefinition(view, true)) +
        (sources.length ? '<p class="po-pilot-basis">欄位依據　' + sources.map(s => code(s.name) + ' ← ' + (models ? anchor(prefix + s.basis.split('.')[0],s.basis) : code(s.basis))).join('、') + '</p>' : '') +
        '</div></div>' + viewWiring(plan, view, chip) + (view.data.length || view.flow ? '<h4>取資料與更新</h4>' +
          (view.flow ? '<p>流程時序　' + poLink(view.flow) + '</p>' + (flowDiagram?.(view.flow, prefix + view.id) ?? '') : '') +
          view.data.map(id => {
            const own = owned.find(d => d.id === id);
            return own ? data(own) : jump(id);
          }).join('') : '') + '</section>';
    }).join('') +
    (needs.length || links.length ? '<h4>畫面資料的取得與更新</h4>' + needs.map(data).join('') + links.map(d => jump(d.id)).join('') : '') +
    '</section>');
  return '<div class="po-pilot po-pilot-model"><span id="' + prefix + 'data"></span>' + sections.join('') +
    (shared.length ? '<h3>共用資料的取得與更新</h3>' + shared.map(data).join('') : '') +
    (unassigned.length ? '<h3>畫面歸屬待核對</h3>' + unassigned.map(data).join('') : '') +
    (models ? '<h3>共用資料定義</h3>' + models : '') + '</div>';
}

export function modelMarkdown(plan: Plan, prefix: string, manifest: readonly ImageEntry[] = []): string[] {
  const { screens, viewData, shared, unassigned } = viewLayout(plan.po!);
  const data = (d: DataNeed) => ['<a id="' + prefix + d.id + '"></a>', '', '**' + d.id + ' ' + d.name + '**', '', d.meaning,
    '- 取得：' + d.timing.map(t => FETCH_LABEL[t]).join('、'), '- 更新與失效：' + d.refresh,
    '- 失敗處理：' + d.onError, '- 限制：' + d.limits, ''];
  const jump = (id: string) => ['[資料與更新 ' + id + '](#' + prefix + id + ')', ''];
  return [...screens.flatMap(({screen, views, needs, links}) => [
    '<a id="' + prefix + 'screen-' + screen.id + '"></a>', '', '#### ' + screen.name, '',
    ...modelDesigns(plan,screen.id,views.flatMap(view => view.works),manifest).flatMap(({node,images}) =>
      images.length ? images.map(image => '- [設計圖 ' + DEVICE_LABEL[image.device] + ' · ' + image.screen + '](' + encodeURI(image.file) + ')') :
        ['- 未附可預覽的設計圖 · [Figma ' + node.nodeId + '](' + node.url + ')']), '',
    ...views.flatMap(view => [
      '<a id="' + prefix + view.id + '"></a>', '', '##### ' + view.name, '', ...mdTsIllustration(viewDefinition(view)),
      ...viewFieldSources(view).map(s => '- 欄位依據 · `' + s.name + '` ← `' + s.basis + '`'), '',
      '**來源 API**', '', ...view.sources.map(s => '- ' + (s.api ?? '後端尚未交付') + ' · ' + (s.status === 'verified' ? '已有可對照版本' : '待核對') + ' · ' + s.use), '',
      '**前端 model 示例**', '', '~~~json', JSON.stringify(view.example, null, 2), '~~~', '', view.transform, '',
      '**接收元件與 props**', '', ...view.components.map(c => '- ' + c.name + ' · ' + Object.entries(c.props).map(([p,f]) => p + ' ← ' + f).join('、')), '',
      ...((view.logic ?? []).map(id => '- 判斷邏輯 [' + id + '](#po-' + id + ')')),
      ...(view.flow ? ['- 時序 [' + view.flow + '](#po-' + view.flow + ')'] : []), '',
      ...view.data.flatMap(id => {
        const own = viewData.get(view.id)?.find(d => d.id === id);
        return own ? data(own) : jump(id);
      }),
    ]),
    ...needs.flatMap(data),
    ...links.flatMap(d => jump(d.id)),
  ]), ...(shared.length ? ['#### 共用資料的取得與更新', '', ...shared.flatMap(data)] : []), ...(unassigned.length ? ['#### 畫面歸屬待核對', '', ...unassigned.flatMap(data)] : [])];
}

export function reviewUseHtml(plan: Plan, item: {id: string; work?: string; use?: ReviewLinks}, card?: string, section: 'all' | 'refs' | 'works' = 'all'): string {
  const refs = item.use;
  if (!refs) return '';
  const scopes = (refs.works ?? []).filter(w => !card || w.id === card).map(w => '<li>' +
    work(plan, w.id, item.id.startsWith('L') ? w.id + '-' + item.id : w.id) + ' · ' + esc(w.scope) + '</li>');
  if (!card && item.work && !refs.works?.some(w => w.id === item.work)) scopes.unshift('<li>主責 ' + work(plan, item.work, item.id.startsWith('L') ? item.work + '-' + item.id : item.work) + '</li>');
  return (section !== 'works' && (refs.rules ?? []).length ? reportReferences(refs.rules!.map(id=>({kind:'spec' as const,id}))) : '') +
    (section !== 'works' && (refs.sharedRules ?? []).length ? '<p>共同判斷　' + refs.sharedRules!.map(poLink).join('、') + '</p>' : '') +
    (section !== 'refs' && scopes.length ? '<div><b>' + (card ? '本卡適用範圍' : '適用工作卡') + '</b><ul>' + scopes.join('') + '</ul></div>' : '');
}

export function reviewUseMarkdown(use?: ReviewLinks): string[] {
  if (!use) return [];
  return [
    ...((use.rules ?? []).length ? ['需求對照　' + use.rules!.map(id => '[' + id + '](#rule-' + id + ')').join('、'), ''] : []),
    ...((use.sharedRules ?? []).length ? ['共同判斷　' + use.sharedRules!.map(id => '[' + id + '](#po-' + id + ')').join('、'), ''] : []),
    ...(use.works ?? []).map(w => '- [' + w.id + '](#' + w.id + ') · ' + w.scope), '',
  ];
}

const typeMode = {direct:'API 值對照', derived:'前端判斷 · 非 API 直接回傳', pending:'待 API 確認後回補'};
export function logicTypeHtml(type: LogicType | undefined, chip: ApiChip, illustration?: string): string {
  if (!type) return tsIllustration(illustration);
  return '<h4>' + code(type.name) + ' · ' + (type.origin === 'existing' ? '沿用現有' : '新增') + '</h4>' + text(type.definition) + tsIllustration(illustration) +
    '<h5>' + typeMode[type.mode] + '</h5>' + (type.cases.length ? table(['成員', '來源', '值或條件', '依據'],
      type.cases.map(c => [code(c.member), (c.api ? chip(c.api) : '') + (c.field ? ' ' + code(c.field) : ''),
        text(c.input) + (c.example ? '範例值，完整值域待確認' : ''), text(c.evidence)])) : '') +
    (type.question ? '<p>待確認　' + question(type.question) + '</p>' : '');
}

export function logicTypeMarkdown(type?: LogicType, illustration?: string): string[] {
  if (!type) return mdTsIllustration(illustration);
  return ['**' + type.name + ' · ' + (type.origin === 'existing' ? '沿用現有' : '新增') + '**', '', type.definition, '', ...mdTsIllustration(illustration), typeMode[type.mode], '',
    ...type.cases.map(c => '- ' + [c.member, c.api, c.field, c.input, c.evidence, c.example ? '範例值，完整值域待確認' : undefined].filter(Boolean).join(' · ')),
    ...(type.question ? ['- 待確認 [' + type.question + '](#' + type.question + ')'] : []), ''];
}

export const flowBranchesMarkdown = (branches: FlowBranch[] = []) => branches.flatMap(b => [
  '**' + b.label + '** · ' + b.when, '',
  ...b.steps.map(s => '- ' + ACTOR_LABEL[s.from] + ' → ' + ACTOR_LABEL[s.to] + '　' + s.text + ((s.apis ?? []).length ? ' · ' + s.apis!.join('、') : '')), '',
]);

export function gapHtml(plan: Plan, chip: ApiChip): string {
  const apis = new Map(plan.apis.map(a => [a.id, a]));
  return table([{label:'功能／工作卡',width:15},{label:'API／Endpoint',width:23},{label:'目前已知／前端可先做',width:27},{label:'等後端確認／影響',width:27},{label:'追蹤',width:8}],
    (plan.po?.backend?.gapDetails ?? []).map(g => [
      '<b id="po-gap-' + esc(g.id) + '">' + esc(g.name) + '</b><br>' + g.works.map(id => work(plan, id)).join('、'),
      g.apis.map(a => '<div class="po-endpoint">' + chip(a.id) + '<div>' + code(apiPath(apis.get(a.id)!)) + '</div>' + (a.provisional ? reportStatus('暫定 · 正式 endpoint 待交','pending','regular') : '') + '</div>').join('<br>') || '待 API 確認',
      text(g.known), text(g.waiting), g.question ? question(g.question) : '—',
    ]),'wide');
}

export function gapMarkdown(plan: Plan): string[] {
  const apis = new Map<string, Api>(plan.apis.map(a => [a.id, a]));
  return (plan.po?.backend?.gapDetails ?? []).flatMap(g => [
    '#### ' + g.name, '',
    '- 工作卡：' + g.works.map(id => '[' + id + '](#' + id + ')').join('、'),
    '- API：' + (g.apis.map(a => a.id + ' `' + apiPath(apis.get(a.id)!) + '`' + (a.provisional ? '（暫定，正式 endpoint 待交）' : '')).join('、') || '待 API 確認'),
    '- 目前已知／可先做：' + g.known, '- 等後端確認／影響：' + g.waiting,
    ...(g.question ? ['- 追蹤：[' + g.question + '](#' + g.question + ')'] : []), '',
  ]);
}

export function copyReviewRows(plan: Plan, item: PoCopy) {
  const entries = Object.entries(item.change) as [Port, string][];
  const rules = (plan.ledger ?? []).filter(x => x.annotations?.some(a => a.copyIds?.includes(item.id)));
  const works = [...new Set([item.work, ...rules.flatMap(x => x.works ?? []), ...plan.works.filter(work =>
    Array.isArray(work.resourceReview?.translations) && work.resourceReview.translations.includes(item.id)).map(work => work.id)])];
  return entries.map(([port, change]) => {
    return { item, port, change, rules: rules.map(r => r.rule), works, ...copyPortState(item,port) };
  });
}
export function copyAuditHtml(plan: Plan, csv?: string): string {
  const items = plan.po!.copy;
  const existing = (c: PoCopy) => copyReviewRows(plan, c).some(r => r.review?.current || r.review?.candidate || r.adopted);
  const rows = (list: PoCopy[], isExisting: boolean) => list.map(c => {
    const detail = copyReviewRows(plan, c);
    const byPort = (show: (r: typeof detail[number]) => string) => detail.map(r =>
      '<div>' + (detail.length > 1 ? '<span class="copy-port">' + PORT_LABEL[r.port] + '</span>' : '') + show(r) + '</div>').join('');
    const chosenKey = (r: typeof detail[number]) => r.keyState === 'not-applicable' ? '不適用' :
      r.keyState === 'provided' && r.newKey ? code(r.newKey) :
      r.keyState === 'unknown' ? reportStatus('待核對','pending','regular') :
      reportStatus('待提供','pending','regular');
    const evidence = (r: typeof detail[number]) => {
      const v = r.review;
      if (!v) return '<small>用途審查待補</small>';
      return '<details><summary>用途、影響與依據（' + (2 + Number(Boolean(v.context)) + Number(Boolean(v.unsuitable)) + Object.keys(v.localeValues ?? {}).length) + ' 筆）</summary>' +
        [v.unsuitable && '不適用候選　' + v.unsuitable, v.context, v.impact, v.evidence]
          .filter((part): part is string => Boolean(part)).map(text).join('') +
        Object.entries(v.localeValues ?? {}).map(([lang,value]) => text(lang + '　' + value)).join('') + '</details>';
    };
    const links = reportReferences([
      ...detail.flatMap(r=>r.rules.map(id=>({kind:'spec' as const,id}))),
      ...detail.flatMap(r=>r.works.map(id=>({kind:'work' as const,id,title:plan.works.find(w=>w.id===id)?.name}))),
      ...detail.flatMap(r=>(r.review?.questions ?? []).map(id=>({kind:'question' as const,id}))),
    ]);
    const base = ['<b class="copy-id" id="po-' + c.id + '">' + esc(c.id) + '</b>',
      '<span class="copy-wording">' + esc(c.after ?? '文案待確認') + '</span>' +
      (c.before !== undefined && c.before !== c.after ? '<div><small>原文　' + esc(c.before) + '</small></div>' : '') +
      [...new Set([c.when, c.name])].filter(value => value && value !== c.after && value !== c.before)
        .map(value => '<div><small>' + esc(value!) + '</small></div>').join('')];
    if (!isExisting) return [...base, byPort(r => (r.review && r.review.decision !== 'reuse' && !r.adopted ? reportStatus('待提供新 key','pending','regular') : chosenKey(r)) +
      (r.review ? '<div><small>' + esc(r.review.reason) + '</small></div>' : '') + evidence(r)), links];
    return [...base, byPort(r => {
      const v = r.review;
      return [
        v?.current ? '<div><small>現行</small> ' + code(v.current) + '</div>' : '',
        v?.candidate ? '<div><small>候選</small> ' + code(v.candidate) + '</div>' : '',
        r.adopted ? '<div><small>計畫採用</small> ' + code(r.adopted) + '</div>' : '',
      ].join('') || '<small>待核對</small>';
    }), byPort(r => r.review ? '<b>' + decisionLabel[r.review.recommendation] + '</b><div><small>' + esc(r.review.reason) + '</small></div>' + evidence(r) : evidence(r)),
    byPort(r => r.review ? reportStatus(decisionLabel[r.review.decision],r.review.decision === 'pending' ? 'pending' : 'info','regular') : '待確認'),
    byPort(chosenKey), links];
  });
  const groups = [
    {existing:false, title:'新增文案', caption:'尚無合適的 key，等 PM 或翻譯窗口提供。', widths:[7,26,40,27], headers:['編號','顯示文案','翻譯 key','相關連結']},
    {existing:true, title:'既有 key 待確認', caption:'現行或候選 key 不等於已採用，由 PM 確認沿用或另開。', widths:[7,20,19,19,10,10,15], headers:['編號','顯示文案','查到的既有 key','Agent 建議','PM 決定','新 key','相關連結']},
  ];
  return '<div class="po-pilot po-pilot-copy">' + (csv ? '<div class="copy-export">' + link(csv,'下載翻譯 key 盤點 CSV') + '</div>' : '') +
    groups.map(group => {
      const list = items.filter(c => existing(c) === group.existing);
      if (!list.length) return '';
      const grid = table(group.headers.map((label,i)=>({label,width:i ? group.widths[i] : undefined})),
        rows(list,group.existing),group.existing ? 'wide' : 'compact');
      return '<section class="' + (group.existing ? 'copy-review' : 'copy-new') + '">' + reportHeading(group.title,3) +
        '<p class="po-pilot-caption">' + group.caption + '</p>' + grid + '</section>';
    }).join('') + '</div>';
}

export function copyAuditCsv(plan: Plan, sourceHash: string): string {
  const header = ['文案 ID','端','版本','用途','使用情境','工作卡','規格條目','原文','目標文案','各語系','現行 key','候選 key','不適用候選','計畫 key','新增 key','變更狀態','key 狀態','建議','PM 決定','理由','影響範圍','證據','待確認','規劃資料 SHA256'];
  const rows = plan.po!.copy.flatMap(item => copyReviewRows(plan, item).map(r => {
    const v = r.review;
    return [item.id, r.port, plan.revision?.label ?? plan.status, item.name, item.when, r.works.join('、'),
      r.rules.join('、'), item.before, item.after ?? '文案待確認',
      v?.localeValues ? JSON.stringify(v.localeValues) : undefined, v?.current, v?.candidate, v?.unsuitable, r.adopted,
      v?.decision === 'reuse' ? '不適用' : v?.decision === 'split' && r.adopted ? r.adopted : '待提供', r.change,
      item.keyStatus, v?.recommendation, v?.decision, v?.reason, v?.impact, v?.evidence, v?.questions?.join('、') ?? '', sourceHash];
  }));
  const cell = (raw: string | undefined) => {
    const value = raw ?? '';
    const safe = /^\s*[=+@-]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return '\uFEFF' + [header, ...rows].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function copyAuditMarkdown(plan: Plan, csv = copyCsvName(plan)): string[] {
  if (!plan.po?.copy.length) return [];
  return ['### 文案與翻譯', '', '[下載翻譯 key 盤點 CSV](./' + csv + ')', '',
    ...plan.po.copy.flatMap(item => ['<a id="po-' + item.id + '"></a>', '', '#### ' + item.id + ' ' + item.name, '',
      item.after ?? '文案待確認', '',
      ...(item.before !== undefined && item.before !== item.after ? ['原文　' + item.before, ''] : []),
      ...(item.when ? [item.when, ''] : []),
      ...copyReviewRows(plan, item).flatMap(r => {
        const v = r.review;
        return ['- ' + PORT_LABEL[r.port] + '　' + (r.adopted || 'key 待確認') +
          (v ? ' · Agent 建議 ' + decisionLabel[v.recommendation] + ' · PM 決定 ' + decisionLabel[v.decision] : ' · 用途審查待補'),
          ...(v?.current ? ['  - 現行 key：' + v.current] : []),
          ...(v?.candidate ? ['  - 候選 key：' + v.candidate] : []),
          ...(v?.unsuitable ? ['  - 不適用候選：' + v.unsuitable] : []),
          ...(v ? ['  - 用途／理由：' + [v.context, v.reason].filter(Boolean).join(' · '), '  - 影響：' + v.impact, '  - 依據：' + v.evidence] : []),
          ...Object.entries(v?.localeValues ?? {}).map(([lang,value]) => '  - ' + lang + '　' + value),
          '  - 相關連結：' + [...r.works.map(id => '[' + id + '](#' + id + ')'), ...r.rules.map(id => '[' + id + '](#rule-' + id + ')'),
            ...(v?.questions ?? []).map(id => '[' + id + '](#' + id + ')')].join('、'),
        ];
      }), '',
    ])];
}

export const copyCsvName = (plan: Plan, name = plan.ticket + '-plan.json') => name.replace(/\.json$/, '') + '-translation-review.csv';
