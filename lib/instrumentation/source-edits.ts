import { createHash } from 'node:crypto';

import MagicString from 'magic-string';

export type SourceInsertion = [offset: number, text: string];

export interface SourceEditPlan {
  hash: string;
  insertions: SourceInsertion[];
}

export function sourceHash(source: string): string {
  return createHash('sha256').update(source).digest('hex');
}

export function applySourceEdits(source: string, file: string, plan: SourceEditPlan) {
  if (sourceHash(source) !== plan.hash) return;

  const output = new MagicString(source);
  for (const [offset, text] of plan.insertions) output.appendLeft(offset, text);
  return {
    source: output.toString(),
    map: output.generateMap({ source: file, includeContent: true, hires: true }),
  };
}
