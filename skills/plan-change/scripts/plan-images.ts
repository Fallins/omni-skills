/**
 * 圖片清單（計畫旁的 images.json）：每張設計稿是哪個畫面、哪個裝置、哪個版本，由腳本登記，不靠圖說手寫。
 * 同一個資料夾的計畫共用這份清單。已登記的圖不能悄悄改寫：內容或登記資料不同時要給 --replace 理由，舊紀錄留在 history。
 * 計畫裡的每張圖都要先登記；檔案內容和登記時不同（例如被覆蓋）會擋下。
 * 同一份計畫裡 Figma 設計稿版本不一致、版本未知、或同一張圖用在多張工作卡，給警告。
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize } from 'node:path';
import type { Device, Figure, Plan, PlanIssue } from './plan-schema.ts';
import { DEVICES, DEVICE_LABEL, resolveDesignNode } from './plan-schema.ts';

import { loadManifest, manifestPath } from './plan-files.ts';
export { loadManifest, MANIFEST_FILE } from './plan-files.ts';
export const ORIGINS = ['figma', 'spec', 'capture', 'other'] as const;
export type Origin = (typeof ORIGINS)[number];
const ORIGIN_LABEL: Record<Origin, string> = { figma: 'Figma', spec: '規格附圖', capture: '畫面截圖', other: '其他' };

export interface ImageEntry {
  file: string;
  /** 畫面名稱，例如「一般首頁」 */
  screen: string;
  device: Device;
  origin: Origin;
  /** 版本：Figma 版本號、規格版本或截圖時的 commit */
  version: string;
  /** 來源連結或節點，例如 Figma 節點網址 */
  source?: string;
  sha256: string;
  /** 被 --replace 取代的舊紀錄，新的在前 */
  history?: { screen: string; device: Device; origin: Origin; version: string; source?: string; sha256: string; reason: string }[];
}

/** 版本寫這個表示查不到；不參與版本是否一致的比較，另外警告。 */
export const UNKNOWN_VERSION = 'unknown';

const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

/**
 * 登記一張圖；檔案要在計畫旁，裝置與來源用固定詞彙。
 * 已登記過：內容與登記資料都一樣就沿用；有任何不同要給 replace 理由，否則擋下，避免把別人查過的版本改掉。
 */
