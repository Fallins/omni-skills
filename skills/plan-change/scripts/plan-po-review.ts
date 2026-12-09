import type { Plan, PlanIssue, Source, SpecRule } from './plan-schema.ts';
import type { FlowActor, Port } from './plan-po.ts';

export interface QuestionReview {
  blockedStep: string;
  cases?: { label: string; ask: string; situation?: string; observed?: string; example?: boolean }[];
  contacts?: { who: string; when?: string }[];
  rules?: string[];
  apis?: string[];
  evidence?: Source[];
}

export interface ReviewLinks {
  rules?: string[];
  works?: { id: string; scope: string }[];
  sharedRules?: string[];
}

export interface ScenarioReview {
  function: string;
  category: string;
  works: string[];
  rules?: string[];
  internal?: boolean;
  proposal?: boolean;
  derivedFrom?: string;
  evidence?: string;
  acceptance?: {
    focus: 'integration' | 'performance' | 'experience';
    reason: string;
    evidence: string;
  };
}

export type ViewScalar = 'string' | 'number' | 'boolean';
export interface ViewField {
  name: string;
  type: ViewScalar | 'object' | 'array';
  optional?: boolean;
  items?: ViewScalar | { ref: string };
}
export interface ViewItemType {
  name: string;
  fields: { name: string; type: ViewScalar; optional?: boolean; basis?: string }[];
}

export interface ViewContract {
  id: string;
  name: string;
  screen: string;
  works: string[];
  type: string;
  fields: ViewField[];
  itemTypes?: ViewItemType[];
  example: Record<string, unknown>;
  sources: { api?: string; status: 'verified' | 'pending' | 'missing'; use: string }[];
  transform: string;
  components: { name: string; props: Record<string, string> }[];
  data: string[];
  logic?: string[];
  flow?: string;
}

export interface FlowBranch {
  label: string;
  when: string;
  steps: { from: FlowActor; to: FlowActor; text: string; apis?: string[] }[];
}

export interface LogicType {
  name: string;
  origin: 'existing' | 'new';
  definition: string;
  mode: 'direct' | 'derived' | 'pending';
  cases: { member: string; api?: string; field?: string; input: string; evidence: string; example?: boolean }[];
  question?: string;
}

export interface BackendGap {
  id: string;
  name: string;
  works: string[];
  apis: { id: string; provisional?: boolean }[];
  known: string;
  waiting: string;
  question?: string;
}

export interface CopyReview {
  current?: string;
  candidate?: string;
  unsuitable?: string;
  context?: string;
  recommendation: 'reuse' | 'split' | 'pending';
  decision: 'reuse' | 'split' | 'pending';
  reason: string;
  evidence: string;
  impact: string;
  localeValues?: Record<string, string>;
  questions?: string[];
}

const viewIdentifier = /^[A-Za-z_]\w*$/;
const viewScalars = ['string', 'number', 'boolean'];
const valueType = (value: unknown) => Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
const matchesScalar = (value: unknown, type: string) => valueType(value) === type &&
  (type !== 'number' || Number.isFinite(value));
type ViewIssue = (path: string, message: string) => void;

