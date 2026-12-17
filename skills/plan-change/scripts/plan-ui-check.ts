import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { copyReferenceTitle, workApiSummary, READER_LABELS, RULE_COLUMNS, UI_TOKENS } from './plan-ui.ts';

export type UiIssue = { rule: string; page: string; selector: string; text: string };
import {elements, contents, type Element} from './plan-html-tree.ts';
function closest(n: Element | undefined, match: (el: Element) => boolean): Element | undefined {
  while (n) {
    if (match(n)) return n;
    n = n.parent;
  }
}
const has = (n: Element, k: string) => Object.hasOwn(n.attrs, k);
const cls = (n: Element, c: string) => (n.attrs.class ?? '').split(/\s+/).includes(c);
const inFullList = (el: Element) => el.tag === 'dialog' && !!el.attrs.id?.startsWith('card-list-');
const inDialog = (n: Element) => n.tag === 'dialog' || n.attrs.role === 'dialog' || has(n, 'popover');
const row = (n: Element) => has(n, 'data-ui-row') || n.tag === 'tr' || n.tag === 'article' || cls(n, 'card-rule-line');
const openBlocks: Record<string, readonly string[]> = {
  home: ['all'],
  decisions: ['counts', 'questions', 'scope', 'settled', 'critical'],
  overview: ['overview', 'batches'],
  'spec-map': ['progress', 'filter', 'continue'],
  work: [
    'name',
    'summary',
    'stars',
    'owner',
    'start',
    'dependencies',
    'blocked',
    'changes',
    'keep',
    'design',
    'acceptance',
    'risk',
  ],
  shared: ['content'],
};
const machine: Record<string, RegExp> = {
  'raw-markup': /\]\(|\\[\[\]*_()\\]|\*\*/,
  'encoded-text': /%[\da-f]{2}/i,
  'raw-url': /(?=[^\s<>]{40})https?:\/\/[^\s<>]+/i,
  uuid: /\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/i,
  'internal-word': new RegExp('(?<![\\w-])(?:' + Object.keys(READER_LABELS.status).join('|') + '|ledger)(?![\\w-])'),
};
function selector(n: Element): string {
  const path: string[] = [];
  while (n.parent) {
    if (n.attrs.id) {
      path.unshift('[id="' + n.attrs.id.replace(/["\\]/g, '\\$&') + '"]');
      break;
    }
    path.unshift(n.tag + ':nth-child(' + n.index + ')');
    n = n.parent;
  }
  return path.join(' > ');
}
export function uiCheck(html: string, options: {print?: boolean} = {}): UiIssue[] {
  const nodes = elements(html),
    ids = new Map<string, Element[]>(),
    issues: UiIssue[] = [];
  const pages = new Map<Element, string>();
  // template 內是原樣嵌入的另一份文件（分組頁），不算計畫書的頁面、id 與樣式。
  const embedded = (n: Element) => !!closest(n.parent, (p) => p.tag === 'template');
  for (const n of nodes) {
    if (embedded(n)) continue;
    if (has(n, 'data-page') || cls(n, 'page')) pages.set(n, n.attrs.id || n.attrs['data-page']);
    if (n.attrs.id) {
      const list = ids.get(n.attrs.id) ?? [];
      list.push(n);
      ids.set(n.attrs.id, list);
    }
  }
  const canonical = nodes.filter(n => has(n, 'data-canonical-source-order'))
    .flatMap(n => n.attrs['data-canonical-source-order'].split(' ').filter(Boolean));
  const sourceRanks = new Map(canonical.map((id, index) => [id, index]));
  function fail(rule: string, n: Element, text: string, location?: string) {
    const page = closest(n, (p) => pages.has(p));
    issues.push({
      rule,
      page: page ? pages.get(page)! : 'document',
      selector: location ?? selector(n),
      text: text.replace(/\s+/g, ' ').trim().slice(0, 180),
    });
  }
  const marksByRow = new Map<Element, Element[]>();
  const groupsBySection = new Map<Element, Element[]>();
  const counts = {added:0, changed:0, removed:0};
  for (const n of nodes) {
    if (has(n, 'data-update-mark') || cls(n, 'ui-update')) {
      const kind = n.attrs['data-update-mark'] as keyof typeof READER_LABELS.changeKinds;
      if (!Object.hasOwn(READER_LABELS.changeKinds, kind) || contents(n) !== READER_LABELS.changeKinds[kind] ||
          !cls(n, 'ui-update') || cls(n, 'ui-status')) fail('update-label', n, contents(n));
      const rule = closest(n, el => has(el, 'data-rule-id'));
      if (rule) {
        const marks = marksByRow.get(rule) ?? [];
        marks.push(n);
        marksByRow.set(rule, marks);
      }
    }
    if (has(n, 'data-rule-group')) {
      const section = closest(n, el => has(el, 'data-rule-section'));
      if (section) {
        const groups = groupsBySection.get(section) ?? [];
        groups.push(n);
        groupsBySection.set(section, groups);
      }
    }
  }
  const genericGroup = /^本節規則(?:\s+\d+)?$/u;
  for (const groups of groupsBySection.values()) {
    if (groups.length === 1 && genericGroup.test(groups[0].attrs['data-group-title'] ?? contents(groups[0])))
      fail('redundant-group', groups[0], '只有一組，請直接在節標題核對');
  }
  const map = nodes.find(n => has(n, 'data-ledger-map'));
  for (const n of nodes) {
    if (n.attrs['data-ui'] === 'continue' && /繼續核對[：:]\s*本節規則(?:\s+\d+)?\s*→/.test(contents(n)))
      fail('continue-name', n, contents(n));
    if (has(n, 'data-removed')) {
      const head = n.children.find(c => cls(c, 'column-titles'));
      if (head?.children.map(contents).join('|') !== RULE_COLUMNS.removed.join('|'))
        fail('removed-row', n, '缺少刪除清單欄名');
    }
    if (!has(n, 'data-rule-id')) continue;
    const marks = marksByRow.get(n) ?? [];
    const updated = (n.attrs['data-rule-filters'] ?? '').split(' ').includes('updated');
    const kind = marks[0]?.attrs['data-update-mark'];
    if (marks.length !== Number(updated)) fail('update-label', n, '篩選與列標記不一致');
    if (kind === 'added' || kind === 'removed') counts[kind]++;
    else if (kind === 'changed' || kind === 'media') counts.changed++;
    if (closest(n, el => has(el, 'data-removed'))) {
      const columns = n.children.find(c => cls(c, 'rule-summary'))?.children;
      if (kind !== 'removed' || !cls(n, 'rule-row') || !has(n,'data-ui-row') ||
          columns?.map(c => c.attrs['data-column']).join('|') !== RULE_COLUMNS.removed.join('|') ||
          columns.some(c => !contents(c))) fail('removed-row', n, '刪除列須含舊原文、原結論和受影響的工作卡');
    } else if (kind === 'removed') fail('removed-row', n, '刪除列須放在本次刪除區');
  }
  if (map) {
    const summary = nodes.find(n => has(n,'data-update-totals'));
    const total = counts.added + counts.changed + counts.removed;
    const expected = '新增 '+counts.added+'、修改 '+counts.changed+'、刪除 '+counts.removed;
    if ((summary || total) && (!summary || contents(summary) !== expected)) fail('update-totals',summary ?? map,expected);
    const filter = nodes.find(n => n.attrs['data-rule-filter'] === 'updated');
    if (filter && contents(filter) !== READER_LABELS.updated+'（'+total+'）') fail('update-totals',filter,'本次更新篩選筆數不符');
    if (total && !filter && nodes.some(n => n.attrs['data-rule-filter'] === 'all')) fail('update-totals',map,'缺少本次更新篩選');
  }
  function style(n: Element, sel: string, body: string) {
    if (sel.trim() === ':root') {
      for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) {
        if (/^--(body|group|page|section|small)$/.test(m[1]) && UI_TOKENS[m[1].slice(2) as keyof typeof UI_TOKENS] !== m[2].trim())
          fail('reader-type', n, m[0], sel);
        if (/#[\da-f]{3,8}\b/i.test(m[2]) && UI_TOKENS[m[1].slice(2) as keyof typeof UI_TOKENS] !== m[2].trim())
          fail('literal-color', n, m[0], sel);
      }
      return;
    }
    if (
      /(?:^|;)\s*(?:margin|padding|(?:row-|column-)?gap)(?:-[\w-]+)?\s*:[^;}]*?(?:\d|\.\d)(?:px|rem|em)\b/i.test(body)
    )
      fail('literal-spacing', n, body, sel);
    if (/(?:^|;)\s*position\s*:\s*(?:absolute|fixed)\b/i.test(body)) {
      const caption = /\.shot\b[^,]*\.dev\b(?!:)/.test(sel) ||
        (sel === 'style attribute' && n.tag === 'span' && n.parent?.attrs['data-ui'] === 'thumbnail');
      if (caption) fail('thumbnail-label', n, '縮圖標籤須隨正文排在圖片上方', sel);
    }
    if (/#[\da-f]{3,8}\b|(?:rgb|hsl)a?\(/i.test(body)) fail('literal-color', n, body, sel);
    if (/(?:^|;)\s*(?:color|fill)\s*:\s*(?:var\(--link\)|blue\b|#(?:0b63c7|0969da|1b4a70)\b)/i.test(body)) {
      for (const part of sel.split(',')) {
        if (
          !(sel === 'style attribute'
            ? n.tag === 'a' && !!n.attrs.href
            : /(?:^|[\s>+~])a(?:\[href(?:[=\]])|\[href\])/.test(part) || /^a:(?:hover|focus|visited)/.test(part.trim()))
        )
          fail('link-style', n, part, sel);
      }
    }
  }
  for (const n of nodes) {
    if (n.tag === 'style' && !embedded(n)) {
      for (const css of contents(n)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .matchAll(/([^{}]+)\{([^{}]*)\}/g))
        style(n, css[1].trim(), css[2]);
      continue;
    }
    if (
      ['script', 'head', 'title', 'meta', 'link', 'template'].includes(n.tag) ||
      closest(n, (p) => p.tag === 'template')
    )
      continue;
    if (has(n, 'style')) style(n, 'style attribute', n.attrs.style);
    const own = n.parts
      .filter((p): p is string => typeof p === 'string')
      .join(' ')
      .trim();
    if (n.attrs['data-ui'] === 'thumbnail') {
      const [label, image] = n.children;
      if (own || n.children.length !== 2 || label?.tag !== 'span' || !contents(label).trim() || image?.tag !== 'img')
        fail('thumbnail-label', n, '縮圖須先列標籤，再列圖片');
    }
    for (const [rule, re] of Object.entries(machine)) {
      // Contract identifiers (dotted field paths such as marketInfo.question) may legitimately contain words such as 'info' or 'status'.
      const visible = rule === 'internal-word' ? own.replace(/\b[A-Za-z_]\w*(?:\[\])?(?:\.[A-Za-z_]\w*(?:\[\])?)+/g,'') : own;
      if (re.test(visible)) fail(rule, n, own);
    }
    // The receipt can retain a digest. A reader should not have to read it in the main narrative.
    const supporting = closest(n, el => el.tag === 'details' || el.tag === 'pre' || inDialog(el) || cls(el, 'ui-panel'));
    if (!supporting && /\b(?:[a-f\d]{40}|[a-f\d]{64})\b/i.test(own)) fail('primary-hash', n, own);
    if ((n.tag === 'figcaption' || cls(n, 'dev')) && /[\w.-]+\.(?:png|jpe?g|webp|gif)\b/i.test(own)) {
      fail('thumbnail-filename', n, own);
    }
    const validScope = (el: Element) => el.tag==='details' && cls(el,'po-report-fold') &&
      el.attrs['data-report-fold']==='rule-scope' && !!el.parent && has(el.parent,'data-card-rule-tree') &&
      !!closest(el,p=>p.attrs['data-page']==='work');
    const apiState = (el?: Element) => {
      if (!el || el.tag !== 'details' || !cls(el,'work-api-fold') ||
          !el.parent || !has(el.parent,'data-work-resources')) return undefined;
      const proof = el.children.find(c=>cls(c,'ui-fold-body'))?.children.find(c=>
        (cls(c,'work-pending') || cls(c,'work-absence')) && c.children.some(a=>a.tag==='a' && !!a.attrs.href));
      return proof ? cls(proof,'work-pending') ? 'pending' : 'absent' : undefined;
    };
    if (has(n,'data-source-order')) {
      const expected = n.attrs['data-source-order'].split(' ').filter(Boolean);
      const isTree=has(n,'data-card-rule-tree') && !!closest(n, p=>p.attrs['data-page']==='work');
      const groups: Element[]=[];
      function visitGroups(container:Element, parent='') {
        for(const g of container.children) {
          if(isTree && container===n && validScope(g)) {
            const body=g.children.find(c=>cls(c,'ui-fold-body'));
            if(!body?.children.length || body.children.some(c=>!has(c,'data-source-group')) ||
              has(g,'open')!==Boolean(options.print)) fail('source-group-order',g,'來源章節應包含根分組，且預設收合');
            else if(body.children.length<2) fail('source-group-order',g,'來源章節只有一個分組時不另包外層，否則標題會重複');
            if(body) visitGroups(body);
            continue;
          }
          if(!has(g,'data-source-group')) continue;
          groups.push(g);
          if (isTree) {
            if(g.attrs['data-source-parent']!==parent) fail('source-group-order',g,'規則分組實際父層不符');
            const children=g.children.find(c=>cls(c,'ui-fold-body'))?.children.find(c=>has(c,'data-card-rule-children'));
            if(children)visitGroups(children,g.attrs['data-source-group']);
          }
        }
      }
      visitGroups(n);
      if (expected.join(' ') !== groups.map(g=>g.attrs['data-source-group']).join(' ')) fail('source-group-order',n,'分組順序與規格不同');
      if (sourceRanks.size) {
        const ranks = groups.map(group => sourceRanks.get(group.attrs['data-source-group']) ?? -1);
        if (ranks.some((rank, i) => rank < 0 || (i > 0 && rank <= ranks[i-1])))
          fail('source-group-order', n, '分組與原文小標次序不同');
      }
      const inherited = new Map<string,Set<string>>();
      for (const g of groups) {
        const parent = g.attrs['data-source-parent'];
        if (parent && !inherited.has(parent)) fail('source-group-order',g,'子組出現在母組之前');
        const parentImages = inherited.get(parent) ?? new Set<string>();
        const images = new Set(parentImages);
        function visit(el: Element, gallery: boolean): void {
          if (el !== g && (cls(el,'rule-row') || cls(el,'card-rule-line') || cls(el,'ui-panel') || has(el,'data-card-rule-children'))) return;
          gallery ||= cls(el,'review-media');
          if (gallery && el.tag==='img') {
            // 重複的內嵌圖改用 data-plan-img 指向共用清單（shareRepeatedImages），同一個編號就是同一張圖。
            const key = el.attrs.src ?? 'shared:' + el.attrs['data-plan-img'];
            if (parentImages.has(key)) fail('inherited-image',g,'子組重複顯示母組的圖片');
            images.add(key);
          }
          for (const child of el.children) visit(child,gallery);
        }
        visit(g,false);
        inherited.set(g.attrs['data-source-group'], images);
      }
    }
    if (has(n,'data-source-group') && !n.parent?.attrs['data-source-order'] && !(n.parent && has(n.parent,'data-card-rule-children') &&
      !!closest(n, p=>has(p,'data-card-rule-tree')) && !!closest(n, p=>p.attrs['data-page']==='work')) &&
      !(n.parent && cls(n.parent,'ui-fold-body') && n.parent.parent && validScope(n.parent.parent))) fail('source-group-order',n,'分組缺少來源順序');
    if ((has(n,'data-review-group') || cls(n,'card-source-group')) && !has(n,'data-source-group'))
      fail('source-group-order',n,'缺少來源分組');
    if (cls(n,'card-rule-line') && closest(n, el => ['changes','keep'].includes(el.attrs['data-block'])) && !closest(n, el => has(el,'data-source-order')))
      fail('source-group-order',n,'工作卡缺少規格順序');
    const status = n.attrs['data-status'];
    if (status !== undefined) {
      const def = READER_LABELS.status[status as keyof typeof READER_LABELS.status];
      if (!def || contents(n).replace(/\s+/g, '') !== def[1] + def[0] || !cls(n, 'ui-' + def[3]))
        fail('status-label', n, contents(n));
    } else if ((cls(n, 'badge') && closest(n, (p) => cls(p, 'rule-row'))) || cls(n, 'ui-status'))
      fail('status-label', n, contents(n));
    const stats = cls(n, 'rule-stats') || (n.tag === 'small' && !!n.parent && cls(n.parent, 'rule-group')) ||
      (n.tag === 'summary' && ((!!n.parent && cls(n.parent, 'review-more')) || closest(n, inFullList))) ||
      (n.tag === 'h5' && closest(n, inFullList));
    if (stats) {
      const labels = Object.values(READER_LABELS.status).map(def => def[0]);
      const pattern = new RegExp('(' + labels.join('|') + ')\\s+(\\d+)', 'gu');
      let last = -1;
      for (const match of contents(n).matchAll(pattern)) {
        const rank = labels.indexOf(match[1] as typeof labels[number]);
        if (rank <= last || Number(match[2]) === 0) { fail('status-order', n, contents(n)); break; }
        last = rank;
      }
    }
    if (n.tag === 'a' && n.parent && cls(n.parent, 'reading-links')) {
      const href = n.attrs.href;
      if (!href?.startsWith('#') || ids.get(href.slice(1))?.length !== 1)
        fail('reading-link-target', n, '首頁連結無法定位到唯一項目 ' + contents(n));
    }
    if (has(n, 'data-rule-ref')) {
      const ref = n.attrs['data-rule-ref'];
      const id = 'rule-' + ref;
      const targets = ids.get(id) ?? [];
      if (n.tag !== 'a' || n.attrs.href !== '#' + id || targets.length !== 1 ||
          targets[0].attrs['data-rule-id'] !== ref || !closest(targets[0], el => el.attrs.id === 'spec-map'))
        fail('rule-ref-target', n, n.attrs['data-rule-source'] + ' 引用的 ' + ref + ' 無法定位到唯一條目');
    }
    if (has(n,'data-review-resources')) {
      const page=closest(n,el=>pages.has(el));
      if (!page || !nodes.some(el=>has(el,'data-work-resources') && closest(el,p=>pages.has(p))===page))
        fail('work-resources',n,'此卡缺少翻譯與 API 核對結果');
    }
    if (has(n, 'data-copy-kind') && (n.attrs['data-copy-kind'] === 'reuse') !== !!closest(n, el => cls(el, 'copy-reference')))
      fail('copy-reuse',n,'沿用項目與需處理的文案必須分開');
    if (cls(n, 'copy-reference')) {
      const body = n.children.find(el => cls(el, 'ui-fold-body'));
      const rows = body?.children.find(el => el.tag === 'table')?.children.find(el => el.tag === 'tbody')?.children;
      const whole = n.parent && has(n.parent, 'data-work-resources') ? n.parent.children[0] === n
        : contents(n.children[0] ?? n).startsWith(READER_LABELS.workCopy);
      if (n.tag !== 'details' || has(n, 'open') !== Boolean(options.print) || !rows?.length ||
          n.children[0]?.tag !== 'summary' || contents(n.children[0]) !== copyReferenceTitle(rows.length, whole))
        fail('copy-reuse',n,'沿用項目預設收合並標示正確筆數');
    }
    if (has(n, 'data-work-resources')) {
      const [copy, reference] = n.children;
      const api = n.children.at(-1);
      const validFold = (fold: Element | undefined, label: string, className: string) => {
        if (!fold || fold.tag !== 'details' || !cls(fold, className) || has(fold, 'open') !== Boolean(options.print)) return false;
        const summary = fold.children.find(el => el.tag === 'summary');
        const body = fold.children.find(el => cls(el, 'ui-fold-body'));
        const rows = body?.children.find(el => el.tag === 'table')?.children.find(el => el.tag === 'tbody')?.children;
        const absent = body?.children.some(el => (cls(el, 'work-absence') || (className === 'work-api-fold' && cls(el, 'work-pending'))) &&
          el.children.some(link => link.tag === 'a' && !!link.attrs.href));
        const state = className === 'work-api-fold' ? apiState(fold) : undefined;
        const count = rows?.length ? rows.length : absent ? 0 : -1;
        return count >= 0 && !!summary && contents(summary) === label +
          (state ? workApiSummary(state) : '（' + count + ' 筆）');
      };
      const isReference = (el: Element) => cls(el, 'work-copy-fold') && cls(el, 'copy-reference');
      const primary = validFold(copy, READER_LABELS.workCopy, 'work-copy-fold');
      const copiesValid = n.children.length === 2 ? primary || isReference(copy)
        : n.children.length === 3 && primary && isReference(reference);
      if (!copiesValid || !validFold(api, READER_LABELS.workApi, 'work-api-fold'))
        fail('work-resources',n,'文案與翻譯、API 需預設收合並顯示正確筆數，資料或附來源的理由須完整');
    }
    if (n.attrs['data-ui'] === 'help') {
      const target = ids.get(n.attrs['aria-controls'] ?? '')?.[0];
      if (!cls(n, 'field-help') || !target || !cls(target, 'ui-help-dialog') ||
          !target.children.some(el => cls(el,'ui-help-body')))
        fail('help-style',n,'說明鈕與彈窗需使用共用元件');
    }
    if (n.attrs.id === 'po-api-dlg' && (!cls(n,'ui-dialog') || !n.children.some(el => cls(el,'acts')) ||
        !n.children.some(el => cls(el,'snap')))) fail('dialog-style',n,'API 使用共用彈窗與內容區');
    if (cls(n,'work-changes-table')) {
      const cols=n.children.find(el=>el.tag==='thead')?.children[0]?.children ?? [];
      const keep = has(n,'data-keep-table');
      const headings = keep ? ['規則','保留的行為'] : ['規則',READER_LABELS.now,READER_LABELS.target];
      if (cols.map(contents).join('|')!==headings.join('|')) fail('change-line',n,'缺少對照欄名');
      for (const row of n.children.filter(el=>el.tag==='tbody')) {
        const cells=row.children[0]?.children ?? [];
        if (keep ? cells.length !== 2 || !contents(cells[1]) : !['now','target'].every((key,i)=>cells[i+1]?.attrs['data-change']===key && !!contents(cells[i+1])))
          fail('change-line',row,'規則需要現況與改動');
      }
    }
    if (cls(n, 'card-rule-line') && n.children.some(c => ['add','change','remove'].includes(c.attrs['data-status']))) {
      const lines = n.children.filter(c => cls(c, 'change-line'));
      const parts = lines[0]?.children ?? [];
      if (lines.length !== 1 || parts.length !== 2 || !['now','target'].every((key,i) =>
        parts[i].tag === 'div' && parts[i].attrs['data-change'] === key &&
        contents(parts[i]).startsWith((i ? READER_LABELS.target : READER_LABELS.now) + '：') &&
        contents(parts[i]).length > 3)) fail('change-line', n, '現在與改成各需一行');
    }
    const resourceState = n.tag === 'summary' ? apiState(n.parent) : undefined;
    // 閱讀層下方的原卡是整張卡的外層收合：標題不計筆數，也不算原卡內收合的一層
    const originalCard = (p: Element | undefined) => !!p && p.tag === 'details' && has(p, 'data-original-card');
    if (n.tag === 'summary' && !originalCard(n.parent) && !(resourceState && contents(n)===READER_LABELS.workApi+workApiSummary(resourceState)) && !/（[^（）]*\d+[^（）]*）/.test(contents(n))) fail('fold-count', n, contents(n));
    if (n.tag === 'details' && !originalCard(n)) {
      const parent = closest(n.parent, (p) => p.tag === 'details' && !originalCard(p));
      if (
        parent &&
        !(cls(parent, 'rule-section') && (cls(n, 'review-more') || !!n.children.find((c) => has(c, 'data-rule-group')))) &&
        !(!!closest(n,p=>p.attrs['data-page']==='work') && cls(parent,'po-report-fold') && cls(n,'po-report-fold') &&
          (parent.attrs['data-report-fold']==='section' && ['design-nodes','flow-steps'].includes(n.attrs['data-report-fold']) ||
          parent.attrs['data-report-fold']==='rule-bucket' && validScope(n) ||
          (['rule-bucket','rule-group'].includes(parent.attrs['data-report-fold']) || validScope(parent)) &&
            n.attrs['data-report-fold']==='rule-group'))
      )
        fail('fold-depth', n, contents(n.children[0] ?? n));
    }
    const page = closest(n, (p) => pages.has(p)),
      kind = page?.attrs['data-page'] ?? page?.attrs.id;
    if (kind === 'home' && (n.tag === 'details' || inDialog(n))) fail('required-open', n, '怎麼讀這份');
    const block = n.attrs['data-block'];
    if (
      kind &&
      block &&
      openBlocks[kind]?.includes(block) &&
      // 有閱讀層時整張原卡收在 data-original-card 裡，原卡內部仍照原規則檢查
      closest(n, (p) => (p.tag === 'details' && !has(p, 'data-original-card')) || inDialog(p) || has(p, 'hidden')) &&
      !(kind==='work' && ((block==='design' && !!closest(n,p=>cls(p,'po-report-fold') && p.attrs['data-report-fold']==='design-nodes')) ||
        (['changes','keep'].includes(block) && cls(n,'po-report-fold') && n.attrs['data-report-fold']==='rule-bucket')))
    )
      fail('required-open', n, block);
    if (cls(n, 'page') && !has(n, 'data-page')) fail('page-contract', n, '缺 data-page');
    if (
      (n.tag === 'strong' || n.tag === 'b') &&
      (closest(n, (p) => has(p, 'data-column') && /改成/.test(p.attrs['data-column'])) || /[。！？]$/.test(contents(n)))
    )
      fail('bold-sentence', n, contents(n));
    if (n.attrs.role === 'group') {
      const options = n.children.filter(
        (c) => c.attrs['data-ui'] === 'filter' || has(c, 'data-rule-filter') || has(c, 'data-kind'),
      );
      if (options.length && options.filter((c) => c.attrs['aria-pressed'] === 'true').length !== 1)
        fail('filter-selection', n, '篩選群組應選取一項');
    }
    if (
      (n.attrs['data-ui'] === 'filter' ||
        (n.tag === 'button' && (has(n, 'data-rule-filter') || has(n, 'data-kind')))) &&
      !/（\d+[^（）]*）/.test(contents(n))
    )
      fail('filter-count', n, contents(n));
    if (n.tag === 'button') {
      const ui = n.attrs['data-ui'],
        controls = ids.get(n.attrs['aria-controls']),
        target = controls?.length === 1 ? controls[0] : undefined;
      const expanded = /^(true|false)$/.test(n.attrs['aria-expanded'] ?? ''),
        pressed = /^(true|false)$/.test(n.attrs['aria-pressed'] ?? '');
      const host = closest(n, inDialog);
      if (!['secondary', 'filter', 'dialog-tool', 'dialog-close', 'help', 'thumbnail', 'continue', 'toc-toggle'].includes(ui))
        fail('button-kind', n, contents(n));
      else if (
        ui === 'secondary' &&
        (!expanded ||
          !target ||
          !(inDialog(target) || cls(target, 'ui-panel')) ||
          !closest(n, row) ||
          closest(n, row) !== closest(target, row))
      )
        fail('secondary-target', n, contents(n));
      else if (ui === 'filter' && (!pressed || !closest(n, (p) => p.attrs.role === 'group')))
        fail('filter-state', n, contents(n));
      else if (
        ui === 'dialog-tool' &&
        (!host || !target || closest(target, inDialog) !== host || (n.attrs['data-jt'] === 'raw' && !pressed))
      )
        fail('dialog-tool-target', n, contents(n));
      else if (ui === 'dialog-close' && (!host || n.attrs['aria-label'] !== READER_LABELS.close))
        fail('dialog-close', n, contents(n));
      else if (ui === 'help' && (!target || !inDialog(target))) fail('help-target', n, contents(n));
      else if (ui === 'continue' && !target) fail('continue-target', n, contents(n));
      else if (ui === 'toc-toggle' && (!expanded || !target || !cls(target, 'toc') || !n.attrs['aria-label']))
        fail('toc-toggle', n, n.attrs['aria-label'] ?? '');
    }
    if (
      cls(n, 'review-more') &&
      !n.children.some(
        (c) => cls(c, 'ui-fold-body') && c.children.some((e) => cls(e, 'ui-end') && contents(e) === READER_LABELS.end),
      )
    )
      fail('fold-end', n, '補充規則缺少本組結束');
    if (inDialog(n)) {
      if (!n.attrs['aria-label'] && !(n.attrs['aria-labelledby'] ?? '').split(/\s+/).some((id) => ids.has(id)))
        fail('dialog-label', n, '缺可辨識名稱');
      const hasClose = (p: Element): boolean =>
        p.children.some(
          (c) =>
            !inDialog(c) &&
            ((c.attrs['data-ui'] === 'dialog-close' && c.attrs['aria-label'] === READER_LABELS.close) || hasClose(c)),
        );
      if (!hasClose(n)) fail('dialog-close', n, '缺關閉鈕');
    }
  }
  return issues;
}

type BrowserIssue = UiIssue & { screenshot?: string };
/** Runs in the standalone HTML. Read the initial state before using any navigation. */
function inspectPages(width: number): BrowserIssue[] {
  const errors: BrowserIssue[] = [];
  const pages = Array.from(document.querySelectorAll<HTMLElement>('main > .page'));
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.toc a[href^="#"]'));
  const home = document.querySelector<HTMLElement>('main > #home.active, main > #development-plan.active:first-child');
  if (!home || !home.getBoundingClientRect().height || !home.innerText.trim()) {
    errors.push({rule:'initial-content',page:'home',selector:'#home',text:'首次開啟時正文不可見'});
  }
  for (const page of pages) {
    const link=links.find(a=>a.hash.slice(1)===page.id);
    link?.click();
    // 閱讀層下方收合的原卡：展開後照一般工作卡量測
    for (const original of page.querySelectorAll<HTMLDetailsElement>('details[data-original-card]')) original.open = true;
    if (!page.classList.contains('active')) {
      errors.push({rule:'page-navigation',page:page.id,selector:'#'+page.id,text:'無法從目錄進入頁面'});
      continue;
    }
    const sizing = [
      ['h2', '--page'],
      ['.work-section>h3:first-child', '--section'],
      ['.summary, [data-change="now"], [data-change="target"], .rule-text, .overview td:nth-child(2)', '--body'],
    ];
    for (const [selector, token] of sizing) {
      const expected = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(token));
      if (!expected) continue;
      for (const e of page.querySelectorAll(selector)) {
        if (e.closest('dialog') || !e.getClientRects().length) continue;
        const heading = e.getAttribute('data-report-heading');
        const titleToken = selector === 'h2' && heading === 'model-title' ? '--po-report-model-title-size' :
          selector === 'h2' && heading === 'copy-title' ? '--po-report-copy-title-size' : undefined;
        let targetSize = expected;
        if (titleToken) {
          // Resolve responsive CSS in this element's context, as a browser does for the title.
          const probe = document.createElement('span');
          probe.style.fontSize = 'var(' + titleToken + ')';
          e.append(probe);
          targetSize = parseFloat(getComputedStyle(probe).fontSize);
          probe.remove();
        }
        if (parseFloat(getComputedStyle(e).fontSize) === targetSize) continue;
        errors.push({rule:'reader-type',page:page.id,selector:'#'+page.id+' '+e.tagName,text:width+' px · '+selector+' 應使用 '+(titleToken ?? token)});
        break;
      }
    }
    // Measure real content with the same controls as the reader, then restore both panels.
    const box = page.querySelector<HTMLElement>('.work-card-v6 .card-panels:has(> .ui-panel:nth-child(2))');
    if (box) {
      const controls = box.parentElement!.querySelectorAll<HTMLButtonElement>('.ui-row-tools button');
      const panels = Array.from(box.children) as HTMLElement[];
      const problem = (text: string) => errors.push({rule:'work-panel-layout',page:page.id,selector:'#'+page.id+' .card-panels',text:width+' px · '+text});
      if (controls.length !== 2 || panels.some(p => !p.hidden)) problem('雙欄入口或初始狀態錯誤');
      else {
        try {
          controls[0].click();
          if (Math.abs(panels[0].getBoundingClientRect().width-box.clientWidth)>2) problem('單開應佔滿整列');
          controls[1].click();
          const [a,b] = panels.map(p => p.getBoundingClientRect());
          const style = getComputedStyle(box);
          const parallel = box.clientWidth >= 2 * parseFloat(style.getPropertyValue('--panel-min')) + parseFloat(style.columnGap);
          const [closeA,closeB] = panels.map(p => p.querySelector('button')!.getBoundingClientRect().bottom);
          if (parallel ? Math.abs(a.width-b.width)>2 || a.y!==b.y || a.height!==b.height || Math.abs(closeA-closeB)>2 :
            Math.abs(a.x-b.x)>2 || b.y<a.bottom) problem('雙開的欄高、欄寬或堆疊位置錯誤');
        } finally {
          panels.forEach((p,i) => { if (!p.hidden) controls[i].click(); });
        }
      }
    }
    for (const help of page.querySelectorAll<HTMLButtonElement>('button[data-ui="help"]')) {
      const button = help.getBoundingClientRect();
      if (!button.width || !button.height || !help.parentElement) continue;
      const range = document.createRange();
      range.setStart(help.parentElement, 0);
      range.setEndBefore(help);
      const labels = Array.from(range.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0);
      const label = labels.at(-1);
      if (label && (Math.abs((button.top + button.bottom - label.top - label.bottom) / 2) > 3 ||
          button.width < 16 || button.height < 16 || button.width > 28 || button.height > 28))
        errors.push({rule:'help-alignment',page:page.id,selector:'#'+page.id+' [data-ui="help"]',text:width+' px · 說明鈕與欄名未對齊'});
    }
    for (const [tableIndex, table] of Array.from(page.querySelectorAll('table')).entries()) {
      const seen = new Set<number>();
      for (const cell of Array.from(table.querySelectorAll<HTMLTableCellElement>('th,td'))) {
        if (cell.closest('table') !== table || seen.has(cell.cellIndex) || Array.from(cell.innerText.trim()).length < 2) continue;
        const rect = cell.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const css = getComputedStyle(cell);
        const usable = rect.width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - parseFloat(css.borderLeftWidth) - parseFloat(css.borderRightWidth);
        if (usable + 1 >= parseFloat(css.fontSize) * 2) continue;
        seen.add(cell.cellIndex);
        errors.push({rule:'table-cell-width', page:page.id, selector:'#'+page.id+' table', text:width+' px · 第 '+(tableIndex+1)+' 個表格第 '+(cell.cellIndex+1)+' 欄僅 '+Math.round(usable)+' px：'+cell.innerText.slice(0,24)});
      }
    }
    const measured=document.documentElement.scrollWidth;
    if(measured>width) errors.push({rule:'page-width',page:page.id,selector:'#'+page.id,text:width+' px 視窗的文件寬度為 '+measured+' px'});
    // Compare images live inside closed panels. Reveal their ancestors for measurement only.
    const photos = Array.from(page.querySelectorAll<HTMLElement>('[data-ui="thumbnail"]'));
    const hidden = new Set<HTMLElement>();
    const closed = new Set<HTMLDetailsElement | HTMLDialogElement>();
    for (const photo of photos) {
      for (let el = photo.parentElement; el && el !== page; el = el.parentElement) {
        if (el.hidden) hidden.add(el);
        if ((el instanceof HTMLDetailsElement || el instanceof HTMLDialogElement) && !el.open) closed.add(el);
      }
    }
    try {
      for (const el of hidden) el.hidden = false;
      for (const el of closed) el.open = true;
      for (const photo of photos) {
        const label = photo.querySelector(':scope > span');
        const img = photo.querySelector(':scope > img');
        if (!img || !label) continue; // Shape is checked by the static rule.
        const limit = parseFloat(getComputedStyle(photo).getPropertyValue('--thumb'));
        if (limit && photo.closest('.review-media,.work-card-v6,.po-model-shots') && img.getBoundingClientRect().height > limit+1) {
          errors.push({rule:'thumbnail-size',page:page.id,selector:'#'+page.id+' [data-ui="thumbnail"]',text:width+' px · 縮圖超出共用高度'});
        }
        const bounds = label.getBoundingClientRect();
        const overlay = [photo, label].some(el => ['::before','::after'].some(pseudo => {
          const style = getComputedStyle(el, pseudo);
          return ['absolute','fixed'].includes(style.position) && !['none','normal','""',"''"].includes(style.content);
        }));
        if (!bounds.height || bounds.bottom > img.getBoundingClientRect().top + 0.5 || overlay) {
          const region = photo.closest('[id]') ?? page;
          errors.push({rule:'thumbnail-label',page:page.id,selector:'#'+CSS.escape(region.id),
            text:width+' px · 縮圖標籤須完整顯示在圖片上方，圖上不得疊字：'+label.textContent});
        }
      }
    } finally {
      for (const el of closed) el.open = false;
      for (const el of hidden) el.hidden = true;
    }
  }
  return errors;
}
/** Serialized for the standalone browser, exercising the controls rendered by the plan. */
async function inspectInteractions(width: number): Promise<BrowserIssue[]> {
  const errors: BrowserIssue[] = [];
  const all = <T extends HTMLElement>(s:string,root:ParentNode=document) => Array.from(root.querySelectorAll<T>(s));
  const go = (id:string) => all<HTMLAnchorElement>('.toc a').find(a=>a.hash==='#'+id)?.click();
  const fail = (rule:string,selector:string,text:string,page?:string) => errors.push({rule,selector,page:page ?? document.querySelector('main>.active')?.id ?? 'document',text:width+' px · '+text});
  const settle = () => new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));
  const checkDialog = (dialog:HTMLDialogElement, content:HTMLElement | null) => {
    const frame=dialog.getBoundingClientRect(), header=dialog.querySelector('header')?.getBoundingClientRect();
    const close=dialog.querySelector<HTMLElement>('[data-ui="dialog-close"]')?.getBoundingClientRect();
    const body=content?.getBoundingClientRect(), style=getComputedStyle(dialog);
    if (frame.left < -1 || frame.right > innerWidth+1 || frame.top < -1 || frame.bottom > innerHeight+1 ||
        !parseFloat(style.borderTopLeftRadius) || !header || !close || close.left < header.left ||
        close.right > header.right+1 || close.top < header.top || close.bottom > header.bottom+1 ||
        !body || body.top < header.bottom-1)
      fail('dialog-layout','#'+dialog.id,'彈窗超出視窗，或標題、內容與關閉鈕未清楚分區');
  };
  const pages=all('main>.page'), nav=all<HTMLAnchorElement>('.toc a').map(a=>a.hash.slice(1));
  if(nav.join()!==pages.map(p=>p.id).join())fail('page-navigation','.toc','頁面順序與目錄不同');
  for(const [i,p] of pages.entries()) {
    const expected=[pages[i-1],pages[i+1]].filter(Boolean).map(p=>p.id);
    if(all<HTMLAnchorElement>('.pager a',p).map(a=>a.hash.slice(1)).join()!==expected.join())fail('page-navigation','#'+p.id+' .pager','上一頁或下一頁與目錄不一致',p.id);
    const content=p.querySelector('[data-block="content"]');
    if(content && !content.querySelector('tbody tr,.pcard,.rule,.logic,.stage-card,.scroll svg,.flow,ol li,.gaps li,[id^="po-"]'))
      fail('empty-page','#'+p.id,'共用規格頁缺少資料',p.id);
    go(p.id);
    for (const original of all<HTMLDetailsElement>('details[data-original-card]',p)) original.open = true;
    for (const flow of all<HTMLElement>('.bf',p)) {
      const fold=flow.closest('details');
      const wasOpen=fold?.open;
      if (fold) fold.open=true;
      await settle();
      const at='#'+flow.id;
      if (fold) {
        const guide=fold.querySelector<HTMLButtonElement>('summary [data-ui="help"]');
        if (!guide || !document.getElementById(guide.getAttribute('aria-controls') ?? ''))
          fail('graph-guide',at,'分批圖讀法須收在標題旁',p.id);
      }
      const area=flow.querySelector<HTMLElement>('.bf-flow')!;
      const box=area.getBoundingClientRect();
      const out=area.scrollWidth>area.clientWidth+1 || all<HTMLElement>('a.bf-card',area).some(c=>{const r=c.getBoundingClientRect();return r.width>0&&(r.left<box.left-1||r.right>box.right+1)});
      if (out) fail('graph-bounds',at,'分批圖卡片超出圖框',p.id);
      const panel=flow.querySelector<HTMLElement>('.bf-panel');
      if (panel && getComputedStyle(panel).position!=='fixed') {
        const r=panel.getBoundingClientRect();
        if (r.width>0 && r.left<box.right-1) fail('graph-bounds',at,'分批圖說明欄蓋住卡片',p.id);
      }
      if (fold) fold.open=!!wasOpen;
    }
    const help=all<HTMLButtonElement>('button[data-ui="help"]',p).find(b=>b.getBoundingClientRect().width>0);
    if (help) {
      help.focus({preventScroll:true}); help.click(); await settle();
      const dialog=document.getElementById(help.getAttribute('aria-controls') ?? '') as HTMLDialogElement | null;
      if (!dialog?.open) fail('dialog-open','[data-ui="help"]','無法開啟說明',p.id);
      else {
        checkDialog(dialog,dialog.querySelector('.ui-help-body'));
        dialog.querySelector<HTMLButtonElement>('[data-ui="dialog-close"]')?.click(); await settle();
        if (dialog.open || document.activeElement!==help) fail('dialog-focus','[data-ui="help"]','關閉說明後焦點未回到入口',p.id);
      }
    }
    const resources=all<HTMLDetailsElement>('.work-copy-fold,.work-api-fold,.copy-reference',p);
    for(const fold of resources){
      const other=resources.find(item=>item!==fold), otherOpen=other?.open;
      const before=other?.getBoundingClientRect().width;
      const summary=fold.querySelector<HTMLElement>('summary');
      if(fold.open || !summary)fail('resource-fold','#'+p.id,'文案與 API 應預設收合',p.id);
      else {
        summary.click(); await settle();
        if(!fold.open || !fold.querySelector<HTMLElement>('.ui-fold-body')?.getBoundingClientRect().height ||
            other?.open!==otherOpen || other?.getBoundingClientRect().width!==before)
          fail('resource-fold','#'+p.id,'展開資源後內容或另一區塊狀態異常',p.id);
        const api=fold.querySelector<HTMLElement>('[data-api]');
        if(api){
          api.focus({preventScroll:true}); api.click(); await settle();
          const dialog=document.querySelector<HTMLDialogElement>('#po-api-dlg');
          if(!dialog?.open)fail('dialog-open','#'+p.id+' [data-api]','展開後無法開啟 API 文件',p.id);
          else {
            dialog.querySelector<HTMLButtonElement>('[data-ui="dialog-close"]')?.click(); await settle();
            if(dialog.open || document.activeElement!==api || !fold.open || !p.classList.contains('active'))
              fail('dialog-focus','#'+p.id+' [data-api]','關閉 API 文件後焦點或收合狀態異常',p.id);
          }
        }
        summary.click(); await settle();
        if(fold.open)fail('resource-fold','#'+p.id,'資源無法收合',p.id);
      }
    }
  }
  go('spec-map');
  const map=document.querySelector<HTMLElement>('[data-ledger-map]');
  if(map) {
    for (const badge of all<HTMLElement>('[data-update-mark]',map)) {
      const css = getComputedStyle(badge);
      if (!parseFloat(css.borderTopWidth) || css.borderTopStyle === 'none')
        fail('update-appearance','[data-update-mark]','規格變動標記須有外框，與工作結論區隔');
    }
    // Expand each section's headers for measurement, then restore its original disclosure state.
    for (const section of all<HTMLElement>('[data-rule-section]',map)) {
      const wasOpen = section instanceof HTMLDetailsElement && section.open;
      if (section instanceof HTMLDetailsElement) section.open = true;
      const groups = all('[data-review-group]', section);
      const hidden = groups.map(g => g.hidden);
      groups.forEach(g => { g.hidden = false; });
      const bodies = all<HTMLElement>('.review-body', section);
      const bodyHidden = bodies.map(body => body.hidden);
      bodies.forEach(body => { body.hidden = false; });
      let expected: number[] | undefined;
      const atDepth = new Map<number,{arrow:number; title:number}>();
      let bodyStart: number | undefined, bodyEnd: number | undefined;
      let rootBackground: string | undefined;
      for (const group of groups) {
        const header = group.querySelector<HTMLElement>('.review-heading');
        const label = header?.querySelector('label'), box = label?.querySelector('input');
        const stat = header?.querySelector('small'), title = header?.querySelector('summary');
        if (!header || !label || !box || !stat || !title) {
          fail('group-alignment','#'+group.id,'缺少標題列、統計或核對框');
          continue;
        }
        const rect = header.getBoundingClientRect(), css = getComputedStyle(header);
        const edge = rect.right - parseFloat(css.paddingRight) - parseFloat(css.borderRightWidth);
        const values = [rect.left,rect.width,stat.getBoundingClientRect().right,box.getBoundingClientRect().left];
        const innerWidth = section.clientWidth - parseFloat(getComputedStyle(section).paddingInlineStart) - parseFloat(getComputedStyle(section).paddingInlineEnd);
        if (Math.abs(label.getBoundingClientRect().right-edge) > 1 || Math.abs(rect.width-innerWidth) > 1 ||
            Math.abs(stat.getBoundingClientRect().right-title.getBoundingClientRect().right) > 1 ||
            expected?.some((v,i)=>Math.abs(v-values[i])>1))
          fail('group-alignment','#'+group.id+' .review-heading','分組列寬、統計或已核對未對齊');
        expected ??= values;
        const depth = group.dataset.groupPath?.split(' ').filter(Boolean).length ?? 0;
        const line = title.querySelector('.group-line'), name = title.querySelector('.sm-title');
        const body = group.querySelector('.review-body')?.getBoundingClientRect();
        if (!line || !name || !body) {
          fail('group-hierarchy','#'+group.id,'缺少分組箭頭、標題或正文');
          continue;
        }
        const arrow = line.getBoundingClientRect().left, nameStart = name.getBoundingClientRect().left;
        const same = atDepth.get(depth), parent = atDepth.get(depth-1);
        const branch = getComputedStyle(line,'::after');
        if (!depth) rootBackground = css.backgroundColor;
        const insetBackground = [title,title.parentElement!].some(el => {
          const background = getComputedStyle(el).backgroundColor;
          return background !== 'rgba(0, 0, 0, 0)' && background !== css.backgroundColor;
        });
        if ((same && (Math.abs(same.arrow-arrow)>1 || Math.abs(same.title-nameStart)>1)) ||
            (depth && (!parent || insetBackground || rootBackground===css.backgroundColor || arrow<=parent.arrow+1 || nameStart<=parent.title+1 ||
              !parseFloat(branch.borderInlineStartWidth) || !parseFloat(branch.borderBottomWidth))) ||
            (bodyStart !== undefined && (Math.abs(body.left-bodyStart)>1 || Math.abs(body.right-bodyEnd!)>1)))
          fail('group-hierarchy','#'+group.id,'母子組箭頭與標題需逐層內移、同層對齊，分支可見，正文全寬');
        atDepth.set(depth,{arrow,title:nameStart});
        bodyStart ??= body.left; bodyEnd ??= body.right;
      }
      bodies.forEach((body,i) => { body.hidden = bodyHidden[i]; });
      groups.forEach((g,i) => {g.hidden = hidden[i];});
      if (section instanceof HTMLDetailsElement) section.open = wasOpen;
    }
    const groups=all('[data-review-group]',map);
    const pathMatches = (group:HTMLElement) => {
      const path = (group.dataset.groupPath ?? '').split(' ').filter(Boolean);
      const label = group.querySelector<HTMLElement>('.group-context');
      const expected = path.map(id => document.getElementById(id)?.querySelector('[data-group-title]')?.getAttribute('data-group-title')).join(' › ');
      return !!label?.getBoundingClientRect().height && label.textContent === expected;
    };
    for(const g of groups.slice(0,2)) {
      const toggle=g.querySelector<HTMLElement>('[data-rule-group]');
      if(toggle?.getAttribute('aria-expanded')==='false')toggle.click();
    }
    const opts=all<HTMLButtonElement>('[data-rule-filter]',map);
    const folds=()=>all<HTMLDetailsElement>('details',map).map(e=>e.open).join();
    const flags=()=>all<HTMLInputElement>('.sm-done',map).map(e=>e.checked).join();
    const state=()=>opts.map(b=>b.getAttribute('aria-pressed')).join();
    const box=map.querySelector<HTMLInputElement>('.sm-done');
    if(box){
      box.scrollIntoView({block:'center'});await settle();
      const f=folds(),s=state(),y=scrollY,total=Number(map.querySelector('.sm-count')?.textContent),was=box.checked;
      for(const delta of [was?-1:1,0]) {
        box.click();await settle();
        if(folds()!==f||state()!==s||Math.abs(scrollY-y)>1||Number(map.querySelector('.sm-count')?.textContent)!==total+delta)
          fail('checkbox-state','.sm-done','勾選改變分組、篩選、閱讀位置或進度不符');
      }
    }
    opts[0]?.scrollIntoView({block:'center'});await settle();
    const f=folds(),c=flags(),y=scrollY;
    for(const b of [...opts,...opts.slice(0,1)]){
      b.click();await settle();
      const key=b.dataset.ruleFilter!, rows=all('[data-rule-id]',map);
      const matches=(e:HTMLElement)=>e.dataset.ruleFilters!.split(' ').includes(key);
      const zero=!rows.some(matches);
      if(folds()!==f||flags()!==c||Math.abs(scrollY-y)>1||opts.some(o=>(b===o)!==(o.getAttribute('aria-pressed')==='true'))||
        rows.some(e=>e.hidden===matches(e))||map.querySelector<HTMLElement>('.rule-empty')?.hidden===zero)
        fail('filter-state','[data-rule-filter="'+key+'"]','篩選列、空狀態或原有閱讀位置不一致');
      for (const group of groups.filter(g=>g.dataset.groupPath && g.getBoundingClientRect().height)) {
        const context = group.querySelector<HTMLElement>('.group-context');
        if (key==='all' ? context?.getBoundingClientRect().height : !pathMatches(group))
          fail('group-context','#'+group.id,'篩選時須顯示完整母組路徑，回到全部後省略');
      }
    }
    const nested = groups.find(g=>g.dataset.groupPath?.includes(' ')) ?? groups.find(g=>g.dataset.groupPath);
    if (nested) {
      const previous = groups.slice(0,groups.indexOf(nested)).flatMap(g=>all<HTMLInputElement>('input.sm-done:not(:checked)',g));
      previous.forEach(box=>box.click());
      const advance=map.querySelector<HTMLButtonElement>('[data-ui="continue"]');
      advance?.click();
      if (advance?.getAttribute('aria-controls')!==nested.id || !pathMatches(nested))
        fail('group-context','#'+nested.id,'續讀子組時須顯示完整母組路徑');
      previous.forEach(box=>box.click());
    }
    const rows=all<HTMLElement>('.review-changes .rule-row',map);
    const a=rows.find(r=>r.nextElementSibling?.matches('.rule-row')), b=a?.nextElementSibling;
    if(a&&b&&width>=760){
      a.dispatchEvent(new CustomEvent('show-ledger-target',{bubbles:true}));
      const x=(r:ParentNode)=>all('[data-column]',r).map(e=>e.getBoundingClientRect().x);
      if(x(a).some((v,i)=>Math.abs(v-x(b)[i])>1))fail('column-alignment','#'+a.id,'連續兩列欄位左緣不齊');
    }
  }
  for(const page of pages.filter(p=>p.dataset.page==='work'||p.id==='spec-map')){
    go(page.id);
    const btn=page.querySelector<HTMLButtonElement>('button[aria-controls^="logic-"],.card-rule-line button[aria-controls$="-logic"]');
    if(!btn)continue;
    const row=btn.closest<HTMLElement>('[data-ui-row]')!;
    if(map?.contains(row))row.dispatchEvent(new CustomEvent('show-ledger-target',{bubbles:true}));
    const pos=()=>all('.rule-tools button,.ui-row-tools button,[data-column]',row).map(e=>[e.offsetLeft,e.offsetWidth].join()).join('|');
    const before=pos();btn.click();await settle();
    if(document.getElementById(btn.getAttribute('aria-controls')!)?.hidden!==false||before!==pos())
      fail('action-position','[aria-controls="'+btn.getAttribute('aria-controls')+'"]','虛擬碼未展開，或入口位置、欄寬改變');
    btn.click();
  }
  go('po-ports');
  const ft=document.querySelector('.po .filter');
  if(ft)for(const b of all<HTMLButtonElement>('button',ft)){
    b.click();
    const root=ft.parentElement!,zero=!root.querySelector('.notes tbody tr:not([hidden])');
    if(b.getAttribute('aria-pressed')!=='true'||root.querySelector<HTMLElement>('.filter-empty')?.hidden===zero||
      all('.note',root).some(n=>n.hidden!==(b.dataset.kind!=='all'&&b.dataset.kind!==n.dataset.kind)))
      fail('filter-state','[data-kind="'+b.dataset.kind+'"]','各端篩選與可見項目不同');
  }
  const visited = new Set<string>();
  for (const graphic of document.querySelectorAll<SVGElement>('svg [data-api]')) {
    const id = graphic.dataset.api!;
    const page = graphic.closest('.page')?.id;
    if (!page || visited.has(id)) continue;
    go(page);
    const closedDetails: HTMLDetailsElement[] = [];
    for (let parent = graphic.parentElement; parent; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement && !parent.open) closedDetails.push(parent);
    }
    // A closed details can give an SVG a nonzero rect while preventing it from receiving focus.
    closedDetails.forEach(detail => { detail.open = true; });
    const restoreDetails = () => closedDetails.forEach(detail => { detail.open = false; });
    if (!graphic.checkVisibility() || !graphic.getBoundingClientRect().width) { restoreDetails(); continue; }
    visited.add(id);
    const selector = '#' + page + ' svg [data-api="' + id + '"]';
    graphic.focus({preventScroll:true});
    graphic.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    const modal=document.querySelector<HTMLDialogElement>('#po-api-dlg[open]');
    if (!modal) {
      fail('api-graphic',selector,'圖上的 API 無法用鍵盤開啟',page);
      restoreDetails();
      continue;
    }
    for (const row of all<HTMLTableRowElement>('#po-api-body tr',modal)) {
      if (row.cells.length===2 && /^response$/i.test(row.cells[0].textContent?.trim() ?? ''))
        fail('api-response',selector,'Response 無法單獨收合',page);
    }
    for (const part of all<HTMLDetailsElement>('.api-payload',modal)) {
      const open=part.open, title=part.querySelector('summary')!;
      title.click();
      if (part.open===open) fail('api-response',selector,'文件段落無法收合',page);
      title.click();
    }
    modal.close();
    await settle();
    if (document.activeElement!==graphic || !graphic.closest('.page.active'))
      fail('api-graphic',selector,'關閉後沒有返回原頁的圖形入口',page);
    restoreDetails();
  }
  go('appendix-codes');
  const api=document.querySelector<HTMLElement>('.active [data-api]');
  if(api){
    const marker=getComputedStyle(api,'::after').content;
    if(api.matches('a.api-chip') && marker!=='none' && marker!=='normal')
      fail('api-link-label','[data-api]','API 彈窗入口不可顯示外開連結圖示');
    api.focus();api.click();
    const d=document.querySelector<HTMLDialogElement>('#po-api-dlg[open]');
    if(!d)fail('dialog-open','[data-api]','無法開啟文件');
    else {
      checkDialog(d,d.querySelector<HTMLElement>('.snap:not([hidden]),.none:not([hidden])'));
      const controls=all<HTMLButtonElement>('[data-ui="dialog-tool"]:not([hidden])',d);
      for(const b of [...controls.filter(b=>b.dataset.fold).reverse(),...controls.filter(b=>b.dataset.jt).slice(0,3)]){
        const id=b.getAttribute('aria-controls')!,target=document.getElementById(id);
        if(!target||!d.contains(target)){fail('dialog-tool-target','#'+id,'工具未連到彈窗資料區');continue;}
        const outside=()=>{const copy=d.cloneNode(true) as HTMLElement;copy.querySelector('#'+CSS.escape(id))?.remove();all('button',copy).forEach(b=>b.remove());return copy.innerHTML};
        const before=outside(),y=scrollY;
        b.focus({preventScroll:true});b.click();await settle();
        const op=b.dataset.fold??b.dataset.jt;
        const bad=op==='raw'?target.querySelector('pre')?.hidden===(b.getAttribute('aria-pressed')==='true'):all<HTMLDetailsElement>('details',target).some(e=>e.open!==(op==='open'));
        if(!d.open||document.activeElement!==b||outside()!==before||Math.abs(y-scrollY)>1||bad)
          fail('dialog-tool','#'+id,'操作後的焦點、資料狀態或作用範圍不符');
      }
      d.querySelector<HTMLButtonElement>('[data-ui="dialog-close"]')?.click();await settle();
      if(d.open||document.activeElement!==api)fail('dialog-focus','#po-api-dlg','關閉後焦點未回到原入口');
    }
  }
  return errors;
}

