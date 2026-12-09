import type { Port, PoCopy } from './plan-po.ts';

export const COPY_DECISION_LABEL = { reuse:'沿用', split:'另開 key', pending:'待確認' } as const;

/** A plan's current key is not a PM decision. All HTML surfaces read this same record. */
export function copyPortState(item: PoCopy, port: Port) {
  const review = item.review?.[port];
  const adopted = item.keys[port] ?? '';
  const decision = review?.decision ?? 'pending';
  const newKey = decision === 'split' && adopted ? adopted : undefined;
  const keyState = decision === 'reuse' ? 'not-applicable' :
    newKey ? 'provided' : review ? 'missing' : 'unknown';
  return { review, adopted, decision, newKey, keyState } as const;
}
