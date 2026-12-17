import { describe, expect, it } from 'vitest';

import { groupReferenceRuns } from './group-reference-runs';
import type { ReferenceRunItem } from './group-reference-runs';
import type {
  NodeAttribution,
  PlanAttribution,
  PortableRenderNode,
  ReferenceAttribution,
} from './types';

const REFERENCES: Record<string, ReferenceAttribution> = {
  exp: { key: 'exp', kind: 'Experience', id: 'page', entityId: 'page', variantId: 'default' },
  fragA: {
    key: 'fragA',
    kind: 'ExperienceFragment',
    id: 'fragA',
    entityId: 'fragA',
    variantId: 'default',
  },
  fragB: {
    key: 'fragB',
    kind: 'ExperienceFragment',
    id: 'fragB',
    entityId: 'fragB',
    variantId: 'default',
  },
  inline: { key: 'inline', kind: 'InlineExperienceFragment', id: 'inline' },
  slot: { key: 'slot', kind: 'Slot', id: 'content' },
  composed: { key: 'composed', kind: 'Component', id: 'card' },
  composedTemplate: { key: 'composedTemplate', kind: 'ExperienceTemplate', id: 'layout' },
  nested: {
    key: 'nested',
    kind: 'Experience',
    id: 'nestedPage',
    entityId: 'nestedPage',
    variantId: 'default',
  },
  own1: { key: 'own1', kind: 'Component', id: 'stub', nodeId: 'n1' },
  own2: { key: 'own2', kind: 'Component', id: 'stub', nodeId: 'n2' },
  own3: { key: 'own3', kind: 'Component', id: 'stub', nodeId: 'n3' },
  own4: { key: 'own4', kind: 'Component', id: 'stub', nodeId: 'n4' },
};

const PLAN: PlanAttribution = { references: REFERENCES, experience: 'exp' };

function node(nodeId: string, roots?: string[]): PortableRenderNode {
  return {
    nodeId,
    registration: { kind: 'component', id: 'stub' },
    props: { content: {}, design: {}, designRaw: {} },
    slots: {},
    ...(roots ? { attribution: { keys: ['exp', ...roots], roots, slots: {} } } : {}),
  };
}

/** Collapse items to a compact shape: node ids, and `[runKey, ...items]`. */
type Shape = string | [string, ...Shape[]];

function shape(items: ReferenceRunItem[]): Shape[] {
  return items.map((item) =>
    item.kind === 'node'
      ? (item.node.nodeId ?? '?')
      : ([item.key, ...shape(item.items)] as [string, ...Shape[]])
  );
}

