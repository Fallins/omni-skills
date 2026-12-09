import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ImageEntry } from './plan-images.ts';

export const MANIFEST_FILE = 'images.json';

export const isPlanRelativeFile = (s: unknown): s is string =>
  typeof s === 'string' && !!s.trim() && !/[\\:\x00-\x1f\x7f]/.test(s) && !s.split('/').some(p => !p || p === '.' || p === '..' || p === '~');

/** 拒絕符號連結，包括指向另一版圖冊或尚不存在目的地的連結。 */
export function planJsonPath(dir: string, file: string, label: string): string {
  if (!isPlanRelativeFile(file) || !/\.json$/i.test(file) || /[%?#]/.test(file) || file.split('/').some(p => p.startsWith('.'))) {
    throw new Error(label + '要使用計畫內的相對 JSON 路徑');
  }
  let path = dir;
  for (const part of file.split('/')) {
    path = join(path, part);
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(label + '路徑不能經過符號連結');
  }
  return path;
}

/** New PO Plan workspaces opt in at init. Other callers and archived versions keep their format. */
export function hasPoDeliveryPolicy(dir: string, file: string, ticket: string): boolean {
  if (!/^[A-Z][A-Z0-9]+-\d+$/.test(ticket)) return false;
  const name = basename(file);
  const revision = /^(?:.*-)?plan\.([a-z0-9][a-z0-9_-]{0,39})\.json$/.exec(name)?.[1];
  const record = ticket.toLowerCase() + '-po-log' + (revision ? '.' + revision : '') + '.json';
  if (!existsSync(join(dir, record))) return false;
  const data = JSON.parse(readFileSync(planJsonPath(dir, record, 'PO Plan 工作紀錄'), 'utf8'));
  if (data?.deliveryPolicy !== 1 || data.ticket !== ticket || data.planFile !== name) return false;
  if (data.schemaVersion !== 1) throw new Error('PO Plan 工作紀錄版次不符');
  return true;
}

export const manifestPath = (dir: string, file = MANIFEST_FILE) => planJsonPath(dir, file, '圖片清單');

export function loadManifest(dir: string, file?: string): ImageEntry[] {
  const path = manifestPath(dir, file);
  if (!existsSync(path)) {
    if (file !== undefined) throw new Error('找不到指定的圖片清單');
    return [];
  }
  const images: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(images) || !images.every(image => image && isPlanRelativeFile(image.file) && typeof image.screen === 'string')) {
    throw new Error('圖片清單應為已登記圖檔的陣列');
  }
  return images;
}
