/** HTML bodies passed to these components are rendered fragments. Labels, ids and attributes are plain text. */
export const workApiSummary = (state: number | 'pending' | 'absent') =>
  state === 'pending' ? '（契約待提供）' : state === 'absent' ? '（不適用）' : '（'+state+' 筆）';

export const READER_LABELS = {
  status: {
    add: ['新增', '＋', '要動手', 'act'],
    change: ['調整', '✎', '要動手', 'act'],
    remove: ['移除', '−', '要動手', 'act'],
    question: ['待確認', '?', '卡住', 'ask'],
    same: ['已符合', '✓', '不用動手', 'ok'],
    visual: ['依設計稿', '◐', '不用動手', 'note'],
    info: ['說明', 'i', '不用動手', 'note'],
    'other-port': ['另一端實作', '⇄', '不在本書', 'note'],
  },
  workCopy: '文案與翻譯',
  copyReuse: '沿用原 key',
  copyAllReuse: '全部沿用',
  workApi: 'API',
  updated: '本次更新',
  changeKinds: { added: '本次新增', changed: '本次修改', media: '本次換圖', removed: '本次刪除' },
  previousQuote: '舊原文',
  previousDecision: '原結論',
  affectedCards: '受影響的工作卡',
  revision: '本版變更',
  compare: '原文對照',
  now: '現在',
  target: '改成',
  card: '工作卡',
  quote: '規格原句',
  pseudo: '虛擬碼',
  evidence: '程式證據',
  reference: '引用原文',
  checked: '已核對',
  end: '本組結束',
  next: '繼續核對',
  close: '關閉',
  collapse: '收合',
  empty: '沒有符合的項目',
} as const;
export type ChangeKind = keyof typeof READER_LABELS.changeKinds;
export const RULE_COLUMNS = {
  current: [READER_LABELS.quote, READER_LABELS.now, READER_LABELS.target, READER_LABELS.card],
  removed: [READER_LABELS.previousQuote, READER_LABELS.previousDecision, READER_LABELS.affectedCards],
} as const;
type Status = keyof typeof READER_LABELS.status;
export const UI_TOKENS = {
  'po-copy-ink': '#223545',
  'po-copy-caption': '#4b6373',
  'po-copy-label': '#526b7d',
  'po-copy-head': '#eff4f8',
  'po-copy-anchor': '#225e85',
  'po-copy-status': '#fbf0d9',
  'po-model-code-ink': '#f0f5fc',
  'po-visual-ink': '#233549',
  'po-visual-muted': '#4d677b',
  'po-visual-line': '#d8e4ed',
  'po-visual-model': '#eef5fd',
  'po-visual-head': '#edf3f8',
  'po-visual-component': '#edf7f1',
  'po-visual-code': '#162a3e',
  'po-visual-warn': '#fcf6eb',
  'po-visual-code-label': '#dce9f5',
  'po-visual-code-word': '#9fcdfb',
  'po-visual-code-string': '#bbebd5',
  'po-visual-code-comment': '#aabfd2',
  'po-visual-shot': '#f3f7fa',
  'po-visual-panel': '#f6f9fc',
  'po-visual-section': '#385a76',
  'po-visual-link-text': '#285887',
  'po-visual-info': '#e6f0fa',
  'po-visual-warn-badge': '#fbefda',
  'po-visual-warn-ink': '#76551e',
  'po-visual-warn-line': '#e6d0a9',
  'po-visual-warn-stripe': '#b38647',
  'po-visual-model-line': '#c8dcf0',
  'po-visual-component-line': '#cfe1d7',
  'po-visual-mono': '#214c72',
  'po-visual-arrow': '#5079a1',
  'po-visual-thead-ink': '#38596b',
  'po-visual-row-line': '#e3ebf1',
  'po-visual-hover': '#f8fbfe',
  'po-visual-id': '#456b85',
  'po-visual-key': '#214e72',
  'po-report-model-title-size': 'clamp(26px,4vw,36px)',
  'po-report-copy-title-size': 'clamp(26px,4vw,34px)',
  ink: '#1f2328',
  muted: '#5b636e',
  link: '#0b63c7',
  line: '#d8dde3',
  soft: '#f5f7f9',
  paper: '#fff',
  act: '#b35900',
  ok: '#1a7f5a',
  note: 'var(--muted)',
  ask: '#8250df',
  accent: 'var(--ok)',
  tint: 'color-mix(in srgb,var(--ok) 6%,var(--paper))',
  'code-surface': 'color-mix(in srgb,var(--ok) 36%,var(--ink))',
  // 分批流程圖（莫蘭迪色系）：第 1–5 批的批次色，與依賴高亮色
  'stage-1': '#8d9eae',
  'stage-2': '#9cab95',
  'stage-3': '#bba08e',
  'stage-4': '#a79db3',
  'stage-5': '#c0ae8c',
  'flow-up': '#5f7d8e',
  'flow-down': '#a8735f',
  'flow-me': '#6b6660',
  'flow-gold': '#a38a5c',
  'flow-chip': '#c9c2b8',
  warn: 'var(--act)',
  open: 'var(--ask)',
  nav: '280px',
  page: '22px',
  section: '18px',
  group: '15px',
  body: '14px',
  small: '12px',
  normal: '400',
  medium: '600',
  bold: '700',
  leading: '1.7',
  s1: '4px',
  s2: '8px',
  s3: '12px',
  s4: '16px',
  s6: '24px',
  s8: '32px',
  columns: '34% 22% 26% 18%',
  thumb: '160px',
  stripe: '3px',
  hairline: '1px',
  content: '1120px',
  dialog: '880px',
  help: '480px',
} as const;
export const tokenCss =
  ':root{' +
  Object.entries(UI_TOKENS)
    .map(([k, v]) => '--' + k + ':' + v)
    .join(';') +
  '}';