function checkViewFields(view: ViewContract, po: NonNullable<Plan['po']>, path: string, fail: ViewIssue) {
  const declarations = new Map<string, ViewItemType>();
  const knownFields = new Set(po.entities.flatMap(entity =>
    [...(entity.fields ?? []), ...(entity.variants ?? []).flatMap(variant => variant.fields)].map(f => entity.id + '.' + f.code)));
  for (const item of view.itemTypes ?? []) {
    if (!viewIdentifier.test(item.name) || item.name === view.type || declarations.has(item.name)) {
      fail(path + '.itemTypes', '項目型別名稱無效或重複：' + item.name);
      continue;
    }
    declarations.set(item.name, item);
    if (!item.fields.length || new Set(item.fields.map(f => f.name)).size !== item.fields.length)
      fail(path + '.itemTypes.' + item.name, '項目型別須有不重複欄位');
    for (const field of item.fields) {
      if (!viewIdentifier.test(field.name) || !viewScalars.includes(field.type))
        fail(path + '.itemTypes.' + item.name, '項目欄位名稱或型別無效：' + field.name);
      if (field.basis && !knownFields.has(field.basis))
        fail(path + '.itemTypes.' + item.name, '找不到欄位依據：' + field.basis);
    }
  }
  const properties = new Set(view.fields.map(field => field.name));
  if (!view.fields.length || properties.size !== view.fields.length) fail(path + '.fields', '介面須有不重複欄位');
  for (const field of view.fields) {
    if (!viewIdentifier.test(field.name) || ![...viewScalars,'array','object'].includes(field.type))
      fail(path + '.fields', '欄位名稱或型別無效：' + field.name);
    if (field.items !== undefined && (field.type !== 'array' ||
        !(typeof field.items === 'string' ? viewScalars.includes(field.items) : field.items && declarations.has(field.items.ref))))
      fail(path + '.fields.' + field.name, '陣列項目須為基本型別或已宣告的介面');
  }
  if (valueType(view.example) !== 'object') {
    fail(path + '.example', '範例須為 JSON 物件');
    return properties;
  }
  for (const key of Object.keys(view.example)) if (!properties.has(key)) fail(path + '.example', '未宣告範例欄位：' + key);
  for (const field of view.fields) {
    if (field.optional && !Object.hasOwn(view.example, field.name)) continue;
    const location = path + '.example.' + field.name;
    const value = view.example[field.name];
    if (!matchesScalar(value, field.type)) {
      fail(location, '範例不符合欄位型別：' + field.name);
      continue;
    }
    if (!Array.isArray(value) || field.items === undefined) continue;
    const item = field.items;
    if (typeof item === 'string') {
      value.forEach((entry,i) => { if (!matchesScalar(entry,item)) fail(location + '[' + i + ']', '陣列項目應為 ' + item); });
      continue;
    }
    const declared = item && declarations.get(item.ref);
    if (!declared) continue;
    value.forEach((entry,i) => {
      const at = location + '[' + i + ']';
      if (valueType(entry) !== 'object') { fail(at, '項目應符合 ' + declared.name); return; }
      const names = new Set(declared.fields.map(f => f.name));
      for (const key of Object.keys(entry)) if (!names.has(key)) fail(at + '.' + key, '未宣告的項目欄位');
      for (const f of declared.fields) {
        if (f.optional && !Object.hasOwn(entry, f.name)) continue;
        if (!matchesScalar(entry[f.name], f.type)) fail(at + '.' + f.name, '項目欄位應為 ' + f.type);
      }
    });
  }
  return properties;
}

export const reviewVersion = (plan: Plan) => plan.po?.presentationVersion === 1;

// Work-card layout can use the existing ledger without migrating the rest of a PO report.
export const workCardPresentation = (plan: Plan) =>
  !!plan.ledger?.length && !!plan.po &&
  (plan.po.presentationVersion === undefined || reviewVersion(plan));
export const internalReviewScenarios = (plan: Plan) => (plan.po?.scenarios ?? [])
  .filter(scenario => scenario.review?.internal === true);

