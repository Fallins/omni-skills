export type Element = {
  tag: string;
  attrs: Record<string, string>;
  parent?: Element;
  children: Element[];
  parts: (string | Element)[];
  index: number;
};
const voidTags = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decode(s: string): string {
  return s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, key: string) => {
    if (key[0] !== '#') return entities[key] ?? all;
    const cp = key[1]?.toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '�';
  });
}
/** Read generated HTML without executing embedded code or loading assets. Quoted '>' is part of an attribute. */
export function elements(html: string): Element[] {
  const root: Element = { tag: 'document', attrs: {}, children: [], parts: [], index: 1 };
  const stack = [root],
    nodes: Element[] = [];
  const tokens = /<!--[\s\S]*?-->|<![^>]*>|<\/?[a-z][\w:-]*(?:[^'"><]|"[^"]*"|'[^']*')*>|[^<]+|</gi;
  let match: RegExpExecArray | null;
  while ((match = tokens.exec(html))) {
    const raw = match[0],
      parent = stack.at(-1)!;
    if (raw.startsWith('<!')) continue;
    if (raw.startsWith('</')) {
      const tag = raw.slice(2, -1).trim().toLowerCase();
      const i = stack.findLastIndex((n) => n.tag === tag);
      if (i > 0) stack.length = i;
      continue;
    }
    if (!/^<[a-z]/i.test(raw)) {
      parent.parts.push(decode(raw));
      continue;
    }
    const tag = /^<([\w:-]+)/i.exec(raw)![1].toLowerCase(),
      attrs: Record<string, string> = Object.create(null);
    for (const a of raw
      .slice(tag.length + 1, -1)
      .matchAll(/([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
    }
    const node: Element = { tag, attrs, parent, children: [], parts: [], index: parent.children.length + 1 };
    nodes.push(node);
    parent.children.push(node);
    parent.parts.push(node);
    if (['script', 'style', 'textarea', 'title'].includes(tag)) {
      const end = new RegExp('</' + tag + '\\s*>', 'ig');
      end.lastIndex = tokens.lastIndex;
      const close = end.exec(html);
      node.parts.push(html.slice(tokens.lastIndex, close?.index ?? html.length));
      tokens.lastIndex = close ? end.lastIndex : html.length;
    } else if (!voidTags.has(tag) && !raw.endsWith('/>')) stack.push(node);
  }
  return nodes;
}
export const contents = (n: Element): string =>
  n.parts
    .map((p) => (typeof p === 'string' ? p : contents(p)))
    .join('')
    .trim();
