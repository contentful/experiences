import type {
  PortableRenderNode,
  PortableRenderPlan,
  ReferenceAttribution,
} from '@contentful/experiences-sdk-core';

/** Hand-built plans, so wrapper tests do not depend on a source map. */
export const records = {
  experience: {
    key: 'experience',
    kind: 'Experience',
    id: 'home',
    entityId: 'home',
    variantId: 'v',
  },
  'template-1': { key: 'template-1', kind: 'ExperienceTemplate', id: 'page', nodeId: 't' },
  'slot-1': { key: 'slot-1', kind: 'Slot', id: 'content' },
  'component-1': { key: 'component-1', kind: 'Component', id: 'hero', nodeId: 'h' },
  'fragment-1': {
    key: 'fragment-1',
    kind: 'ExperienceFragment',
    id: 'frag',
    entityId: 'frag',
    variantId: 'v',
  },
  'component-2': { key: 'component-2', kind: 'Component', id: 'banner', nodeId: 'b' },
  'slot-2': { key: 'slot-2', kind: 'Slot', id: 'actions' },
  'fragment-2': {
    key: 'fragment-2',
    kind: 'ExperienceFragment',
    id: 'frag2',
    entityId: 'frag2',
    variantId: 'v',
  },
  'component-3': { key: 'component-3', kind: 'Component', id: 'button', nodeId: 'x' },
} satisfies Record<string, ReferenceAttribution>;

export function makeNode(
  id: string,
  nodeId: string,
  roots: string[],
  slots: Record<string, PortableRenderNode[]> = {},
  slotKeys: Record<string, string> = {},
  kind: 'component' | 'experienceTemplate' = 'component'
): PortableRenderNode {
  return {
    nodeId,
    registration: { kind, id },
    props: { content: {}, design: {}, designRaw: {} },
    slots,
    attribution: { keys: roots, roots, slots: slotKeys },
  };
}

export function makePlan(
  nodes: PortableRenderNode[],
  options: {
    references?: Record<string, ReferenceAttribution>;
    experience?: string | null;
    identity?: string | null;
  } = {}
): PortableRenderPlan {
  const { references = records, experience = 'experience', identity = 'plan-id' } = options;
  return {
    nodes,
    metadata: {},
    debug: false,
    diagnostics: [],
    attribution: {
      references,
      ...(experience === null ? {} : { experience }),
      ...(identity === null ? {} : { identity }),
    },
  };
}

/** The ADR's option 1 plan: nine nested references. */
export function adrPlan(): PortableRenderPlan {
  const button = makeNode('button', 'x', ['slot-2', 'fragment-2', 'component-3']);
  const banner = makeNode(
    'banner',
    'b',
    ['slot-1', 'fragment-1', 'component-2'],
    { actions: [button] },
    { actions: 'slot-2' }
  );
  const hero = makeNode('hero', 'h', ['slot-1', 'component-1']);
  const page = makeNode(
    'page',
    't',
    ['template-1'],
    { content: [hero, banner] },
    { content: 'slot-1' },
    'experienceTemplate'
  );
  return makePlan([page]);
}
