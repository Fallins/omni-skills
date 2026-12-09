import { copyPortState, COPY_DECISION_LABEL } from './plan-copy-state.ts';
import { reportStatus } from './plan-report-ui.ts';
import { reviewVersion } from './plan-po-review.ts';
import type { LedgerEntry, Plan, Work } from './plan-schema.ts';
import { COPY_CHANGE_LABEL, PORT_LABEL, type PoCopy } from './plan-po.ts';
import { escapeUi as esc, expandPanel, link, READER_LABELS, secondaryAction, workTable } from './plan-ui.ts';

const annotationLabels = { done: '已確認規則', suggest: '建議做法', open: '待確認' };
const copyAnchor = (id: string, work?: Work) => work ? 'work-' + work.id + '-' + id : 'po-' + id;
const copyLink = (item: PoCopy, href: string, prefix = '') =>
  link(href + '#' + copyAnchor(item.id), esc(prefix + item.id), { class: 'copy-id', title: item.name });
const wording = (item: PoCopy) => item.after === null ? '文案待確認' : esc(item.after).replace(/\n/g, '<br>');

export function workCopies(plan: Plan, work: Work): PoCopy[] {
  const list = plan.po?.copy ?? [];
  const ids = work.resourceReview?.translations;
  if (!Array.isArray(ids)) return list.filter(item => item.work === work.id ||
    (reviewVersion(plan) && (plan.ledger ?? []).some(entry => entry.works?.includes(work.id) &&
      entry.annotations?.some(annotation => annotation.copyIds?.includes(item.id)))));
  return ids.flatMap(id => list.find(item => item.id === id) ?? []);
}

function usageTimes(plan: Plan, work: Work, id: string): string[] {
  const times = new Set<string>();
  for (const entry of plan.ledger ?? []) {
    if (!entry.works?.includes(work.id)) continue;
    for (const a of entry.annotations ?? [])
      if (a.when && a.copyIds?.includes(id)) times.add(a.when);
  }
  return [...times];
}

/** Both document formats use the same cells, copy IDs and targets. */
export function copyRows(plan: Plan, items: PoCopy[], kind: 'main' | 'reuse', options: {
  work?: Work;
  href?: string;
  warning?: (id: string) => string;
  refText?: (text: string) => string;
} = {}): string {
  const { work, href = '', warning, refText } = options;
  const ports = work?.ports ?? plan.po!.ports;
  const headers = [work ? '用途與時機' : '用途', '顯示文案', ...(work ? [] : ['關聯工作卡與時機']),
    ...ports.map(port => PORT_LABEL[port] + ' 翻譯 key')];
  const rows = items.map(item => {
    const name = '<b>' + esc(item.name) + '</b> ' + (reviewVersion(plan) ? link(href + '#po-' + item.id, esc(item.id) + ' ' + wording(item), {class:'copy-id'}) : copyLink(item, href));
    const when = (owner: Work) => {
      const times = usageTimes(plan, owner, item.id);
      if (!times.length && item.when) times.push(item.when);
      return times.map(t => esc(refText ? refText(t) : t)).join('<br>') || '時機待確認';
    };
    const screen = plan.po!.screens.find(s => s.id === item.screen);
    const context = work ? when(work) : esc(screen?.name ?? item.screen);
    const note = !work && item.note ? '<small>' + esc(item.note) + '</small>' : '';
    const original = item.before !== undefined && item.before !== item.after
      ? '<small>改前　' + esc(item.before) + '</small>改後　' : '';
    const related = work ? [] : [plan.works.filter(owner =>
      owner.id === item.work || (Array.isArray(owner.resourceReview?.translations) &&
        owner.resourceReview.translations.includes(item.id))
    ).map(owner => link(href + '#' + copyAnchor(item.id, owner), esc(owner.id + ' ' + owner.name)) +
      '<small>' + when(owner) + '</small>').join('')];
    const keys = ports.map(port => {
      const state = copyPortState(item,port);
      const key = state.adopted;
      const label = COPY_CHANGE_LABEL[item.change[port]!] ?? '待確認';
      const pending = !key || (item.keyStatus === 'pending' && plan.po!.ports.every(p => item.keys[p]));
      return esc(label) + (key ? '<div><code>' + esc(key) + '</code></div>' : '') +
        (pending ? '<small>key 待確認</small>' : '') +
        (reviewVersion(plan) && work && state.review ? '<div><small>PM 決定　</small>' +
          reportStatus(COPY_DECISION_LABEL[state.decision],state.decision === 'pending' ? 'pending' : 'info','regular') +
          (state.keyState !== 'not-applicable' ? '<div><small>新 key　</small>' +
            (state.newKey ? '<code>'+esc(state.newKey)+'</code>' : reportStatus('待提供','pending','regular')) + '</div>' : '') + '</div>' : '');

    });
    return [name + '<small>' + context + '</small>' + note + (warning?.(item.id) ?? ''),
      original + wording(item), ...related, ...keys];
  });
  return workTable(READER_LABELS.workCopy, headers, rows, {
    className: work ? 'work-table' : 'work-table copy',
    rowAttrs: index => ({ id: copyAnchor(items[index].id, work), 'data-copy-kind': kind }),
  });
}

/** Only explicit references resolve against the current plan. Plain notes stay literal. */
export function ruleAnnotations(plan: Plan, entry: LedgerEntry, href = '', interactiveRow?: string): string {
  return (entry.annotations ?? []).map((a, index) => {
    const items = (a.copyIds ?? []).map(id => {
      const item = plan.po?.copy.find(c => c.id === id);
      if (!item) throw new Error(entry.rule + ' 本版 po.copy 找不到 ' + id);
      return item;
    });
    const label = '<b>' + annotationLabels[a.mark] + '</b>';
    const quote = (c: PoCopy) => (c.after === null ? '〔文案待確認〕' : '「' + wording(c) + '」') +
      ' <span class="annotation-link">· ' + (reviewVersion(plan)
        ? link(href + '#po-' + c.id, esc(c.id) + ' ' + wording(c), { class: 'copy-id' })
        : copyLink(c, href, '文案 ')) + '</span>';
    let text = esc(a.text);
    if (a.ruleRef) {
      const { id, title, suffix } = a.ruleRef;
      text += link(href + '#rule-' + id, esc('〈' + id + '｜' + title + '〉'),
        { 'data-rule-ref': id, 'data-rule-source': entry.rule }) + esc(suffix ?? '');
    }
    let content = '<div class="annotation-text">' + text + '</div>';
    if (items.length > 3) {
      const list = '<ul>' + items.map(item =>
        '<li>' + (item.name === item.after ? '' : esc(item.name) + ' ') +
        quote(item) + '</li>').join('') + '</ul>';
      const panel = 'copies-' + interactiveRow + '-' + index;
      content += interactiveRow
        ? secondaryAction(panel, '查看 ' + items.length + ' 筆' + (a.label ?? '') + '文案') + expandPanel(panel, list)
        : list;
    } else if (items.length) {
      content += items.map(item =>
        '\n<div class="annotation-copy">' + esc(a.label ?? '') + quote(item) + '</div>').join('');
    }
    return '<div class="rule-annotation">' + label + '<div class="annotation-body">' + content + '</div></div>';
  }).join('\n');
}
