import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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
