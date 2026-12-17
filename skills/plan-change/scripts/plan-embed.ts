/**
 * 把另一份手寫 HTML（例如導讀）原樣放進計畫書的一頁：內容放在 shadow root 裡，兩邊的樣式互不影響。
 * 計畫只記檔案路徑；版面、文字與圖片都照原檔，不套計畫書的格式限制。
 */
/// <reference lib="dom" />

/** 原檔的 html、body、:root 規則改套到外框；只看寬度的 @media 改成依外框寬度判斷，放進較窄的正文欄也照原檔的斷點排版。 */
export function embedCss(css: string): string {
  const widths = /^\s*(?:only\s+)?(?:screen\s+and\s*)?(\(\s*(?:max|min)-width\s*:\s*[\d.]+(?:px|em|rem)\s*\)(?:\s*and\s*\(\s*(?:max|min)-width\s*:\s*[\d.]+(?:px|em|rem)\s*\))*)\s*$/i;
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@media([^{};]*)\{/gi, (whole, query: string) => {
      const m = widths.exec(query);
      return m ? '@container ' + m[1] + '{' : whole;
    })
    .replace(/(^|[{};])(\s*)([^{};\s@][^{};]*?)\{/g, (_whole, before: string, space: string, selectors: string) =>
      before + space + selectors.split(',').map(s => s.replace(/^(\s*)(?:html|body|:root)(?=$|[\s>+~])/i, '$1:host')).join(',') + '{');
}

export interface EmbeddedDocument {
  /** 放進頁面的外框與內容 */
  markup: string;
  /** 原檔內的 id，頁內連結用 */
  ids: string[];
}

/**
 * 取出原檔的樣式、body 與內嵌程式。程式另存為資料，由 bindEmbeds 以內容範圍代替 document 執行；
 * print 版不帶程式。外部程式（script src）不載入。
 */
export function embedDocument(html: string, opts: { print?: boolean } = {}): EmbeddedDocument {
  const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map(m => m[1]);
  const body = /<body\b[^>]*>([\s\S]*)<\/body\s*>/i.exec(html)?.[1] ?? html.replace(/<head\b[\s\S]*?<\/head\s*>/i, '');
  const scripts: string[] = [];
  const content = body
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '')
    .replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (_whole, attrs: string, code: string) => {
      const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase();
      if (!/\bsrc\s*=/i.test(attrs) && (!type || type === 'text/javascript' || type === 'application/javascript') && code.trim()) scripts.push(code);
      return '';
    })
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
  if (/<\/template\b/i.test(content)) throw new Error('嵌入的 HTML 不能含 template 結尾標籤');
  const ids = [...content.matchAll(/\sid\s*=\s*"([^"]+)"/gi)].map(m => m[1]);
  const css = ':host{all:initial;display:block}[data-embed-root]{container-type:inline-size}' + styles.map(embedCss).join('\n') + '\n:host{display:block}';
  const data = !opts.print && scripts.length
    ? '<script type="application/json" data-embed-scripts>' + JSON.stringify(scripts).replace(/</g, '\\u003c') + '</script>' : '';
  return {
    markup: '<div class="plan-embed" data-plan-embed><template shadowrootmode="open"><style>' + css + '</style><div data-embed-root>' + content + '</div></template>' + data + '</div>',
    ids,
  };
}

/** 計畫書這一側的樣式：目錄裡可點的分組標題、嵌入外框，以及閱讀層下方收合的原卡。 */
export const EMBED_CSS = `
.toc a.toc-sub{margin:var(--s3) 0 var(--s1);font-weight:var(--medium)}
.plan-embed{display:block;margin-top:var(--s4)}
.original-card{margin-top:var(--s6);border-top:1px solid var(--line);padding-top:var(--s3)}
.original-card>summary{cursor:pointer;font-size:var(--group);font-weight:var(--medium)}
.original-card[open]>summary{margin-bottom:var(--s4)}
`;

/**
 * 頁面程式：補上不支援 declarative shadow DOM 的瀏覽器、執行原檔程式，並處理嵌入內容的頁內連結。
 * 連到嵌入內容的 id 時先切到該頁再捲到目標；連到計畫書本身的 id 交給計畫書的切頁。
 */
