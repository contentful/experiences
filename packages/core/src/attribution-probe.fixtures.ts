import type { ExperiencePayload } from './types.js';

export const REPEATED_FRAGMENT_PAYLOAD = {
  sys: {
    type: 'Experience',
    id: 'experience1',
  },
  nodes: [
    {
      component: {
        sys: {
          type: 'ResourceLink',
          linkType: 'Contentful:Component',
          urn: 'crn:contentful:::experience:spaces/$self/environments/$self/components/Section',
        },
      },
      id: 'node1',
      contentProperties: {},
      designProperties: {},
      slots: {
        children: [
          {
            component: {
              sys: {
                type: 'ResourceLink',
                linkType: 'Contentful:Component',
                urn: 'crn:contentful:::experience:spaces/$self/environments/$self/components/Text',
              },
            },
            id: 'node2',
            contentProperties: {},
            designProperties: {},
            slots: {},
          },
        ],
      },
    },
    {
      component: {
        sys: {
          type: 'ResourceLink',
          linkType: 'Contentful:Component',
          urn: 'crn:contentful:::experience:spaces/$self/environments/$self/components/Section',
        },
      },
      id: 'node1',
      contentProperties: {},
      designProperties: {},
      slots: {
        children: [
          {
            component: {
              sys: {
                type: 'ResourceLink',
                linkType: 'Contentful:Component',
                urn: 'crn:contentful:::experience:spaces/$self/environments/$self/components/Text',
              },
            },
            id: 'node2',
            contentProperties: {},
            designProperties: {},
            slots: {},
          },
        ],
      },
    },
  ],
  extensions: {
    sourceMap: {
      version: 1,
      variants: [
        {
          type: 'personalization',
          id: 'default',
        },
      ],
      spaces: [],
      environments: [],
      locales: [],
      entries: [],
      assets: [],
      layers: [
        {
          kind: 'Experience',
          id: 'experience1',
          variants: [0],
        },
        {
          kind: 'ExperienceTemplate',
          id: 'page',
        },
        {
          kind: 'Slot',
          id: 'content',
        },
        {
          kind: 'ExperienceFragment',
          id: 'fragment1',
          variants: [0],
        },
        {
          kind: 'Component',
          id: 'Section',
        },
        {
          kind: 'Slot',
          id: 'children',
        },
        {
          kind: 'InlineExperienceFragment',
          id: 'probe-inline-text',
        },
        {
          kind: 'Component',
          id: 'Text',
        },
      ],
      dataAssemblies: [],
      nodes: {
        node1: {
          layers: [4, 3, 2, 1, 0],
          scope: 3,
          contentProperties: [],
        },
        node2: {
          layers: [7, 6, 5, 4, 3, 2, 1, 0],
          scope: 6,
          contentProperties: [],
        },
      },
    },
  },
} as unknown as ExperiencePayload;

const urn = (kind: 'components' | 'experienceTemplates', id: string) =>
  `crn:contentful:::experience:spaces/$self/environments/$self/${kind}/${id}`;

function planNode(id: string, slots: Record<string, unknown[]> = {}) {
  return {
    component: {
      sys: {
        type: 'ResourceLink',
        linkType: 'Contentful:Component',
        urn: urn('components', 'codedComponent'),
      },
    },
    id,
    contentProperties: {},
    designProperties: {},
    slots,
  };
}

function deliveryPayload(
  experienceId: string,
  nodes: unknown[],
  layers: unknown[],
  mapNodes: Record<string, { layers: number[]; scope: number }>
): ExperiencePayload {
  return {
    sys: { type: 'Experience', id: experienceId },
    nodes,
    extensions: {
      sourceMap: {
        version: 1,
        variants: [{ type: 'personalization', id: 'default' }],
        spaces: [],
        environments: [],
        locales: [],
        entries: [],
        assets: [],
        layers,
        dataAssemblies: [],
        nodes: Object.fromEntries(
          Object.entries(mapNodes).map(([id, node]) => [id, { ...node, contentProperties: [] }])
        ),
      },
    },
  } as unknown as ExperiencePayload;
}

/**
 * Delivery shape, recorded and sanitized (ids replaced, entry content dropped):
 * a coded Experience Template node whose slot holds two coded Components, each
 * inside a different persisted Fragment.
 */
export const CODED_TEMPLATE_PAYLOAD = deliveryPayload(
  'codedExperience',
  [
    {
      experienceTemplate: {
        sys: {
          type: 'ResourceLink',
          linkType: 'Contentful:ExperienceTemplate',
          urn: urn('experienceTemplates', 'codedExperienceTemplate'),
        },
      },
      id: 'template',
      contentProperties: {},
      designProperties: {},
      slots: { slot: [planNode('inFragmentA'), planNode('inFragmentB')] },
    },
  ],
  [
    { kind: 'Experience', id: 'codedExperience', variants: [0] },
    { kind: 'ExperienceTemplate', id: 'codedExperienceTemplate' },
    { kind: 'Slot', id: 'slot' },
    { kind: 'ExperienceFragment', id: 'fragmentA', variants: [0] },
    { kind: 'Component', id: 'codedComponent' },
    { kind: 'ExperienceFragment', id: 'fragmentShared', variants: [0] },
  ],
  {
    template: { layers: [1, 0], scope: 0 },
    inFragmentA: { layers: [4, 3, 2, 1, 0], scope: 3 },
    inFragmentB: { layers: [4, 5, 2, 1, 0], scope: 5 },
  }
);

/**
 * Delivery shape, recorded and sanitized: a composed Experience Template
 * resolves to five flat coded Component nodes. Their chains hold the composed
 * template, its slot, two Fragments and a composed Component, none of which has
 * a plan node.
 */
export const COMPOSED_TEMPLATE_PAYLOAD = deliveryPayload(
  'composedExperience',
  ['direct1', 'direct2', 'composed1', 'composed2', 'shared'].map((id) => planNode(id)),
  [
    { kind: 'Experience', id: 'composedExperience', variants: [0] },
    { kind: 'ExperienceTemplate', id: 'composedExperienceTemplate' },
    { kind: 'Component', id: 'codedComponent' },
    { kind: 'Slot', id: 'slot' },
    { kind: 'ExperienceFragment', id: 'fragmentComposed', variants: [0] },
    { kind: 'Component', id: 'composedComponent' },
    { kind: 'ExperienceFragment', id: 'fragmentShared', variants: [0] },
  ],
  {
    direct1: { layers: [2, 1, 0], scope: 0 },
    direct2: { layers: [2, 1, 0], scope: 0 },
    composed1: { layers: [2, 5, 4, 3, 1, 0], scope: 4 },
    composed2: { layers: [2, 5, 4, 3, 1, 0], scope: 4 },
    shared: { layers: [2, 6, 3, 1, 0], scope: 6 },
  }
);

/**
 * Delivery shape, recorded and sanitized: a composed Experience Template whose
 * slot is empty. The Slot layer is listed but no node's chain uses it.
 */
export const EMPTY_COMPOSED_SLOT_PAYLOAD = deliveryPayload(
  'emptySlotExperience',
  [planNode('first'), planNode('second')],
  [
    { kind: 'Experience', id: 'emptySlotExperience', variants: [0] },
    { kind: 'ExperienceTemplate', id: 'composedExperienceTemplate' },
    { kind: 'Component', id: 'codedComponent' },
    { kind: 'Slot', id: 'slot' },
  ],
  {
    first: { layers: [2, 1, 0], scope: 0 },
    second: { layers: [2, 1, 0], scope: 0 },
  }
);