export const uiCss = `
a[href][target="_blank"]::after{content:' ↗'}
[data-ui]{font:inherit;cursor:pointer}
button[data-ui="secondary"],button[data-ui="dialog-tool"],button[data-ui="continue"],button[data-ui="dialog-close"]{padding:var(--s1);border:0;background:transparent;color:var(--muted);font-size:var(--small);font-weight:var(--normal)}
button[data-ui="secondary"]::after{content:' ▸'}button[data-ui="secondary"][aria-expanded=true]::after{content:' ▾'}
.ui-update-count{font-size:var(--small);font-weight:var(--medium);color:var(--act);margin-inline:var(--s1)}
.ui-update{display:inline-block;white-space:nowrap;vertical-align:baseline;margin-inline-end:var(--s1);padding-inline:var(--s1);border:var(--hairline) solid var(--muted);border-radius:var(--s1);background:var(--soft);color:var(--ink);font-size:var(--small);font-weight:var(--medium)}
.ui-status{display:inline-block;font-size:var(--small);font-weight:var(--medium);margin-inline-end:var(--s1)}
.ui-act{color:var(--act)}.ui-ok{color:var(--ok)}.ui-note{color:var(--note)}.ui-ask{color:var(--ask)}
.ui-panel,.ui-fold-body{padding:var(--s3);margin-block:var(--s2);border-inline-start:var(--stripe) solid var(--line);background:var(--soft)}
.ui-panel[hidden]{display:none}.ui-end{border-block-end:var(--hairline) solid var(--line);color:var(--muted);font-size:var(--small)}
.ui-row-tools{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--s1) var(--s2)}
.ui-dialog{max-inline-size:min(90vw,var(--content));max-block-size:85vh;overflow:auto;color:var(--ink);background:var(--paper);border:var(--hairline) solid var(--line);border-radius:var(--s3);padding:var(--s6);box-shadow:0 var(--s2) var(--s8) color-mix(in srgb,var(--ink) 20%,transparent)}
.ui-dialog>header{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--s4);margin-block-end:var(--s3)}
.ui-dialog>header>div{min-width:0;font-size:var(--group);font-weight:var(--medium);line-height:var(--leading)}
.ui-dialog header [data-ui="dialog-close"]{display:inline-flex;align-items:center;justify-content:center;flex:none;inline-size:var(--s8);block-size:var(--s8);margin-inline-start:auto;padding:0;border-radius:50%;background:var(--soft);font-size:var(--section);line-height:1}
.ui-dialog header [data-ui="dialog-close"]:hover{color:var(--ink);background:var(--line)}
.ui-dialog header [data-ui="dialog-close"]:focus-visible{outline:calc(var(--hairline)*2) solid var(--link);outline-offset:var(--s1)}
.ui-dialog.ui-help-dialog{width:min(var(--help),calc(100vw - var(--s8)));text-align:left;white-space:normal}
.ui-help-dialog .ui-help-body{font-size:var(--body);line-height:var(--leading);overflow-wrap:anywhere}
.ui-help-dialog .ui-help-body p:first-child{margin-block-start:0}.ui-help-dialog .ui-help-body p:last-child{margin-block-end:0}
.ui-dialog::backdrop{background:color-mix(in srgb,var(--ink) 25%,transparent)}
[data-ui="help"]{border-radius:50%;color:var(--muted);background:var(--soft);border:var(--hairline) solid var(--line)}
[role="group"] [data-ui="filter"][aria-pressed=true]{background:var(--ink);color:var(--paper)}
.rule-summary{grid-template-columns:var(--columns);gap:0}.rule-summary>span{padding-inline-end:var(--s2)}
.rule-summary [data-column]{font-weight:var(--normal);color:var(--ink)}.rule-summary .ui-none{color:var(--muted)}
.card-rule-line{display:block;margin-block:var(--s3)}.review-media .shot{max-width:100%}.review-media .shot img{max-width:100%;height:var(--thumb);object-fit:contain;object-position:top left}
.ui-group-title{font-size:var(--group);font-weight:var(--medium);background:var(--soft);cursor:pointer}
[data-ui="thumbnail"] img{height:var(--thumb);object-fit:contain;object-position:top left}
.rule-summary [data-column="改成"],.work-changes-table [data-change="target"]{background:var(--tint)}
.review-changes .column-titles,.work-changes-table thead{background:var(--soft);color:var(--muted)}
.rule-summary>span{padding:var(--s2) var(--s3)}
.work-card-v6 .card-panels>.ui-panel:not([hidden]),.rule-row>.ui-panel:not([hidden]){border-inline-start:var(--stripe) solid var(--line)}
.ui-panel pre{padding:var(--s3);background:var(--code-surface);color:var(--paper);border-radius:var(--s2);white-space:pre-wrap;overflow-wrap:anywhere}
.ui-panel pre code{background:transparent;color:inherit}
.ui-panel pre .code-token{color:color-mix(in srgb,var(--ok) 28%,var(--paper))}
@media(max-width:800px){.rule-summary{grid-template-columns:1fr}}
`;
export const escapeUi = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
type Attrs = Record<string, string>;
const attrs = (values: Attrs) =>
  Object.entries(values)
    .map(([k, v]) => ' ' + k + '="' + escapeUi(v) + '"')
    .join('');