export function bindEmbeds(): void {
  const roots = new Map<HTMLElement, ShadowRoot>();
  for (const host of Array.from(document.querySelectorAll<HTMLElement>('[data-plan-embed]'))) {
    let root = host.shadowRoot;
    const template = host.querySelector<HTMLTemplateElement>(':scope > template');
    if (!root && template) {
      root = host.attachShadow({ mode: 'open' });
      root.append(template.content.cloneNode(true));
      template.remove();
    }
    if (root) roots.set(host, root);
  }
  const jump = (id: string) => {
    const a = document.createElement('a');
    a.href = '#' + id;
    a.hidden = true;
    document.body.append(a);
    a.click();
    a.remove();
  };
  /** 回傳 0：找不到；1：同一頁；2：切了頁 */
  const reveal = (id: string): number => {
    for (const [host, root] of roots) {
      const target = root.getElementById(id);
      if (!target) continue;
      const page = host.closest<HTMLElement>('.page');
      const moved = !!page && !page.classList.contains('active');
      if (moved) jump(page.id);
      target.scrollIntoView({ block: 'start' });
      return moved ? 2 : 1;
    }
    return 0;
  };
  for (const [host, root] of roots) {
    // 嵌入內容的圖片可點開燈箱（燈箱在 planPager，收 data-zoom）；連結或按鈕裡的圖保留原本的動作
    if (document.getElementById('reader-gallery')) {
      for (const image of Array.from(root.querySelectorAll<HTMLElement>('img,[style*="background-image"]'))) {
        if (image.closest('a,button,summary')) continue;
        // 一個 figure 放多張圖時，圖說緊接在各自的圖後面
        const next = image.nextElementSibling;
        const caption = (next?.tagName === 'FIGCAPTION' ? next : image.closest('figure')?.querySelector('figcaption'))?.cloneNode(true) as HTMLElement | undefined;
        caption?.querySelectorAll('a').forEach(a => a.remove());
        const label = caption?.textContent?.trim() || image.getAttribute('alt')?.trim() || '圖片';
        image.dataset.zoom = label;
        image.tabIndex = 0;
        image.setAttribute('role', 'button');
        image.setAttribute('aria-haspopup', 'dialog');
        image.setAttribute('aria-label', '放大圖片：' + label);
        image.style.cursor = 'zoom-in';
      }
      root.addEventListener('keydown', (event) => {
        const e = event as KeyboardEvent;
        const image = (e.target as Element | null)?.closest?.<HTMLElement>('[data-zoom]');
        if (!image || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        image.click();
      });
    }
    root.addEventListener('click', (event) => {
      const e = event as MouseEvent;
      const a = (e.target as Element | null)?.closest?.('a[href^="#"]');
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      let id = '';
      try { id = decodeURIComponent(a.getAttribute('href')!.slice(1)); } catch { return; }
      if (!id) return;
      e.preventDefault();
      const shown = reveal(id);
      if (!shown) {
        if (document.getElementById(id)) jump(id);
        return;
      }
      try {
        if (shown === 2) history.replaceState(null, '', '#' + id);
        else history.pushState(null, '', '#' + id);
      } catch {
        // 沙箱框架可能不准改網址
      }
    });
    const data = host.querySelector(':scope > script[data-embed-scripts]');
    if (!data?.textContent) continue;
    const scoped = new Proxy(document, {
      get(target, key) {
        const own: object = key in root ? root : target;
        const value = Reflect.get(own, key);
        return typeof value === 'function' ? value.bind(own) : value;
      },
    });
    for (const code of JSON.parse(data.textContent) as string[]) {
      try {
        new Function('document', code)(scoped);
      } catch (error) {
        console.error(error);
      }
    }
  }
  const fromUrl = () => {
    let id = '';
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    if (id && !document.getElementById(id) && reveal(id) === 2) {
      try { history.replaceState(null, '', '#' + id); } catch { /* 沙箱框架 */ }
    }
  };
  window.addEventListener('hashchange', fromUrl);
  window.addEventListener('popstate', fromUrl);
  fromUrl();
}