export function reviewProblems(plan: Plan, rules: readonly SpecRule[]): PlanIssue[] {
  const errors: PlanIssue[] = [];
  const fail = (path: string, message: string) => errors.push({path, message});
  const nonempty = (value: unknown) => typeof value === 'string' && !!value.trim();
  const requireText = (path: string, value: unknown) => {
    if (!nonempty(value)) fail(path, '必須填寫可查對的文字');
  };
  const ids = (entries: {id: string}[] = []) => new Set(entries.map(x => x.id));
  const workIds = ids(plan.works), questionIds = ids(plan.questions), apiIds = ids(plan.apis), ruleIds = ids([...rules]);
  const references = (path: string, values: string[] | undefined, known: Set<string>) => {
    if (values === undefined) return;
    if (!Array.isArray(values)) return fail(path, '引用須為陣列');
    if (new Set(values).size !== values.length) fail(path, '引用重複');
    for (const value of values) if (!known.has(value)) fail(path, '引用不存在：' + value);
  };
  for (const q of plan.questions) {
    if (!q.review) continue;
    const path = 'questions.' + q.id + '.review', r = q.review;
    requireText(path + '.blockedStep', r.blockedStep);
    references(path + '.rules', r.rules, ruleIds);
    references(path + '.apis', r.apis, apiIds);
    for (const item of r.cases ?? []) {
      requireText(path + '.cases.label', item.label);
      requireText(path + '.cases.ask', item.ask);
      if (item.example && !nonempty(item.situation)) fail(path + '.cases', '示例需填寫情境');
    }
    (r.contacts ?? []).forEach((item, i) => {
      requireText(path + '.contacts.who', item.who);
      if (i > 0) requireText(path + '.contacts.when', item.when);
    });
  }
  const po = plan.po;
  if (!po) return errors;
  if (po.presentationVersion !== undefined && !reviewVersion(plan)) fail('po.presentationVersion', '不支援的呈現版本');
  for (const item of [...po.rules, ...po.flows, ...po.logic]) {
    if (!item.use) continue;
    const path = 'po.' + item.id + '.use';
    references(path + '.rules', item.use.rules, ruleIds);
    references(path + '.works', item.use.works?.map(x => x.id), workIds);
    references(path + '.sharedRules', item.use.sharedRules, ids(po.rules));
    for (const work of item.use.works ?? []) requireText(path + '.works.scope', work.scope);
  }
  for (const f of po.flows) for (const b of f.branches ?? []) {
    requireText('po.' + f.id + '.branches.label', b.label);
    requireText('po.' + f.id + '.branches.when', b.when);
    if (!b.steps.length) fail('po.' + f.id + '.branches.steps', '分支須有操作步驟');
    for (const step of b.steps) {
      references('po.' + f.id + '.branches.apis', step.apis, apiIds);
      if (!['user', 'fe', 'api', 'push'].includes(step.from) || !['user', 'fe', 'api', 'push'].includes(step.to))
        fail('po.' + f.id + '.branches.steps', '步驟參與端未知');
      requireText('po.' + f.id + '.branches.steps.text', step.text);
    }
  }
  for (const logic of po.logic) {
    const t = logic.typeContract;
    if (!t) continue;
    const path = 'po.' + logic.id + '.typeContract';
    requireText(path + '.name', t.name);
    requireText(path + '.definition', t.definition);
    if (!['existing', 'new'].includes(t.origin) || !['direct', 'derived', 'pending'].includes(t.mode)) fail(path, '型別來源或對照方式未知');
    if (t.mode === 'pending' && !t.question) fail(path, '未定的型別決策需連待確認');
    if (!t.cases.length && t.mode !== 'pending') fail(path, '需列出已查到的成員對照');
    for (const value of t.cases) {
      references(path + '.api', value.api ? [value.api] : undefined, apiIds);
      requireText(path + '.evidence', value.evidence);
      requireText(path + '.member', value.member);
      requireText(path + '.input', value.input);
      if (t.mode === 'direct' && (!value.api || !nonempty(value.field))) fail(path, '直接對照須有 API 操作和欄位');
    }
    references(path + '.question', t.question ? [t.question] : undefined, questionIds);
  }
  for (const x of po.scenarios) {
    if (!x.review) continue;
    const path = 'po.' + x.id + '.review';
    requireText(path + '.function', x.review.function);
    requireText(path + '.category', x.review.category);
    references(path + '.works', x.review.works, workIds);
    references(path + '.rules', x.review.rules, ruleIds);
    if (x.review.derivedFrom) {
      if (x.review.derivedFrom === x.id) fail(path + '.derivedFrom', '不可引用同一案例為來源');
      references(path + '.derivedFrom', [x.review.derivedFrom], ids(po.scenarios));
    }
    if (x.review.internal !== undefined && typeof x.review.internal !== 'boolean') fail(path + '.internal', '須指定布林值');
    if (x.review.acceptance) {
      if (x.review.internal !== true || !['integration','performance','experience'].includes(x.review.acceptance.focus))
        fail(path + '.acceptance', '須選入內部驗收並填寫整合、效能或體驗重點');
      requireText(path + '.acceptance.reason', x.review.acceptance.reason);
      requireText(path + '.acceptance.evidence', x.review.acceptance.evidence);
    }
    if (!x.review.works.length && !x.review.rules?.length && !nonempty(x.review.evidence)) fail(path, '案例必須有工作卡、規格或證據');
  }
  for (const note of po.portNotes) {
    references('po.portNotes.works', note.works, workIds);
    if (note.works?.length) requireText('po.portNotes.evidence', note.evidence);
    if (note.comparison && (note.kind !== 'diff' || !note.works?.length))
      fail('po.portNotes.comparison', '跨端差異需同一比較範圍及相關工作卡');
    for (const id of note.works ?? []) if (!plan.works.find(w => w.id === id)?.ports?.includes(note.port))
      fail('po.portNotes.works', '工作卡未涵蓋此端：' + id);
  }
  const viewIds = new Set<string>();
  for (const [path, entries] of [
    ['po.viewContracts', po.viewContracts], ['po.backend.gapDetails', po.backend?.gapDetails],
  ] as const) if (entries !== undefined && (!Array.isArray(entries) || entries.some(x => !x || typeof x !== 'object')))
    return [{path,message:'必須是結構化物件的清單'}];
  for (const view of po.viewContracts ?? []) {
    const path = 'po.viewContracts.' + view.id;
    if (!/^[a-z][\w-]*$/i.test(view.id) || viewIds.has(view.id)) fail(path, '區塊 ID 無效或重複');
    viewIds.add(view.id);
    requireText(path + '.name', view.name);
    requireText(path + '.transform', view.transform);
    if (!/^[A-Za-z_]\w*$/.test(view.type)) fail(path + '.type', '介面名稱須是 TypeScript 識別字');
    references(path + '.screen', [view.screen], ids(po.screens));
    references(path + '.works', view.works, workIds);
    references(path + '.data', view.data, ids(po.dataNeeds));
    references(path + '.logic', view.logic, ids(po.logic));
    references(path + '.flow', view.flow ? [view.flow] : undefined, ids(po.flows));
    if (!view.sources.length) fail(path + '.sources', '請記錄來源或後端尚未交付的輸入');
    for (const source of view.sources) {
      if (!['verified', 'pending', 'missing'].includes(source.status) || (source.status === 'missing') === Boolean(source.api))
        fail(path + '.sources', '確認或待核對需指定 API，尚未交付不可指定 API');
      references(path + '.sources.api', source.api ? [source.api] : undefined, apiIds);
      if (source.status === 'verified' && !plan.apis.find(api => api.id === source.api)?.spec)
        fail(path + '.sources', '可對照版本需有已登記的 API 契約來源');
      requireText(path + '.sources.use', source.use);
    }
    for (const id of view.data ?? []) {
      const data = po.dataNeeds.find(item => item.id === id);
      if (data?.screens?.length && !data.screens.includes(view.screen)) fail(path + '.data', id + ' 未登記用於此畫面');
    }
    const propNames = checkViewFields(view, po, path, fail);
    if (!view.components.length) fail(path + '.components', '需要接收元件的對應');
    for (const c of view.components) {
      requireText(path + '.components.name', c.name);
      for (const field of Object.values(c.props)) if (!propNames.has(field)) fail(path + '.components.props', '未宣告輸出欄位：' + field);
    }
  }
  const gapIds = new Set<string>();
  for (const gap of po.backend?.gapDetails ?? []) {
    const path = 'po.backend.gapDetails.' + gap.id;
    if (!/^[a-z][\w-]*$/i.test(gap.id) || gapIds.has(gap.id)) fail(path, '缺口 ID 無效或重複');
    gapIds.add(gap.id);
    requireText(path + '.name', gap.name);
    requireText(path + '.known', gap.known);
    requireText(path + '.waiting', gap.waiting);
    references(path + '.works', gap.works, workIds);
    references(path + '.apis', gap.apis.map(x => x.id), apiIds);
    references(path + '.question', gap.question ? [gap.question] : undefined, questionIds);
  }
  for (const copy of po.copy) for (const [port, item] of Object.entries(copy.review ?? {})) {
    const path = 'po.copy.' + copy.id + '.review.' + port;
    if (!po.ports.includes(port as Port) || !copy.change[port as Port]) fail(path, '文案沒有使用此端');
    requireText(path + '.reason', item.reason);
    requireText(path + '.evidence', item.evidence);
    requireText(path + '.impact', item.impact);
    if (!['split', 'reuse', 'pending'].includes(item.recommendation) || !['split', 'reuse', 'pending'].includes(item.decision))
      fail(path, '未知的建議或決策');
    if (item.decision === 'pending' && item.candidate && item.candidate === copy.keys[port as Port])
      fail(path, '候選不可當成已採用 key');
    references(path + '.questions', item.questions, questionIds);
  }
  return errors;
}

export const usesWork = (item: {work?: string; use?: ReviewLinks}, id: string) =>
  item.work === id || (item.use?.works ?? []).some(work => work.id === id);
export const scenarioWorks = (plan: Plan, id: string): string[] => {
  const scenario = plan.po?.scenarios.find(x => x.id === id);
  if (reviewVersion(plan)) return scenario?.review?.works ?? [];
  return scenario?.review?.works ?? [...new Set(plan.po?.stages.filter(g => g.scenarios.includes(id)).flatMap(g => g.works) ?? [])];
};
