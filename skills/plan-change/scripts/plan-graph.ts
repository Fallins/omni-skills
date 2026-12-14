/**
 * 工作之間的依賴：算批次、找循環、決定同一批裡的順序。分批流程圖的版面在 plan-batch-flow.ts。
 * 撰寫者只填「要等哪些工作」；批次與順序都由這裡決定，同一份輸入永遠得到同一個結果。
 */

export interface Dependency {
  /** 要等的工作代號 */
  id: string;
  /** 等的是什麼（例如「導覽資料」） */
  note: string;
  /** true：開工不用等，串接或驗收時才需要 */
  later?: boolean;
  /** true：只等對方先交付一部分（note 寫是哪一部分），之後可以和對方同時做。不能和 later 同時用 */
  part?: boolean;
  /** 依據：要含「原文」引文，腳本會到原始資料核對 */
  basis?: string;
}

export interface GraphNode {
  id: string;
  name: string;
  stars: number;
  dependsOn: Dependency[];
}

/** 找出依賴裡的循環；回傳每個循環經過的代號。 */
export function findCycles(nodes: GraphNode[]): string[][] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const state = new Map<string, 'visiting' | 'done'>();
  const cycles: string[][] = [];
  const stack: string[] = [];
  const visit = (id: string) => {
    state.set(id, 'visiting');
    stack.push(id);
    for (const dep of byId.get(id)?.dependsOn ?? []) {
      if (!byId.has(dep.id)) continue;
      const s = state.get(dep.id);
      if (s === 'visiting') cycles.push([...stack.slice(stack.indexOf(dep.id)), dep.id]);
      else if (!s) visit(dep.id);
    }
    stack.pop();
    state.set(id, 'done');
  };
  for (const n of nodes) if (!state.has(n.id)) visit(n.id);
  return cycles;
}

/** 開工前要等整項的依賴（不含串接時才要、只等一部分的）。 */
export const isHard = (d: Dependency) => !d.later && !d.part;

/**
 * 批次：不用等任何工作的是第 1 批；其餘是「開工前要等的工作」最晚那批再加 1。
 * 只等一部分的也一樣排在對方的下一批：對方交出那部分之前沒辦法開工。之後兩項可以同時做，由完成批次與「可同時做」表達。
 * 串接時才要的依賴不影響批次。
 */
export function computeStages(nodes: GraphNode[]): Map<string, number> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const stage = new Map<string, number>();
  const resolve = (id: string, seen: Set<string>): number => {
    const cached = stage.get(id);
    if (cached) return cached;
    if (seen.has(id)) return 1;
    seen.add(id);
    const deps = (byId.get(id)?.dependsOn ?? []).filter((d) => !d.later && byId.has(d.id));
    const value = Math.max(1, ...deps.map((d) => resolve(d.id, seen) + 1));
    stage.set(id, value);
    return value;
  };
  for (const n of nodes) resolve(n.id, new Set());
  return stage;
}

/**
 * 最早可完成的批次：所有依賴（含串接時才要的）都完成後才算完成。
 * 每項工作假設在一批內做完，所以要等的工作在第 n 批完成，這項最早第 n+1 批完成；且不早於開工批次。
 * 只等一部分的依賴，對方交出那部分就夠，不影響完成批次。
 */
export function computeFinishStages(nodes: GraphNode[]): Map<string, number> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const start = computeStages(nodes);
  const finish = new Map<string, number>();
  const resolve = (id: string, seen: Set<string>): number => {
    const cached = finish.get(id);
    if (cached) return cached;
    if (seen.has(id)) return start.get(id) ?? 1;
    seen.add(id);
    const deps = (byId.get(id)?.dependsOn ?? []).filter((d) => !d.part && byId.has(d.id));
    const value = Math.max(start.get(id) ?? 1, ...deps.map((d) => resolve(d.id, seen) + 1));
    finish.set(id, value);
    return value;
  };
  for (const n of nodes) resolve(n.id, new Set());
  return finish;
}

/** 同一批裡的順序：依前一批父節點的平均位置排，減少線條交叉；平手時照原本順序。 */
export function orderColumns(nodes: GraphNode[], stages: Map<string, number>): string[][] {
  const columns: string[][] = [];
  for (const n of nodes) {
    const s = stages.get(n.id) ?? 1;
    (columns[s - 1] ??= []).push(n.id);
  }
  const position = new Map<string, number>();
  columns.forEach((col, c) => {
    if (c > 0) {
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const weight = (id: string) => {
        const parents = (byId.get(id)?.dependsOn ?? []).filter((d) => isHard(d) && position.has(d.id));
        return parents.length ? parents.reduce((sum, d) => sum + (position.get(d.id) ?? 0), 0) / parents.length : Number.MAX_SAFE_INTEGER;
      };
      const original = new Map(col.map((id, i) => [id, i]));
      col.sort((a, b) => weight(a) - weight(b) || (original.get(a) ?? 0) - (original.get(b) ?? 0));
    }
    col.forEach((id, i) => position.set(id, i));
  });
  return columns;
}

/** 批次用圈號：①②③…（最多 ⑳）。 */
export const circled = (n: number) => (n >= 1 && n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : String(n));

/** 代號依數字逐段排序：T2 < T10，7-9 < 7-10 < 8-1。 */
export function compareIds(a: string, b: string): number {
  const parts = (id: string) => (id.match(/\d+/g) ?? []).map(Number);
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1);
  return a.localeCompare(b);
}

/** 連續代號壓成區間：T2、T3、T4、T5 → T2–T5；7-3、7-4、7-5 → 7-3–7-5。 */
export function compressCodes(ids: string[]): string[] {
  const num = (id: string) => Number(id.match(/(\d+)$/)?.[1] ?? 0);
  const prefix = (id: string) => id.replace(/\d+$/, '');
  const sorted = [...ids].sort((a, b) => prefix(a).replace(/\d+/g, '').localeCompare(prefix(b).replace(/\d+/g, '')) || compareIds(a, b));
  const out: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && prefix(sorted[j + 1]) === prefix(sorted[i]) && num(sorted[j + 1]) === num(sorted[j]) + 1) j += 1;
    out.push(j - i >= 2 ? `${sorted[i]}–${sorted[j]}` : sorted.slice(i, j + 1).join('、'));
    i = j + 1;
  }
  return out;
}

/** 批次顏色（莫蘭迪色系：霧藍、灰綠、豆沙、灰紫、奶茶，色碼在 plan-ui 的 UI_TOKENS）：第 1–5 批各一色，第 6 批以後用一般文字顏色。分批流程圖的批次底色、標題與色條共用。 */
export const STAGE_COLORS = ['var(--stage-1)', 'var(--stage-2)', 'var(--stage-3)', 'var(--stage-4)', 'var(--stage-5)'] as const;

/** 批次的 CSS class；超過已定義的顏色就不加，沿用一般文字顏色。 */
export const stageClass = (stage: number) => (stage >= 1 && stage <= STAGE_COLORS.length ? `s${stage}` : '');