function button(ui: string, content: string, values: Attrs): string {
  return '<button type="button"' + attrs({ ...values, 'data-ui': ui }) + '>' + content + '</button>';
}
export function updateMark(kind: ChangeKind): string {
  return '<span class="ui-update" data-update-mark="' + kind + '">' + READER_LABELS.changeKinds[kind] + '</span>';
}
export function updateCount(count: number): string {
  return '<span class="ui-update-count">' + READER_LABELS.updated + ' ' + count + ' 條</span>';
}
export function statusMark(status: Status): string {
  const [label, sign, , tone] = READER_LABELS.status[status];
  return (
    '<span class="ui-status ui-' +
    tone +
    '" data-status="' +
    status +
    '"><span aria-hidden="true">' +
    sign +
    '</span> ' +
    label +
    '</span>'
  );
}
export function highlightPseudo(source: string): string {
  const tokens = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:if|else|return|const|let|true|false|null)\b)/g;
  return source.split(tokens).map((part,i) => i % 2 ? '<span class="code-token">'+escapeUi(part)+'</span>' : escapeUi(part)).join('');
}

export function secondaryAction(id: string, label: string, props: Attrs = {}): string {
  return button('secondary', escapeUi(label), {
    class: 'ui-secondary',
    'aria-controls': id,
    'aria-expanded': 'false',
    ...props,
  });
}
export function expandPanel(id: string, body: string, print = false): string {
  return (
    '<div class="ui-panel" id="' +
    escapeUi(id) +
    '"' +
    (print ? '' : ' hidden') +
    '>' +
    body +
    (print
      ? ''
      : button('secondary', READER_LABELS.collapse, {
          'data-collapse': '',
          'aria-controls': id,
          'aria-expanded': 'true',
        })) +
    '</div>'
  );
}
export function workTable(
  title: string, headers: string[], rows: string[][],
  options: { className?: string; rowAttrs?: (i: number) => Attrs } = {},
): string {
  const heading = headers.map(h => '<th scope="col">' + escapeUi(h) + '</th>').join('');
  const body = rows.map((cells, n) =>
    '<tr' + attrs(options.rowAttrs?.(n) ?? {}) + '>' +
    cells.map((cell, i) => '<td data-label="' + escapeUi(headers[i]) + '">' + cell + '</td>').join('') + '</tr>'
  ).join('');
  return '<table' + attrs({ class: options.className ?? 'work-table', 'aria-label': title }) +
    '><thead><tr>' + heading + '</tr></thead><tbody>' + body + '</tbody></table>';
}

