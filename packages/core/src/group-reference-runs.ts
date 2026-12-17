/* Groups one sibling list of plan nodes into the reference runs they start. */

import type { PlanAttribution, PortableRenderNode, ReferenceAttribution } from './types.js';

/**
 * Consecutive siblings that share a reference with no plan node of its own:
 * a Fragment, a Slot, a composed Component or Experience Template, or a nested
 * Experience. `items` holds the siblings and any runs nested inside this one.
 */
export interface ReferenceRun {
  kind: 'run';
  key: string;
  reference: ReferenceAttribution;
  items: ReferenceRunItem[];
}

/** A plain node, or a run of siblings that share a reference. */
export type ReferenceRunItem = { kind: 'node'; node: PortableRenderNode } | ReferenceRun;

interface RunRoot {
  key: string;
  reference: ReferenceAttribution;
}

interface Entry {
  node: PortableRenderNode;
  roots: RunRoot[];
}

/**
 * Group one sibling list into nested runs. It does not recurse into
 * `node.slots`: renderers call it again per slot with the same plan
 * attribution.
 *
 * A node's run roots are the keys in `attribution.roots` whose record exists
 * and has no `nodeId`, outermost first. The node's own node-backed reference
 * therefore never forms a run. Consecutive siblings that share a root at one
 * depth form one run, and grouping continues on the next depth inside it.
 * Unknown keys and unattributed nodes become plain node items. Never throws
 * and never mutates its inputs.
 */
export function groupReferenceRuns(
  nodes: PortableRenderNode[],
  attribution: PlanAttribution | undefined
): ReferenceRunItem[] {
  const references = attribution?.references ?? {};
  return group(
    nodes.map((node) => ({ node, roots: runRoots(node, references) })),
    0
  );
}

function runRoots(
  node: PortableRenderNode,
  references: Record<string, ReferenceAttribution>
): RunRoot[] {
  const roots: RunRoot[] = [];
  for (const key of node.attribution?.roots ?? []) {
    const reference = Object.hasOwn(references, key) ? references[key] : undefined;
    if (reference === undefined) continue;
    if ('nodeId' in reference && reference.nodeId !== undefined) continue;
    roots.push({ key, reference });
  }
  return roots;
}

function group(entries: Entry[], depth: number): ReferenceRunItem[] {
  const items: ReferenceRunItem[] = [];
  let run: { root: RunRoot; members: Entry[] } | undefined;
  const flush = () => {
    if (!run) return;
    const { root, members } = run;
    items.push({ kind: 'run', ...root, items: group(members, depth + 1) });
    run = undefined;
  };
  for (const entry of entries) {
    const root = entry.roots[depth];
    if (root === undefined) {
      flush();
      items.push({ kind: 'node', node: entry.node });
    } else if (run?.root.key === root.key) {
      run.members.push(entry);
    } else {
      flush();
      run = { root, members: [entry] };
    }
  }
  flush();
  return items;
}