export function browserCheck(file: string): BrowserIssue[] {
  const path=resolve(file);
  const session='plan-ui-'+createHash('sha256').update(path+':'+process.pid).digest('hex').slice(0,10);
  const run=(...args:string[])=>execFileSync('agent-browser',['--allow-file-access','--session',session,...args],{encoding:'utf8',timeout:90000,maxBuffer:16*1024*1024});
  const evaluate=<T>(script:string):T=>JSON.parse(run('--json','eval',script)).data.result as T;
  const errors:BrowserIssue[]=[];
  const evidence=join(dirname(path),basename(path,'.html')+'-ui-check');
  try {
    for (const width of [375,768,1024,1280]){
      run('set','viewport',String(width),'850');
      run('open',pathToFileURL(path).href);
      evaluate('localStorage.clear()');
      run('reload');
      const found=evaluate<BrowserIssue[]>('('+inspectPages.toString()+')('+width+')');
      found.push(...evaluate<BrowserIssue[]>('('+inspectInteractions.toString()+')('+width+')'));
      const opener=evaluate<string | null>(`(()=>{
        const btn=document.querySelector('[aria-controls^="card-list-"]')??document.querySelector('button[data-ui="help"]');
        if(!btn)return null;
        const pg=btn.closest('.page')?.id;
        document.querySelector('.toc a[href="#'+pg+'"]')?.click();
        btn.focus();return btn.getAttribute('aria-controls');
      })()`);
      if(opener) {
        run('press','Enter');
        const opened=evaluate<boolean>('document.getElementById('+JSON.stringify(opener)+').open');
        run('press','Escape');
        const restored=evaluate<boolean>('!document.getElementById('+JSON.stringify(opener)+').open && document.activeElement?.getAttribute("aria-controls")==='+JSON.stringify(opener));
        if(!opened||!restored)found.push({rule:'keyboard-dialog',page:evaluate<string>('document.querySelector("main>.active")?.id'),selector:'#'+opener,text:'鍵盤開啟、Esc 關閉或返回焦點失敗'});
      }
      for(const [i,issue] of found.entries()){
        if(issue.rule==='initial-content')run('open',pathToFileURL(path).href);
        else evaluate('document.querySelectorAll(".toc a").forEach(a=>{if(a.hash==='+JSON.stringify('#'+issue.page)+')a.click()})');
        // 卡號頁 id 以數字開頭（例如 11-1），'#11-1' 不是合法選擇器：開頭的 #id 改用 getElementById 找，其餘照原選擇器
        evaluate('(()=>{const s='+JSON.stringify(issue.selector)+';const m=/^#([^\\s.>[:]+)\\s*(.*)$/.exec(s);const root=m?document.getElementById(m[1]):document;const el=m?(m[2]?root?.querySelector(m[2]):root):document.querySelector(s);if(el){el.dispatchEvent(new CustomEvent("show-ledger-target",{bubbles:true}));el.scrollIntoView({block:"center"})}})()');
        mkdirSync(evidence,{recursive:true});
        issue.screenshot=join(evidence,width+'-'+(i+1)+'-'+issue.rule+'.png');
        run('screenshot',issue.screenshot);
      }
      errors.push(...found);
    }
    return errors;
  } finally {run('close');}
}