export function addImage(dir: string, input: Omit<ImageEntry, 'sha256' | 'history'>, replace?: string, file?: string): ImageEntry {
  if (!input.file || isAbsolute(input.file) || normalize(input.file).startsWith('..')) throw new Error('--file 要是計畫旁的相對路徑');
  const path = join(dir, input.file);
  if (!existsSync(path)) throw new Error(`找不到檔案：${input.file}`);
  if (!input.screen?.trim()) throw new Error('--screen 不能空白');
  if (!DEVICES.includes(input.device)) throw new Error(`--device 只能是 ${DEVICES.join('、')}`);
  if (!ORIGINS.includes(input.origin)) throw new Error(`--origin 只能是 ${ORIGINS.join('、')}`);
  if (!input.version?.trim()) throw new Error('--version 不能空白；不知道就寫 unknown');
  const output = manifestPath(dir, file);
  const images = existsSync(output) ? loadManifest(dir, file) : [];
  const existing = images.find((e) => e.file === input.file);
  // 沒給 --source 時沿用既有登記的來源
  const source = input.source ?? existing?.source;
  const entry: ImageEntry = { ...input, ...(source ? { source } : {}), screen: input.screen.trim(), version: input.version.trim(), sha256: sha256(path) };
  if (existing) {
    const fields = ['screen', 'device', 'origin', 'version', 'source', 'sha256'] as const;
    const changed = fields.filter((k) => (existing[k] ?? '') !== (entry[k] ?? ''));
    if (!changed.length) return existing;
    const was = changed.map((k) => `${k}：${k === 'sha256' ? '檔案內容不同' : `${existing[k] ?? '（空）'} → ${entry[k] ?? '（空）'}`}`).join('；');
    if (!replace?.trim()) throw new Error(`「${input.file}」已經登記過，這次不同（${was}）。沿用既有登記就不用再跑；確定要改，加 --replace <理由>`);
    const { history = [], ...previous } = existing;
    entry.history = [{ ...previous, reason: replace.trim() }, ...history];
  }
  const list = images.filter((e) => e.file !== input.file);
  list.push(entry);
  list.sort((a, b) => a.file.localeCompare(b.file));
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(list, null, 2)}\n`);
  return entry;
}

interface FigureRef {
  path: string;
  /** 工作卡代號；共通規則等章節為 undefined */
  work?: string;
  figure: Figure;
}

function figures(plan: Plan): FigureRef[] {
  const refs: FigureRef[] = [];
  plan.works.forEach((w, i) => w.figure && refs.push({ path: `works[${i}].figure`, work: w.id, figure: w.figure }));
  plan.shared.forEach((s, i) => s.figure && refs.push({ path: `shared[${i}].figure`, figure: s.figure }));
  if (plan.deploy?.figure) refs.push({ path: 'deploy.figure', figure: plan.deploy.figure });
  if (plan.commands?.figure) refs.push({ path: 'commands.figure', figure: plan.commands.figure });
  return refs;
}

export function checkImages(plan: Plan, dir: string, manifest: ImageEntry[]): { errors: PlanIssue[]; warnings: PlanIssue[] } {
  const errors: PlanIssue[] = [];
  const warnings: PlanIssue[] = [];
  const byFile = new Map(manifest.map((e) => [e.file, e]));
  const usedBy = new Map<string, string[]>();
  const figmaVersions = new Map<Device, Map<string, string[]>>();
  const unknown = new Map<Device, string[]>();
  for (const ref of figures(plan)) {
    ref.figure.images.forEach((img, i) => {
      const path = `${ref.path}.images[${i}]`;
      const entry = byFile.get(img.src);
      if (!entry) return void errors.push({ path, message: `「${img.src}」沒有登記；先執行 plan.ts image add 記下畫面、裝置與版本` });
      if (entry.device !== img.device) errors.push({ path, message: `裝置是 ${img.device}，但登記的是 ${entry.device}` });
      if (existsSync(join(dir, img.src)) && sha256(join(dir, img.src)) !== entry.sha256) {
        errors.push({ path, message: `「${img.src}」和登記時的內容不同（可能被覆蓋）；確認後用 image add --replace 重新登記` });
      }
      if (!ref.work) return;
      usedBy.set(img.src, [...(usedBy.get(img.src) ?? []), ref.work]);
      if (entry.version === UNKNOWN_VERSION) {
        unknown.set(entry.device, [...(unknown.get(entry.device) ?? []), ref.work]);
      } else if (entry.origin === 'figma') {
        const versions = figmaVersions.get(entry.device) ?? new Map<string, string[]>();
        versions.set(entry.version, [...(versions.get(entry.version) ?? []), ref.work]);
        figmaVersions.set(entry.device, versions);
      }
    });
  }
  for (const [file, works] of usedBy) {
    const unique = [...new Set(works)];
    if (unique.length > 1) warnings.push({ path: 'figures', message: `同一張圖「${file}」用在多張工作卡：${unique.join('、')}；確認不是拿來湊數` });
  }
  for (const [device, versions] of figmaVersions) {
    if (versions.size > 1) {
      const detail = [...versions].map(([v, works]) => `${v}（${[...new Set(works)].join('、')}）`).join('；');
      warnings.push({ path: 'figures', message: `${DEVICE_LABEL[device]}的 Figma 設計稿版本不一致：${detail}` });
    }
  }
  for (const [device, works] of unknown) {
    warnings.push({ path: 'figures', message: `${DEVICE_LABEL[device]}有 ${works.length} 張圖版本未知（${[...new Set(works)].join('、')}）；查得到就用 --replace 重新登記版本` });
  }
  return { errors, warnings };
}

/** 圖說後面自動加的版本說明，例如「行動版：Figma 2426…；PC：Figma 2425…」。 */
export function figureVersionNote(figure: Figure, manifest: ImageEntry[]): string {
  const parts = figure.images
    .map((img) => manifest.find((e) => e.file === img.src))
    .filter((e): e is ImageEntry => Boolean(e))
    .map((e) => `${DEVICE_LABEL[e.device]}：${ORIGIN_LABEL[e.origin]} ${e.version}`);
  return [...new Set(parts)].join('；');
}

/** 只採用這個群組的明確綁定。同一節點有不同匯出版本時，需要版本或檔案才能消除歧義。 */
export function designImages(ref: string, images: readonly ImageEntry[]): ImageEntry[] {
  const node = resolveDesignNode(ref, images);
  if (!node) return [];
  const alias = !/^https?:/i.test(ref);
  const version = alias ? null : new URL(node.url).searchParams.get('version-id');
  let matches = images.filter(image => {
    const source = image.origin === 'figma' && image.source ? resolveDesignNode(image.source) : undefined;
    if (source?.fileKey !== node.fileKey || source.nodeId !== node.nodeId) return false;
    const savedVersion = new URL(source.url).searchParams.get('version-id') ?? image.version;
    return !version || version === savedVersion;
  });
  if (alias) matches = matches.filter(image => image.file === ref || image.screen === ref || ('id' in image && image.id === ref));
  const versions = new Set(matches.map(image => new URL(resolveDesignNode(image.source!)!.url).searchParams.get('version-id') ?? image.version));
  return versions.size === 1 ? matches : [];
}