describe('groupReferenceRuns', () => {
  it('returns an empty list for no nodes', () => {
    expect(groupReferenceRuns([], PLAN)).toEqual([]);
  });

  it('wraps a single node in its run and returns the record', () => {
    const n1 = node('n1', ['fragA', 'own1']);
    const items = groupReferenceRuns([n1], PLAN);
    expect(items).toEqual([
      {
        kind: 'run',
        key: 'fragA',
        reference: REFERENCES.fragA,
        items: [{ kind: 'node', node: n1 }],
      },
    ]);
    expect((items[0] as { reference: unknown }).reference).toBe(REFERENCES.fragA);
  });

  it('keeps the node-backed own reference out of runs', () => {
    const n1 = node('n1', ['own1']);
    expect(groupReferenceRuns([n1], PLAN)).toEqual([{ kind: 'node', node: n1 }]);
  });

  it('nests runs outermost first: Fragment inside Slot inside Fragment', () => {
    const nodes = [node('n1', ['fragA', 'slot', 'fragB', 'own1'])];
    expect(shape(groupReferenceRuns(nodes, PLAN))).toEqual([['fragA', ['slot', ['fragB', 'n1']]]]);
  });

  it('merges consecutive siblings of one Fragment into one run', () => {
    const nodes = [
      node('n1', ['fragA', 'own1']),
      node('n2', ['fragA', 'own2']),
      node('n3', ['fragA', 'own3']),
    ];
    expect(shape(groupReferenceRuns(nodes, PLAN))).toEqual([['fragA', 'n1', 'n2', 'n3']]);
  });

  it('splits a run at a sibling with other roots', () => {
    const nodes = [
      node('n1', ['fragA', 'own1']),
      node('n2', ['fragB', 'own2']),
      node('n3', ['fragA', 'own3']),
    ];
    expect(shape(groupReferenceRuns(nodes, PLAN))).toEqual([
      ['fragA', 'n1'],
      ['fragB', 'n2'],
      ['fragA', 'n3'],
    ]);
  });

  it('groups the inner depth inside a shared outer run', () => {
    const nodes = [
      node('n1', ['fragA', 'inline', 'own1']),
      node('n2', ['fragA', 'inline', 'own2']),
      node('n3', ['fragA', 'own3']),
      node('n4', ['fragA', 'fragB', 'own4']),
    ];
    expect(shape(groupReferenceRuns(nodes, PLAN))).toEqual([
      ['fragA', ['inline', 'n1', 'n2'], 'n3', ['fragB', 'n4']],
    ]);
  });

  it('splits runs at an unattributed sibling', () => {
    const nodes = [node('n1', ['fragA', 'own1']), node('plain'), node('n3', ['fragA', 'own3'])];
    expect(shape(groupReferenceRuns(nodes, PLAN))).toEqual([
      ['fragA', 'n1'],
      'plain',
      ['fragA', 'n3'],
    ]);
  });

  it('returns a plain node for attribution with no run roots', () => {
    const n1 = node('n1', []);
    expect(groupReferenceRuns([n1], PLAN)).toEqual([{ kind: 'node', node: n1 }]);
  });

  it('skips keys missing from references without throwing', () => {
    const nodes = [node('n1', ['gone', 'fragA', 'own1']), node('n2', ['gone'])];
    expect(shape(groupReferenceRuns(nodes, PLAN))).toEqual([['fragA', 'n1'], 'n2']);
  });

  it('ignores inherited object keys', () => {
    const nodes = [node('n1', ['toString', 'constructor'])];
    expect(shape(groupReferenceRuns(nodes, PLAN))).toEqual(['n1']);
  });

  it('returns plain nodes when attribution is undefined', () => {
    const nodes = [node('n1', ['fragA', 'own1']), node('n2', ['fragA', 'own2'])];
    expect(shape(groupReferenceRuns(nodes, undefined))).toEqual(['n1', 'n2']);
  });

  it('forms runs for composed layers that have no nodeId', () => {
    const nodes = [
      node('n1', ['composedTemplate', 'slot', 'composed', 'own1']),
      node('n2', ['composedTemplate', 'slot', 'composed', 'own2']),
      node('n3', ['composedTemplate', 'own3']),
    ];
    expect(shape(groupReferenceRuns(nodes, PLAN))).toEqual([
      ['composedTemplate', ['slot', ['composed', 'n1', 'n2']], 'n3'],
    ]);
  });

  it('treats a second Experience layer as an ordinary run', () => {
    const nodes = [node('n1', ['nested', 'own1']), node('n2', ['own2'])];
    const items = groupReferenceRuns(nodes, PLAN);
    expect(shape(items)).toEqual([['nested', 'n1'], 'n2']);
    expect(items[0]).toMatchObject({ kind: 'run', reference: { kind: 'Experience' } });
  });

  it('does not mutate its inputs', () => {
    const nodes = [node('n1', ['fragA', 'own1']), node('n2', ['fragA', 'own2'])];
    const before = JSON.parse(JSON.stringify({ nodes, PLAN })) as unknown;
    groupReferenceRuns(nodes, PLAN);
    expect({ nodes, PLAN }).toEqual(before);
  });

  it('is deterministic', () => {
    const nodes = [node('n1', ['fragA', 'slot', 'own1']), node('n2', ['fragB', 'own2'])];
    expect(groupReferenceRuns(nodes, PLAN)).toEqual(groupReferenceRuns(nodes, PLAN));
  });

  it('keeps the members of the three attribution shapes disjoint', () => {
    const plan: Required<PlanAttribution> = { references: {}, experience: 'exp', identity: 'id' };
    const reference: Required<ReferenceAttribution> = {
      key: 'k',
      kind: 'Experience',
      id: 'i',
      entityId: 'e',
      entityKindId: 'ek',
      optimizationId: 'o',
      variantId: 'v',
      variantIndex: 0,
      parentExperienceId: 'p',
      parentVariantId: 'pv',
      entryIds: [],
    };
    const nodeReference: Required<ReferenceAttribution> = {
      key: 'k',
      kind: 'Component',
      id: 'i',
      nodeId: 'n',
      entryIds: [],
    };
    const nodeAttribution: Required<NodeAttribution> = { keys: [], roots: [], slots: {} };

    const planKeys = Object.keys(plan);
    const referenceKeys = [...Object.keys(reference), ...Object.keys(nodeReference)];
    const nodeKeys = Object.keys(nodeAttribution);
    const overlap = (a: string[], b: string[]) => a.filter((key) => b.includes(key));

    expect(overlap(planKeys, referenceKeys)).toEqual([]);
    expect(overlap(planKeys, nodeKeys)).toEqual([]);
    expect(overlap(referenceKeys, nodeKeys)).toEqual([]);
    expect(planKeys).toContain('references');
    expect(referenceKeys).toContain('kind');
    expect(nodeKeys).toContain('roots');
  });
});
