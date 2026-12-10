import {contractFields} from './plan-contract-fields.ts';
import {allFields, nonApiEntities, type ApiSnapshots} from './plan-po.ts';
import { readFileSync, realpathSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { extractHeadings, resolveLedger } from './plan-coverage.ts';
import { isPlanRelativeFile } from './plan-files.ts';
import { workPoScope } from './plan-po-render.ts';
import type { Plan, PlanIssue, ResourceAbsence, SpecRule, Work } from './plan-schema.ts';

const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
type Kind = 'translations' | 'apis';
const specified = (value: unknown): value is string =>
  text(value) && !/^(?:-|—|無|無資料|未知|待定|待補|待查|待確認|無法確定|TBD|TODO|N\/A)$/i.test(value.trim());
const labels = { translations: '翻譯', apis: 'API' };
const absenceStatement = {
  translations:
    /(?:無|沒有|不(?:涉及|使用|含|包含|呈現|顯示|產生|需要))\s*(?:任何|可見|介面|使用者可見|畫面)?\s*(?:文字|文案|翻譯|字串)(?=$|[\s，。、；;,.！!])/i,
  apis: /(?:無|沒有|不(?:需(?:要)?|涉及|含|包含|呼叫|使用|發出|發送|觸發|依賴))\s*(?:任何|遠端|後端|外部)?\s*(?:網路請求|請求|接口|API|推播)(?=$|[\s，。、；;,.！!])/i,
};
function omissionSource(
  proof: ResourceAbsence,
  kind: Kind,
  plan: Plan,
  work: Work,
  rules: SpecRule[],
  dir: string,
): boolean {
  if (
    !proof ||
    !specified(proof.reason) ||
    !text(proof.quote) ||
    !absenceStatement[kind].test(proof.quote) ||
    /待確認|待查|無法確定|尚未確認/.test(proof.reason + ' ' + proof.quote)
  )
    return false;
  const src = proof.source;
  if (!isPlanRelativeFile(src) || !/\.(md|txt)$/i.test(src) || src.split('/').some((s) => s.startsWith('.')))
    return false;
  const sources = [
    ...(plan.coverage?.sources ?? []),
    ...(plan.coverage?.linked ?? []),
    plan.guide?.href,
    ...work.sources.map((s) => s.href),
  ];
  if (!sources.includes(src)) return false;
  try {
    const path = realpathSync(resolve(dir, src));
    const rel = relative(realpathSync(dir), path);
    if (
      rel.startsWith('..' + sep) ||
      rel === '..' ||
      rel.split(sep).some((part) => part.startsWith('.')) ||
      !/\.(md|txt)$/i.test(path)
    )
      return false;
    const doc = readFileSync(path, 'utf8');
    if (!doc.includes(proof.quote)) return false;
    // “沒有文案變動” and “不呼叫 API，但沿用推播” are insufficient to claim absence.
    const remaining = proof.quote.replace(absenceStatement[kind], '');
    const reuse =
      kind === 'translations'
        ? /(?:沿用|顯示|使用|新增|共用).{0,10}(?:文案|翻譯|文字|字串)/
        : /(?:沿用|串接|使用|呼叫|訂閱|接收|依賴).{0,10}(?:API|推播|請求|接口)/i;
    if (reuse.test(remaining)) return false;
    return (
      proof.quote.startsWith(work.name) ||
      (rules.length > 0 && rules.every((r) => r.doc === src && r.text.includes(proof.quote))) ||
      extractHeadings(doc, 6).some(
        (h) => (h.text === work.name || h.text === work.id + ' ' + work.name) && h.body.includes(proof.quote),
      )
    );
  } catch {
    return false;
  }
}

/** Return only declared work inputs, including fields from a screen owned by this card alone. */
export function workInputs(plan: Plan, work: Work) {
  const scope = workPoScope(plan,work);
  const ownedFields = new Set([...scope.logic.flatMap(l => l.inputs), ...scope.rules.flatMap(r => r.basis)]);
  const exclusiveScreens = new Set((work.screens ?? []).filter(screen =>
    !plan.works.some(other => other.id !== work.id && other.screens?.includes(screen))));
  const inputs = new Set(ownedFields);
  for (const need of scope.data) {
    const screens = need.screens.filter(s => exclusiveScreens.has(s));
    for (const entity of plan.po!.entities.filter(e => need.entities.includes(e.id)))
      for (const field of allFields(entity))
        if (field.screens.some(s => screens.includes(s))) inputs.add(entity.id + '.' + field.code);
  }
  const mappings = (plan.po!.backend?.mappings ?? []).filter(m => !m.work || m.work === work.id);
  const apis = work.resourceReview?.apis;
  const missing = [...inputs].filter(field => !mappings.some(m => m.field === field && Array.isArray(apis) &&
    apis.some(a => a.id === m.api && Array.isArray(a.fields) && a.fields.includes(m.path))) &&
    !Object.hasOwn(work.resourceReview?.localInputs ?? {},field));
  return {inputs,ownedFields,mappings,missing};
}

/** The resource mapping remains the evidence for where values come from.
 * Use the same confirmed work-owned rule once to explain why the fields are needed. */
export function localInputBehaviors(plan: Plan, work: Work) {
  const rules = new Map<string,{text:string; models:Map<string,string>}>();
  const covered = new Set<string>();
  for (const [field,rule] of Object.entries(work.resourceReview?.localInputs ?? {})) {
    const dot=field.indexOf('.');
    if(dot<1) continue;
    const entity=plan.po?.entities.find(e=>e.id===field.slice(0,dot));
    if(!entity || !allFields(entity).some(f=>f.code===field.slice(dot+1))) continue;
    const entry=plan.ledger?.find(e=>e.rule===rule && e.works?.includes(work.id));
    if(!entry?.now?.evidence?.length) continue;
    const result=entry.status==='add' || entry.status==='change' ? entry.change :
      entry.status==='same' && entry.keep ? entry.now.text : undefined;
    if(!specified(result)) continue;
    const behavior = rules.get(rule) ?? {text:result.trim(),models:new Map<string,string>()};
    behavior.models.set(entity.id,entity.name);
    rules.set(rule,behavior);
    covered.add(field);
  }
  // Keep a rule and its model links together, without repeating the rule across models.
  const groups = new Map<string,{models:Map<string,string>; rules:Map<string,string>}>();
  for (const [id,behavior] of rules) {
    const key = JSON.stringify([...behavior.models.keys()].sort());
    const group = groups.get(key) ?? {models:behavior.models,rules:new Map<string,string>()};
    group.rules.set(id,behavior.text);
    groups.set(key,group);
  }
  return {groups:[...groups.values()],covered,count:rules.size};
}

/** Audit the manifest against independent evidence. Unassigned work and empty lists cannot mean "none". */
export function checkWorkResources(plan: Plan, rules: SpecRule[], dir: string, warnings: PlanIssue[] = [], snapshots: ApiSnapshots = {}): PlanIssue[] {
  if (!plan.po) return [];
  const issues: PlanIssue[] = [];
  const resolved = resolveLedger(rules, plan.ledger ?? []).entries;
  const copies = plan.po.copy;
  const byApi = new Map(plan.apis.map((api) => [api.id, api]));
  const contracts = new Map(plan.apis.map(api => [api.id, contractFields(api,snapshots[api.id])]));
  for (const [i, work] of plan.works.entries()) {
    const review = work.resourceReview;
    const scope = workPoScope(plan, work);
    const ownRules = rules.filter((r) => resolved.get(r.id)?.works?.includes(work.id));
    const ownEntries = [...new Set(ownRules.map((rule) => resolved.get(rule.id)!))];
    const targetText = [work.summary, ...work.acceptance, ...ownEntries.map((entry) => entry.change ?? '')].join('\n');
    const visibleCopy =
      /(?:按鈕|標題|提示|文案|訊息)(?:文字|內容)?(?:改為|改成|顯示|為)\s*[「『“"][^」』”"\n]+[」』”"]/.test(targetText);
    const networkClaims = targetText.replace(
      /(?:不(?:需(?:要)?|會|須|必)?|無(?:須|需))(?:串接|呼叫|訂閱|接收)(?:既有|遠端|後端)?\s*(?:API|推播|網路請求)/gi,
      '',
    );
    const usesNetwork =
      /(?:向後端|向伺服器)(?:送出|發送|請求)|(?<!不)(?:串接|呼叫|訂閱|接收)(?:既有|遠端|後端)?\s*(?:API|推播|網路請求)/i.test(
        networkClaims,
      );
    const evidence = [
      work.summary,
      work.start,
      work.acceptance,
      work.keyPoints.map((x) => x.text),
      work.details?.blocks,
      ownRules.map((r) => r.text.replace(/((?:遮罩|色碼|顏色|背景色)\s*[：:]\s*)#[0-9]{6}(?![\w])/gu, '$1')),
      ownEntries.map((r) => [r.change, r.pseudo, r.note, r.now?.text]),
      scope.flows.map((f) => f.steps),
      scope.logic.map((l) => [l.steps, l.code]),
    ]
      .flat(Infinity)
      .map((x) => (typeof x === 'string' ? x : JSON.stringify(x)))
      .join('\n');
    // A shared screen can have both a network integration card and a layout-only card.
    // Model mappings identify required API usage. Only the contract can verify a field.
    const {inputs,ownedFields,mappings,missing} = workInputs(plan,work);
    const questions = review?.fieldQuestions ?? {};
    const locals = review?.localInputs ?? {};
    const at = 'works[' + i + '].resourceReview';
    for (const property of ['fieldQuestions','localInputs'] as const) {
      const value = review?.[property];
      if (value !== undefined && (!value || typeof value !== 'object' || Array.isArray(value)))
        issues.push({path:at+'.'+property,message:'資料欄位對照要填物件'});
    }
    for (const [field, id] of Object.entries(questions))
      if (!inputs.has(field) || !plan.questions.some(q => q.id === id) || field in locals)
        issues.push({path:at+'.fieldQuestions',message:work.id+' '+field+' 無法對應本卡資料與問題 '+id});
    for (const [field, rule] of Object.entries(locals))
      if (!inputs.has(field) || !ownRules.some(r => r.id === rule && resolved.get(rule)?.now?.evidence.length))
        issues.push({path:at+'.localInputs',message:work.id+' '+field+' 缺少本卡的本機取值規則與程式證據 '+rule});
    const offline = nonApiEntities(plan.po);
    for (const field of missing) {
      const [entityId, code] = field.split('.');
      if (offline.has(entityId)) continue;
      const entity = plan.po.entities.find(e => e.id === entityId);
      const name = entity && allFields(entity).find(f => f.code === code)?.name;
      warnings.push({path:at,code:'work-input-unverified',subject:work.id+':'+field,
        message:'資料來源待確認 · '+field+(name ? '（'+name+'）' : '')});
    }
    const apiRefs = [
      ...scope.flows.flatMap((f) => f.steps.flatMap((step) => step.apis ?? [])),
      ...mappings.filter((m) => ownedFields.has(m.field)).map((m) => m.api),
    ];
    const required = {
      translations: new Set(copies.filter(c => c.work === work.id).map(c => c.id)),
      apis: new Set(apiRefs),
    };
    for (const entry of ownEntries)
      for (const annotation of entry.annotations ?? [])
        for (const id of annotation.copyIds ?? []) required.translations.add(id);
    const words = new Set(evidence.split(/[^\w./{}-]+/));
    for (const copy of copies) {
      if (Object.values(copy.keys).some((key) => key && words.has(key))) required.translations.add(copy.id);
    }
    for (const mark of evidence.matchAll(/(?<![\w/#])#\d+(?![\w])/g)) required.apis.add(mark[0]);
    for (const key of evidence.matchAll(/\b(?:t|translate|i18n)\(\s*['"]([\w.-]+)['"]/g)) {
      const item = copies.find((c) => Object.values(c.keys).includes(key[1]));
      required.translations.add(item?.id ?? key[1]);
    }
    for (const api of plan.apis) {
      if (words.has(api.path)) required.apis.add(api.id);
    }
    for (const ref of evidence.matchAll(/\b(GET|POST|PUT|PATCH|DELETE|WS)\s+(\/[\w/{}.-]+)/g)) {
      const api = plan.apis.find((a) => a.method === ref[1] && a.path === ref[2]);
      required.apis.add(api?.id ?? ref[0]);
    }
    for (const kind of ['translations', 'apis'] as const) {
      const value = review?.[kind];
      const fail = (message: string) =>
        issues.push({
          path: `works[${i}].resourceReview.${kind}`,
          message: work.id + ' ' + labels[kind] + '：' + message,
        });
      if (!value) {
        fail('未審核，請列出使用項目或提供不適用的來源依據');
        continue;
      }
      if (!Array.isArray(value)) {
        if (typeof value !== 'object') {
          fail('須填寫項目清單或結構化的待確認與不適用資料');
          continue;
        }
        if (kind === 'apis' && 'pending' in value) {
          const q = plan.questions.find(q => q.id === value.question);
          if (value.pending !== true || !specified(value.reason) || !q?.blocks.includes(work.id))
            fail('待交 API 須寫明受影響的串接與本卡對應的待確認問題');
          if (required.apis.size) fail('已有明確 API 使用，請登記 ' + [...required.apis].join('、'));
          continue;
        }
        if ('pending' in value) {
          fail('翻譯須列出文案項目或提出不使用的來源');
          continue;
        }
        if (
          kind === 'translations' &&
          (visibleCopy || ownEntries.some((e) => e.kind === 'content' && ['change', 'add'].includes(e.status)))
        )
          fail('本卡有文案變動，須列出對應翻譯');
        else if (kind === 'apis' && usesNetwork && !required.apis.size) fail('本卡提到遠端請求或訂閱，須確認對應 API');
        else if (required[kind].size) fail('已有使用依據 ' + [...required[kind]].join('、') + '，不能標記不適用');
        else if (!omissionSource(value, kind, plan, work, ownRules, dir))
          fail('須提供理由，以及可在本卡已登記來源逐字核對的不適用原句');
        continue;
      }
      if (!value.length) {
        fail('空清單不能作為不適用依據');
        continue;
      }
      const listed = new Set<string>();
      for (const entry of value) {
        const id = typeof entry === 'string' ? entry : entry?.id;
        if (!text(id) || listed.has(id)) {
          fail('項目代號無效或重複');
          continue;
        }
        listed.add(id);
        if (kind === 'translations') {
          const c = copies.find((c) => c.id === id);
          if (typeof entry !== 'string' || !c) {
            fail('找不到文案 ' + id);
            continue;
          }
          if (!required.translations.has(id)) {
            const otherProof = review?.apis;
            const proofs = [
              ...(otherProof && !Array.isArray(otherProof) && !('pending' in otherProof) ? [otherProof] : []),
              ...ownRules.map(r => ({source:r.doc,quote:r.text,reason:r.text})),
            ];
            const absence = proofs.find(p => omissionSource(p, 'translations', plan, work, ownRules, dir));
            if (absence) fail(`${id} 與 ${absence.source} 的本卡原文矛盾「${absence.quote}」`);
            else warnings.push({path:`works[${i}].resourceReview.translations`,code:'copy-owner-unverified',
              subject:work.id+':'+id,message:`未驗證 ${id} · ${work.id} 未提供此 key 的使用依據，登記卡為 ${c.work}`});
          }
          if (!specified(c.when) || (c.after !== null && !specified(c.after))) fail(id + ' 缺少顯示時機或實際文案');
          for (const port of work.ports ?? []) {
            if (!c.change[port] || (c.keyStatus === 'ready' && !text(c.keys[port])))
              fail(id + ' 缺少 ' + port + ' 的變動或 key');
          }
        } else {
          const api = byApi.get(id);
          if (!api?.method || !text(api.path)) fail('找不到有 method 與路徑的 API ' + id);
          if (
            !entry ||
            typeof entry === 'string' ||
            !specified(entry.use) ||
            !Array.isArray(entry.fields) ||
            !entry.fields.length ||
            !entry.fields.every(specified)
          )
            fail(id + ' 缺少本卡用途或契約欄位');
          else if (api) {
            const mapped = mappings.filter(m => m.api === id);
            const lookup = contracts.get(id)!;
            const snapshot = snapshots[id];
            const reason = snapshot && snapshot.spec === api.spec && snapshot.sourceVersion.trim()
              ? `快照 ${snapshot.sourceVersion} 無法確認此端點與方向的欄位` : '缺少相符的契約快照';
            for (const field of entry.fields) {
              const state = lookup(field);
              if (state === 'absent') {
                fail(`${id} 欄位 ${field} 與快照 ${snapshot.sourceVersion} 的封閉契約矛盾`);
                continue;
              }
              if (state === 'present') continue;
              warnings.push({path:`works[${i}].resourceReview.apis`,code:'api-field-unverified',
                subject:`${work.id}:${id}:${field}`, message:`未驗證 ${id} ${field} · ${work.id}，${reason}`});
            }
            for (const m of mapped.filter(m => ownedFields.has(m.field))) {
              if (!entry.fields.includes(m.path)) fail(`${id} 遺漏 ${m.field} 對應的必要欄位 ${m.path}（列出 ${entry.fields.join('、')}）`);
            }
          }
        }
      }
      for (const id of required[kind]) if (!listed.has(id)) fail('遺漏已被引用的項目 ' + id);
    }
  }
  return issues;
}