export function copyReferenceTitle(count: number, wholeWork = false): string {
  const label = wholeWork ? READER_LABELS.workCopy + ' · ' + READER_LABELS.copyAllReuse : READER_LABELS.copyReuse;
  return label + '（' + count + ' 筆）';
}

export function foldGroup(title: string, body: string, open = false, props: Attrs = {},
  options: { meta?: string; kicker?: string; compact?: boolean } = {}): string {
  return (
    '<details' +
    attrs(props) +
    (open ? ' open' : '') +
    '><summary>' +
    (options.kicker ? '<span class="ui-fold-kicker">' + escapeUi(options.kicker) + '</span>' : '') +
    escapeUi(title) +
    (options.meta ? '<span class="ui-fold-meta">' + escapeUi(options.meta) + '</span>' : '') +
    '</summary><div class="ui-fold-body">' +
    body +
    (options.compact ? '' : '<div class="ui-end">' + READER_LABELS.end + '</div>') +
    '</div></details>'
  );
}
export function groupHeader(title: string, stats: string, id: string, key: string, print: boolean, original = '', parentTitles: string[] = []): string {
  const context = parentTitles.length && !print
    ? '<span class="group-context" hidden>' + escapeUi(parentTitles.join(' › ')) + '</span>'
    : '';
  const check = print
    ? ''
    : '<label><input type="checkbox" class="sm-done"' +
      attrs({ 'data-key': key }) +
      '>' +
      READER_LABELS.checked +
      '</label>';
  return (
    '<div class="review-heading"' + (parentTitles.length ? ' style="--source-depth:' + parentTitles.length + '"' : '') +
    (original ? ' data-original' : '') + '>' + context + '<details open><summary class="rule-group ui-group-title"' +
    attrs({
      'data-rule-group': id,
      'data-group-title': title,
      'aria-controls': id + '-body',
      'aria-expanded': 'true',
    }) +
    '><span class="group-line"><span class="sm-title">' +
    escapeUi(title) +
    '</span></span><small>（' +
    escapeUi(stats) +
    '）</small></summary></details>' +
    original + check +
    '</div>'
  );
}
export function link(href: string, content: string, props: Attrs = {}): string {
  if (!href || /^(?!https?:)[a-z][\w+.-]*:|^[\s\\]*\/\//i.test(href.trim())) return content;
  const external = /^https?:/i.test(href);
  return (
    '<a' +
    attrs({ href, ...props, ...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {}) }) +
    '>' +
    content +
    '</a>'
  );
}
export function deadLink(label: string, href: string, status: string): string {
  return (
    '<span title="' +
    escapeUi(href) +
    '">' +
    escapeUi(label) +
    ' <small class="ui-note">' +
    escapeUi(status) +
    '</small></span>'
  );
}
export function dialog(id: string, titleHtml: string, body: string, props: Attrs = {}, closeProps: Attrs = {}): string {
  return (
    '<dialog' +
    attrs({ id, class: 'ui-dialog', 'aria-labelledby': id + '-heading', ...props }) +
    '><header><div id="' +
    escapeUi(id) +
    '-heading">' +
    titleHtml +
    '</div>' +
    button('dialog-close', '×', { 'aria-label': READER_LABELS.close, ...closeProps }) +
    '</header>' +
    body +
    '</dialog>'
  );
}
export function diagramHelp(id: string, body: string) {
  const label = '分批流程圖的讀法';
  const trigger = button('help', '<span aria-hidden="true">i</span>', {
    class:'field-help', 'aria-label':label, 'aria-controls':id, 'aria-haspopup':'dialog', 'aria-expanded':'false'
  });
  return { trigger, content: dialog(id, label, '<div class="ui-help-body">' + body + '</div>', {class:'ui-dialog ui-help-dialog'}) };
}
export function helpButton(id: string, label: string, body: string, print: boolean): string {
  if (print) return '<div class="field-guide">' + escapeUi(label) + body + '</div>';
  return (
    button('help', '!', { class: 'field-help', 'aria-label': label, 'aria-controls': id, 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }) +
    dialog(id, escapeUi(label), '<div class="ui-help-body">' + body + '</div>', { class: 'ui-dialog ui-help-dialog' })
  );
}
export function thumbnail(index: number, img: string, label: string): string {
  return button('thumbnail', '<span class="dev">' + escapeUi(label) + '</span>' + img, {
    class: 'shot',
    'data-i': String(index),
  });
}
export function filterButton(label: string, count: number, selected: boolean, props: Attrs): string {
  return button('filter', escapeUi(label) + '（' + count + '）', { ...props, 'aria-pressed': String(selected) });
}
export function continueButton(id: string, title: string): string {
  return button('continue', READER_LABELS.next + '：' + escapeUi(title) + ' →', { 'aria-controls': id });
}
export function dialogTool(id: string, label: string, props: Attrs): string {
  return button('dialog-tool', escapeUi(label), { ...props, 'aria-controls': id });
}
type RowLayout = keyof typeof RULE_COLUMNS;
export function ruleColumnHead(layout: RowLayout): string {
  return '<div class="rule-summary column-titles">' + RULE_COLUMNS[layout].map(label => '<span>' + label + '</span>').join('') + '</div>';
}
export function ruleRow(layout: 'current', source: string, now: string, target: string, work: string): string;
export function ruleRow(layout: 'removed', source: string, decision: string, work: string): string;
export function ruleRow(layout: RowLayout, ...cells: string[]): string {
  return '<div class="rule-summary">' + RULE_COLUMNS[layout].map((label, i) =>
    '<span data-column="' + label + '">' + cells[i] + '</span>').join('') + '</div>';
}
export function changeLine(now: string, target: string): string {
  return '<div class="change-line"><div data-change="now">' + READER_LABELS.now + '：<span>' + now +
    '</span></div><div data-change="target">' + READER_LABELS.target + '：<span>' + target + '</span></div></div>';
}

