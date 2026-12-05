import type {Api} from './plan-schema.ts';
import {contents,elements,type Element} from './plan-html-tree.ts';
import type {ApiSnapshot} from './plan-po.ts';

// Examples establish presence only. Exact section labels bind each JSON example to its message direction.
const directions = new Map([
  ['請求範例','request'],['request example','request'],
  ['回應範例','response'],['response example','response'],
  ['事件範例','event'],['event example','event'],
]);

function collectPaths(value: unknown, path: string, target: Set<string>): void {
  target.add(path);
  if (Array.isArray(value)) {
    for (const item of value) collectPaths(item,path+'[]',target);
  } else if (value && typeof value === 'object') {
    for (const [key,item] of Object.entries(value)) {
      // Literal dots and brackets in a property name are not path separators.
      if (/^[\w-]+$/.test(key)) collectPaths(item,path+'.'+key,target);
    }
  }
}

type FieldState = 'present' | 'absent' | 'unknown';
const schemaDirections = new Map([
  ['請求 json schema','request'],['request json schema','request'],
  ['回應 json schema','response'],['response json schema','response'],
  ['事件 json schema','event'],['event json schema','event'],
]);
const record = (value: unknown): value is Record<string,unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

// Interpret only literal properties, homogeneous arrays and explicitly closed objects.
// Composition, references and extensions need a full schema resolver.
function schemaField(schema: unknown, parts: string[]): FieldState {
  if (!parts.length) return 'present';
  if (!record(schema) || Object.keys(schema).some(k => ![
    'type','properties','items','additionalProperties','required','description','title','examples',
  ].includes(k))) return 'unknown';
  const [part,...rest] = parts;
  if (part === '[]') return schema.type === 'array' && schema.items ? schemaField(schema.items,rest) : 'unknown';
  if (schema.type !== 'object') return 'unknown';
  if (record(schema.properties) && Object.hasOwn(schema.properties,part)) return schemaField(schema.properties[part],rest);
  return schema.additionalProperties === false ? 'absent' : 'unknown';
}

const headingLevel = (node: Element) => /^h[1-6]$/.test(node.tag) ? Number(node.tag[1]) : 0;
const operationTitle = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|WS) \/\S*$/;

// Accept flat operation sections with adjacent direction/JSON pairs. Qualifiers, repeated
// operations or alternative bodies require a selector that the work resource does not carry.
function operationBlocks(api: Api, html: string): Element[] {
  if (!api.method) return [];
  const root = elements(html)[0]?.parent;
  if (!root || root.parts.some(part => typeof part === 'string' && part.trim())) return [];
  const nodes = root.children;
  const headings = nodes.filter(node => headingLevel(node) && operationTitle.test(contents(node)));
  const target = headings.filter(node => contents(node) === api.method + ' ' + api.path);
  if (target.length !== 1) return [];
  const level = headingLevel(target[0]);
  if (headings.some(node => headingLevel(node) !== level)) return [];
  const first = headings[0].index - 1;
  // A single plain document title may precede the operation list. Other enclosing sections
  // could select a response status, representation, or version.
  if (first) {
    const title = nodes[0], label = contents(title);
    const namedDocument = label === api.name || /^(?:API(?: reference)?|[\p{L} ]+(?:服務| service))$/iu.test(label);
    if (first !== 1 || !headingLevel(title) || headingLevel(title) >= level || !namedDocument) return [];
  }
  const boundaries = nodes.slice(first).filter(node => headingLevel(node) && headingLevel(node) <= level);
  if (boundaries.length !== headings.length) return [];
  const start = target[0].index;
  const next = headings[headings.indexOf(target[0]) + 1];
  const body = nodes.slice(start, next ? next.index - 1 : undefined);
  // Attributes or extra elements may scope a body to a status/media variant.
  const plain = (node: Element) => !Object.keys(node.attrs).length;
  if (!plain(target[0]) || target[0].children.length) return [];
  for (let i = 0; i < body.length; i += 2) {
    const heading = body[i], pre = body[i+1];
    const label = contents(heading).toLowerCase();
    if (headingLevel(heading) !== level + 1 || !plain(heading) || heading.children.length ||
        (!directions.has(label) && !schemaDirections.has(label))) return [];
    if (pre?.tag !== 'pre' || !plain(pre) || pre.children.length > 1 ||
        pre.children.some(child => child.tag !== 'code' || !plain(child) || child.children.length)) return [];
  }
  return body;
}

export function contractFields(api: Api, snapshot?: ApiSnapshot) {
  const paths = new Set<string>();
  const schemas = new Map<string,unknown>();
  const seen = new Set<string>(), ambiguous = new Set<string>();
  if (api.spec && api.spec === snapshot?.spec && snapshot.sourceVersion.trim()) {
    const blocks = operationBlocks(api,snapshot.html);
    for (let i=0; i<blocks.length; i+=2) {
      const label = contents(blocks[i]).toLowerCase();
      const example = directions.get(label), schema = schemaDirections.get(label);
      const direction = (example ?? schema)!;
      const kind = direction + (example ? ':example' : ':schema');
      if (seen.has(kind)) ambiguous.add(direction);
      seen.add(kind);
      try {
        const payload: unknown = JSON.parse(contents(blocks[i+1]));
        if (example) collectPaths(payload,example,paths);
        if (schema) schemas.set(schema,payload);
      } catch { ambiguous.add(direction); }
    }
  }
  function qualified(path: string): FieldState {
    const [dir,...parts] = path.replaceAll('[]','.[]').split('.');
    if (ambiguous.has(dir)) return 'unknown';
    const state = schemaField(schemas.get(dir),parts);
    if (paths.has(path)) return state === 'absent' ? 'unknown' : 'present';
    return state;
  }
  return (field: string): FieldState => {
    if (/^(request|response|event)\./.test(field)) return qualified(field);
    return 'unknown';
  };
}