export function blockerList(questions: string[], note: string): string {
  const list = questions.length ? '<ul>' + questions.map(item => '<li>' + item + '</li>').join('') + '</ul>' : '';
  return list + (note ? '<p>' + note + '</p>' : '') || '無';
}
/** Serialized into the standalone reader. No imports or application state. */
export function bindUi(): void {
  const openers = new WeakMap<HTMLDialogElement, HTMLElement>();
  document.addEventListener('click', (event) => {
    const control = (event.target as Element).closest<HTMLButtonElement>('button[data-ui]');
    if (!control) return;
    const target = document.getElementById(control.getAttribute('aria-controls') ?? '');
    if (control.dataset.ui === 'dialog-close') control.closest('dialog')?.close();
    else if (target instanceof HTMLDialogElement && !control.hasAttribute('data-api')) {
      openers.set(target, control);
      control.setAttribute('aria-expanded', 'true');
      target.showModal();
    } else if (target && control.dataset.ui === 'secondary') {
      target.hidden = !target.hidden;
      const trigger = Array.from(
        document.querySelectorAll<HTMLButtonElement>('[data-ui="secondary"][aria-controls]'),
      ).find((b) => b !== control && !b.hasAttribute('data-collapse') && b.getAttribute('aria-controls') === target.id);
      (trigger ?? control).setAttribute('aria-expanded', String(!target.hidden));
      if (target.hidden) {
        for (const child of target.querySelectorAll<HTMLButtonElement>('[data-ui="secondary"][aria-expanded="true"]:not([data-collapse])')) {
          const panel = document.getElementById(child.getAttribute('aria-controls') ?? '');
          if (panel?.classList.contains('ui-panel')) { panel.hidden = true; child.setAttribute('aria-expanded','false'); }
        }
        trigger?.focus({ preventScroll: true });
      }
    }
  });
  document.addEventListener(
    'close',
    (event) => {
      if (!(event.target instanceof HTMLDialogElement)) return;
      const trigger = openers.get(event.target);
      trigger?.setAttribute('aria-expanded', 'false');
      trigger?.focus({ preventScroll: true });
    },
    true,
  );
}
