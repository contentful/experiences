import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  EXPERIENCE_SOURCE_MAP,
  FRAGMENT_SOURCE_MAP,
  LANDING_SOURCE_MAP,
} from './attribution.fixtures';
import {
  CODED_TEMPLATE_PAYLOAD,
  COMPOSED_TEMPLATE_PAYLOAD,
  EMPTY_COMPOSED_SLOT_PAYLOAD,
  REPEATED_FRAGMENT_PAYLOAD,
} from './attribution-probe.fixtures';
import { resolveExperience } from './resolve-experience';
import type {
  ExperienceNode,
  ExperiencePayload,
  ExperienceSourceMap,
  PortableRenderNode,
  PortableRenderPlan,
  ReferenceAttribution,
} from './types';

const config = { components: {} };

function node(id: string | undefined, slots?: Record<string, ExperienceNode[]>): ExperienceNode {
  return {
    ...(id === undefined ? {} : { id }),
    component: {
      sys: {
        type: 'ResourceLink',
        linkType: 'Contentful:Component',
        urn: 'crn:contentful:::experience:spaces/$self/environments/$self/components/stub',
      },
    },
    ...(slots ? { slots } : {}),
  } as ExperienceNode;
}

function payloadOf(nodes: ExperienceNode[], sourceMap?: unknown, id?: string): ExperiencePayload {
  return {
    sys: { type: 'Experience', ...(id === undefined ? {} : { id }) },
    nodes,
    ...(sourceMap === undefined ? {} : { extensions: { sourceMap } }),
  } as unknown as ExperiencePayload;
}

async function resolve(nodes: ExperienceNode[], sourceMap: unknown) {
  return resolveExperience(payloadOf(nodes), config, {
    sourceMap: sourceMap as ExperienceSourceMap,
  });
}

function fragmentMapWithVariants(variants: unknown, layerRows = [0, 3]) {
  return {
    ...FRAGMENT_SOURCE_MAP,
    layers: FRAGMENT_SOURCE_MAP.layers.map((layer, row) =>
      layerRows.includes(row) ? { ...(layer as object), variants } : layer
    ),
  };
}

function find(nodes: PortableRenderNode[], nodeId: string): PortableRenderNode {
  for (const n of nodes) {
    if (n.nodeId === nodeId) return n;
    for (const children of Object.values(n.slots)) {
      const hit = children.find((c) => c.nodeId === nodeId);
      if (hit) return hit;
    }
  }
  throw new Error(`node ${nodeId} not found`);
}

/** The records of every reference a node is in, outermost first. */
function refsOf(plan: PortableRenderPlan, n: PortableRenderNode): ReferenceAttribution[] {
  return n.attribution!.keys.map((key) => plan.attribution!.references[key]!);
}

function refOf(
  plan: PortableRenderPlan,
  n: PortableRenderNode,
  match: (ref: ReferenceAttribution) => boolean
): ReferenceAttribution | undefined {
  return refsOf(plan, n).find(match);
}

function ownRef(plan: PortableRenderPlan, n: PortableRenderNode) {
  return refOf(plan, n, (ref) => 'nodeId' in ref && ref.nodeId === n.nodeId);
}

function definingKindId(plan: PortableRenderPlan): string | undefined {
  const [fragment] = referencesOfKind(plan, 'ExperienceFragment');
  return (fragment as { entityKindId?: string } | undefined)?.entityKindId;
}

function referencesOfKind(plan: PortableRenderPlan, kind: ReferenceAttribution['kind']) {
  return Object.values(plan.attribution!.references).filter((ref) => ref.kind === kind);
}

describe('reference attribution', () => {
  it('attributes a personalized Experience with its variant fields', async () => {
    const plan = await resolve([node('node1-1'), node('node1-2')], EXPERIENCE_SOURCE_MAP);

    const [experience] = refsOf(plan, plan.nodes[0]!);
    expect(experience).toMatchObject({
      kind: 'Experience',
      id: 'experience1',
      entityId: 'experience1',
      entityKindId: 'page',
      variantId: 'variant1',
      variantIndex: 1,
      optimizationId: 'optimization1',
    });
    expect(experience).not.toHaveProperty('entityKind');
    expect(experience).not.toHaveProperty('parentExperienceId');
    expect(experience).not.toHaveProperty('parentVariantId');
  });

  it('puts sibling nodes of one Experience in a single plan reference', async () => {
    const plan = await resolve([node('node1-1'), node('node1-2')], EXPERIENCE_SOURCE_MAP);

    const [a, b] = plan.nodes.map((n) => n.attribution!.keys[0]);
    expect(a).toBe(b);
    expect(plan.attribution!.experience).toBe(a);
    expect(referencesOfKind(plan, 'Experience').map((ref) => ref.key)).toEqual([a]);
  });

  it('keeps one Experience key when an unattributed sibling sits between attributed ones', async () => {
    const plan = await resolve(
      [node('node1-1'), node('not-in-map'), node('node1-2')],
      EXPERIENCE_SOURCE_MAP
    );

    const [first, , last] = plan.nodes;
    expect(first!.attribution!.keys[0]).toBe(last!.attribution!.keys[0]);
    expect(plan.attribution!.experience).toBe(first!.attribution!.keys[0]);
    expect(referencesOfKind(plan, 'Experience')).toHaveLength(1);
    for (const n of [first!, last!]) {
      expect(n.attribution!.roots).not.toContain(plan.attribution!.experience);
      expect(n.attribution!.keys).toContain(plan.attribution!.experience);
    }
  });

  it('keeps slot names distinct and keys safe for space-separated DOM attributes', async () => {
    const plan = await resolve(
      [
        node('unmapped-parent', {
          'slot name': [node('node2-1')],
          'slot%20name': [node('node2-1')],
          'slot/name': [node('node2-1')],
          'slot\0name': [node('node2-1')],
        }),
      ],
      FRAGMENT_SOURCE_MAP
    );

    // One shared Experience, then a template, slot, Fragment and own Component per copy.
    const keys = Object.keys(plan.attribution!.references);
    expect(keys).toHaveLength(17);
    expect(keys.every((key) => !/[\s\p{Cc}]/u.test(key))).toBe(true);
    expect(new Set(keys).size).toBe(17);
    expect(keys.some((key) => key.includes('slot%20name'))).toBe(true);
    expect(keys.some((key) => key.includes('slot%2520name'))).toBe(true);
    expect(keys.some((key) => key.includes('slot%2Fname'))).toBe(true);
    expect(keys.some((key) => key.includes('slot%00name'))).toBe(true);
  });

  it('gives an owner node a Slot reference per slot, including empty ones, with safe keys', async () => {
    const sourceMap = {
      ...LANDING_SOURCE_MAP,
      layers: [...LANDING_SOURCE_MAP.layers, { kind: 'Slot', id: 'two words' }],
      nodes: {
        ...LANDING_SOURCE_MAP.nodes,
        child: { layers: [11, 6, 5, 2, 1, 0], contentProperties: [] },
      },
    };
    const plan = await resolve(
      [node('node-3-2', { 'two words': [node('child')], empty: [] })],
      sourceMap
    );

    const owner = plan.nodes[0]!;
    const { slots } = owner.attribution!;
    expect(Object.keys(slots)).toEqual(['empty', 'two words']);
    expect(Object.values(slots).every((key) => !/\s/.test(key))).toBe(true);
    expect(plan.attribution!.references[slots.empty!]).toEqual({
      key: slots.empty,
      kind: 'Slot',
      id: 'empty',
    });
    expect(plan.attribution!.references[slots['two words']!]).toMatchObject({
      kind: 'Slot',
      id: 'two words',
    });
    const child = find(plan.nodes, 'child');
    expect(child.attribution!.roots).toEqual([slots['two words']]);
    expect(owner.attribution!.keys).not.toContain(slots['two words']);
  });

  it('attributes a Fragment with its parent Experience, and puts the node in every layer', async () => {
    const plan = await resolve([node('node2-1')], FRAGMENT_SOURCE_MAP);

    const refs = refsOf(plan, plan.nodes[0]!);
    expect(refs.map((ref) => ref.kind)).toEqual([
      'Experience',
      'ExperienceTemplate',
      'Slot',
      'ExperienceFragment',
      'Component',
    ]);
    expect(refs[3]).toMatchObject({
      kind: 'ExperienceFragment',
      id: 'fragment2',
      entityId: 'fragment2',
      entityKindId: 'demo-hero',
      variantId: 'variant2',
      variantIndex: 1,
      optimizationId: 'optimization2',
      parentExperienceId: 'experience2',
      parentVariantId: 'default',
    });
    expect(plan.nodes[0]!.attribution!.roots).toEqual(refs.slice(1).map((ref) => ref.key));
  });

  it('uses default as the baseline variant without optimization selection data', async () => {
    const plan = await resolve([node('node2-1')], FRAGMENT_SOURCE_MAP);

    const [experience] = refsOf(plan, plan.nodes[0]!);
    expect(experience).toEqual({
      key: experience!.key,
      kind: 'Experience',
      id: 'experience2',
      entityId: 'experience2',
      entityKindId: 'page',
      variantId: 'default',
    });
  });

  it.each([
    [0, 0, 'default', 'default'],
    [0, 1, 'default', 'variant2'],
    [2, 0, 'root-variant', 'default'],
    [2, 1, 'root-variant', 'variant2'],
  ])(
    'keeps root and own variants separate for nested Fragments (%s, %s)',
    async (rootRef, fragmentRef, rootVariant, fragmentVariant) => {
      const sourceMap = {
        ...FRAGMENT_SOURCE_MAP,
        variants: [
          ...FRAGMENT_SOURCE_MAP.variants,
          {
            id: 'root-selection',
            variantId: 'root-variant',
            optimizationId: 'root-opt',
            variantIndex: 2,
          },
        ],
        layers: [
          { kind: 'Experience', id: 'root', variants: [rootRef] },
          { kind: 'ExperienceTemplate', id: 'page' },
          { kind: 'ExperienceFragment', id: 'outer', variants: [fragmentRef] },
          { kind: 'Component', id: 'outer-component' },
          { kind: 'ExperienceFragment', id: 'inner', variants: [0] },
          { kind: 'Component', id: 'inner-component' },
        ],
        nodes: {
          outer: { layers: [3, 2, 1, 0] },
          inner: { layers: [5, 4, 3, 2, 1, 0] },
        },
      };
      const plan = await resolve([node('outer', { children: [node('inner')] })], sourceMap);
      const innerNode = plan.nodes[0]!.slots.children![0]!;
      const byId = (id: string) => refOf(plan, innerNode, (ref) => ref.id === id);

      expect(byId('root')).toMatchObject({ entityId: 'root', variantId: rootVariant });
      expect(byId('root')).not.toHaveProperty('parentExperienceId');
      expect(byId('root')).not.toHaveProperty('parentVariantId');
      expect(byId('outer')).toMatchObject({
        entityId: 'outer',
        variantId: fragmentVariant,
        parentExperienceId: 'root',
        parentVariantId: rootVariant,
      });
      const inner = byId('inner');
      expect(inner).toMatchObject({
        entityId: 'inner',
        variantId: 'default',
        parentExperienceId: 'root',
        parentVariantId: rootVariant,
      });
      expect(inner).not.toHaveProperty('optimizationId');
      expect(inner).not.toHaveProperty('variantIndex');
      expect(JSON.parse(JSON.stringify(plan)).attribution.references[inner!.key]).toEqual(inner);
    }
  );

  it('falls back to default without reusing a previously selected root variant', async () => {
    const unknownRoot = fragmentMapWithVariants([99], [0]);
    const selectedRoot = fragmentMapWithVariants([1], [0]);
    const first = await resolve([node('node2-1')], selectedRoot);
    const second = await resolve([node('node2-1')], unknownRoot);
    const fragment = (plan: PortableRenderPlan) => referencesOfKind(plan, 'ExperienceFragment')[0];

    expect(fragment(first)).toHaveProperty('parentVariantId', 'variant2');
    expect(fragment(second)).toHaveProperty('parentExperienceId', 'experience2');
    expect(fragment(second)).toHaveProperty('parentVariantId', 'default');
    expect(referencesOfKind(second, 'Experience')[0]).toHaveProperty('variantId', 'default');
  });

  it.each([undefined, [], [99], [-1], ['bad'], 'bad'])(
    'always sets default for references with unavailable variant references (%j)',
    async (variants) => {
      const plan = await resolve([node('node2-1')], fragmentMapWithVariants(variants));

      expect(referencesOfKind(plan, 'Experience')[0]).toHaveProperty('variantId', 'default');
      expect(referencesOfKind(plan, 'ExperienceFragment')[0]).toMatchObject({
        variantId: 'default',
        parentVariantId: 'default',
      });
    }
  );

  it.each([null, '', undefined])(
    'falls back to default when a variant row has no ID (%j)',
    async (variantId) => {
      const sourceMap = { ...fragmentMapWithVariants([0]), variants: [{ variantId }] };
      const plan = await resolve([node('node2-1')], sourceMap);

      expect(referencesOfKind(plan, 'Experience')[0]).toHaveProperty('variantId', 'default');
      expect(referencesOfKind(plan, 'ExperienceFragment')[0]).toMatchObject({
        variantId: 'default',
        parentVariantId: 'default',
      });
    }
  );

  it('references inline Fragments and Slots with identity only', async () => {
    const plan = await resolve(
      [node('node-3-1'), node('node-3-2', { children: [node('node-3-3')] })],
      LANDING_SOURCE_MAP
    );

    const inline = referencesOfKind(plan, 'InlineExperienceFragment');
    expect(inline.map((ref) => ref.id)).toEqual(['node:hero', 'node:cards', 'node:card-on']);
    for (const ref of [...inline, ...referencesOfKind(plan, 'Slot')]) {
      expect(Object.keys(ref)).toEqual(['key', 'kind', 'id']);
    }
  });

  it("lists a node's references outermost first, and roots as its chain minus its parent's", async () => {
    const plan = await resolve(
      [node('node-3-2', { children: [node('node-3-3'), node('node-3-4')] })],
      LANDING_SOURCE_MAP
    );

    const owner = plan.nodes[0]!;
    expect(refsOf(plan, owner).map((ref) => `${ref.kind}:${ref.id}`)).toEqual([
      'Experience:landing',
      'ExperienceTemplate:page',
      'Slot:content',
      'InlineExperienceFragment:node:cards',
      'Component:Section',
    ]);
    expect(owner.attribution!.roots).toEqual(owner.attribution!.keys.slice(1));

    const slotKey = owner.attribution!.slots.children!;
    const cardOn = find(plan.nodes, 'node-3-3');
    expect(cardOn.attribution!.keys.slice(0, 5)).toEqual(owner.attribution!.keys);
    expect(
      refsOf(plan, cardOn)
        .slice(5)
        .map((ref) => `${ref.kind}:${ref.id}`)
    ).toEqual(['Slot:children', 'InlineExperienceFragment:node:card-on', 'Component:card']);
    expect(cardOn.attribution!.roots).toEqual(cardOn.attribution!.keys.slice(5));
    expect(cardOn.attribution!.roots[0]).toBe(slotKey);

    // The second card's chain has no Component layer of its own.
    const cardGuide = find(plan.nodes, 'node-3-4');
    expect(cardGuide.attribution!.roots[0]).toBe(slotKey);
    expect(ownRef(plan, cardGuide)).toBeUndefined();
  });

  it("makes a node's innermost Component or Template its own reference, never merged", async () => {
    const plan = await resolve([node('node1-1'), node('node1-2')], EXPERIENCE_SOURCE_MAP);

    const [a, b] = plan.nodes.map((n) => ownRef(plan, n));
    expect(a).toMatchObject({ kind: 'Component', id: 'demo-intro', nodeId: 'node1-1' });
    expect(b).toMatchObject({ kind: 'Component', id: 'demo-hero', nodeId: 'node1-2' });
    expect(a!.key).not.toBe(b!.key);
    expect(plan.nodes[0]!.attribution!.keys.at(-1)).toBe(a!.key);
  });

  it('references a composed Template that no node owns as a run without nodeId', async () => {
    const plan = await resolve([node('node1-1'), node('node1-2')], EXPERIENCE_SOURCE_MAP);

    const [template] = referencesOfKind(plan, 'ExperienceTemplate');
    expect(template).toMatchObject({ kind: 'ExperienceTemplate', id: 'page' });
    expect(template).not.toHaveProperty('nodeId');
    for (const n of plan.nodes) expect(n.attribution!.roots).toContain(template!.key);
  });

  it('treats a second Experience layer as an ordinary run', async () => {
    const sourceMap = {
      version: 1,
      variants: [{ id: 'nested-selection', variantId: 'nested-variant' }],
      layers: [
        { kind: 'Experience', id: 'outer' },
        { kind: 'ExperienceTemplate', id: 'page' },
        { kind: 'Experience', id: 'nested', variants: [0] },
        { kind: 'ExperienceTemplate', id: 'nested-page' },
        { kind: 'ExperienceFragment', id: 'fragment' },
        { kind: 'Component', id: 'leaf' },
      ],
      nodes: {
        a: { layers: [5, 4, 3, 2, 1, 0] },
        b: { layers: [5, 4, 3, 2, 1, 0] },
      },
    };
    const plan = await resolve([node('a'), node('b')], sourceMap);

    const nested = refOf(plan, plan.nodes[0]!, (ref) => ref.id === 'nested');
    expect(nested).toEqual({
      key: nested!.key,
      kind: 'Experience',
      id: 'nested',
      entityId: 'nested',
      variantId: 'nested-variant',
      entityKindId: 'nested-page',
    });
    expect(nested!.key).not.toBe(plan.attribution!.experience);
    expect(plan.nodes[0]!.attribution!.roots).toContain(nested!.key);
    expect(plan.nodes[1]!.attribution!.keys).toContain(nested!.key);
    expect(refOf(plan, plan.nodes[0]!, (ref) => ref.id === 'fragment')).toMatchObject({
      parentExperienceId: 'outer',
      parentVariantId: 'default',
    });
  });

  it('attributes a chain with no Component or Template without an own reference', async () => {
    const sourceMap = {
      version: 1,
      variants: [],
      layers: [
        { kind: 'Experience', id: 'experience' },
        { kind: 'ExperienceFragment', id: 'fragment' },
      ],
      nodes: { n: { layers: [1, 0] } },
    };
    const plan = await resolve([node('n')], sourceMap);

    const { keys, roots } = plan.nodes[0]!.attribution!;
    expect(refsOf(plan, plan.nodes[0]!).map((ref) => ref.kind)).toEqual([
      'Experience',
      'ExperienceFragment',
    ]);
    expect(roots).toEqual([keys[1]]);
    expect(Object.values(plan.attribution!.references).some((ref) => 'nodeId' in ref)).toBe(false);
  });

  describe('two copies of one persisted Fragment (recorded from a live space)', () => {
    const fragmentKeys = (plan: PortableRenderPlan) =>
      plan.nodes.map(
        (n) =>
          (n.attribution && refOf(plan, n, (ref) => ref.kind === 'ExperienceFragment')?.key) ?? null
      );

    it('merges copies placed directly next to each other into one run (documented limit)', async () => {
      const plan = await resolveExperience(REPEATED_FRAGMENT_PAYLOAD, config);

      const [a, b] = fragmentKeys(plan);
      expect(a).not.toBeNull();
      expect(a).toBe(b);
      expect(referencesOfKind(plan, 'ExperienceFragment')).toHaveLength(1);
      // Each copy's Section node keeps its own reference.
      const [first, second] = plan.nodes.map((n) => ownRef(plan, n)!.key);
      expect(first).not.toBe(second);
    });

    it('keeps them distinct when another node sits between them, despite identical ids', async () => {
      const [first, second] = REPEATED_FRAGMENT_PAYLOAD.nodes;

      const separator = node('separator');
      const sourceMap = {
        ...REPEATED_FRAGMENT_PAYLOAD.extensions!.sourceMap!,
        nodes: {
          ...REPEATED_FRAGMENT_PAYLOAD.extensions!.sourceMap!.nodes,
          separator: { layers: [2, 1, 0], contentProperties: [] },
        },
      };

      const plan = await resolveExperience(
        { ...REPEATED_FRAGMENT_PAYLOAD, nodes: [first!, separator, second!] },
        config,
        { sourceMap: sourceMap as ExperienceSourceMap }
      );

      const [a, separatorKey, b] = fragmentKeys(plan);
      expect(a).not.toBeNull();
      expect(b).not.toBeNull();
      expect(separatorKey).toBeNull();
      expect(a).not.toBe(b);
      expect(referencesOfKind(plan, 'ExperienceFragment')).toHaveLength(2);
    });

    it('reports the shared Experience once across both copies', async () => {
      const plan = await resolveExperience(REPEATED_FRAGMENT_PAYLOAD, config);

      const experienceKeys = plan.nodes.map((n) => n.attribution!.keys[0]);
      expect(new Set(experienceKeys).size).toBe(1);
      expect(referencesOfKind(plan, 'Experience')).toHaveLength(1);
    });
  });

  describe('adjacent copies of a Fragment nested in different enclosing Fragments', () => {
    const sourceMap = {
      version: 1,
      variants: [],
      spaces: [],
      environments: [],
      locales: [],
      entries: [],
      assets: [],
      layers: [
        { kind: 'Experience', id: 'experience' },
        { kind: 'ExperienceFragment', id: 'fragmentA' },
        { kind: 'ExperienceFragment', id: 'fragmentB' },
        { kind: 'ExperienceFragment', id: 'fragmentC' },
      ],
      nodes: {
        'a-c1': { layers: [3, 1, 0], contentProperties: [] },
        'a-c2': { layers: [3, 1, 0], contentProperties: [] },
        'b-c': { layers: [3, 2, 0], contentProperties: [] },
      },
    };

    const keyOf = (plan: PortableRenderPlan, nodeId: string, id: string) =>
      refOf(plan, find(plan.nodes, nodeId), (ref) => ref.id === id)!.key;

    it('attributes each C separately, both still parented to the root Experience', async () => {
      const plan = await resolve([node('a-c1'), node('b-c')], sourceMap);

      expect(keyOf(plan, 'a-c1', 'fragmentC')).not.toBe(keyOf(plan, 'b-c', 'fragmentC'));
      for (const nodeId of ['a-c1', 'b-c']) {
        const c = refOf(plan, find(plan.nodes, nodeId), (ref) => ref.id === 'fragmentC');
        expect(c).toHaveProperty('parentExperienceId', 'experience');
      }
      expect(keyOf(plan, 'a-c1', 'experience')).toBe(keyOf(plan, 'b-c', 'experience'));
    });

    it('still shares one C run when the enclosing Fragment is the same', async () => {
      const plan = await resolve([node('a-c1'), node('a-c2')], sourceMap);

      expect(keyOf(plan, 'a-c1', 'fragmentC')).toBe(keyOf(plan, 'a-c2', 'fragmentC'));
      expect(keyOf(plan, 'a-c1', 'fragmentA')).toBe(keyOf(plan, 'a-c2', 'fragmentA'));
    });
  });

  describe('Delivery shapes (recorded and sanitized)', () => {
    const describeRefs = (plan: PortableRenderPlan, n: PortableRenderNode) =>
      refsOf(plan, n).map(
        (ref) => `${ref.kind}:${ref.id}${'nodeId' in ref && ref.nodeId ? `#${ref.nodeId}` : ''}`
      );

    it('coded template: the template node owns the slot its Fragment children sit in', async () => {
      const plan = await resolveExperience(CODED_TEMPLATE_PAYLOAD, config);

      const template = plan.nodes[0]!;
      expect(describeRefs(plan, template)).toEqual([
        'Experience:codedExperience',
        'ExperienceTemplate:codedExperienceTemplate#template',
      ]);
      const slotKey = template.attribution!.slots.slot!;
      const [a, b] = template.slots.slot!;
      expect(describeRefs(plan, a!)).toEqual([
        'Experience:codedExperience',
        'ExperienceTemplate:codedExperienceTemplate#template',
        'Slot:slot',
        'ExperienceFragment:fragmentA',
        'Component:codedComponent#inFragmentA',
      ]);
      expect(describeRefs(plan, b!).slice(3)).toEqual([
        'ExperienceFragment:fragmentShared',
        'Component:codedComponent#inFragmentB',
      ]);
      for (const child of [a!, b!]) {
        expect(child.attribution!.keys[2]).toBe(slotKey);
        expect(child.attribution!.roots).toEqual(child.attribution!.keys.slice(2));
      }
      expect(referencesOfKind(plan, 'Slot')).toHaveLength(1);
    });

    it('composed template: references every composed layer as a run, merged across siblings', async () => {
      const plan = await resolveExperience(COMPOSED_TEMPLATE_PAYLOAD, config);
      const references = plan.attribution!.references;
      const runKey = (n: PortableRenderNode, id: string) =>
        refOf(plan, n, (ref) => ref.id === id && !('nodeId' in ref))?.key;
      const [direct1, direct2, composed1, composed2, shared] = plan.nodes;

      // One composed-template run over all five nodes.
      const template = runKey(direct1!, 'composedExperienceTemplate');
      for (const n of plan.nodes) expect(runKey(n, 'composedExperienceTemplate')).toBe(template);
      // One template-slot run over the last three.
      const slot = runKey(composed1!, 'slot');
      expect(runKey(direct2!, 'slot')).toBeUndefined();
      expect([runKey(composed2!, 'slot'), runKey(shared!, 'slot')]).toEqual([slot, slot]);
      // The adjacent composed copies merge; the other Fragment is its own run.
      expect(runKey(composed2!, 'fragmentComposed')).toBe(runKey(composed1!, 'fragmentComposed'));
      expect(runKey(composed2!, 'composedComponent')).toBe(runKey(composed1!, 'composedComponent'));
      expect(runKey(shared!, 'fragmentShared')).toBeDefined();
      expect(references[runKey(composed1!, 'composedComponent')!]).toEqual({
        key: runKey(composed1!, 'composedComponent'),
        kind: 'Component',
        id: 'composedComponent',
      });

      // One own reference per node, innermost.
      const own = plan.nodes.map((n) => ownRef(plan, n)!);
      expect(own.map((ref) => ref.id)).toEqual(Array(5).fill('codedComponent'));
      expect(new Set(own.map((ref) => ref.key)).size).toBe(5);
      for (const n of plan.nodes) {
        expect(n.attribution!.keys.at(-1)).toBe(ownRef(plan, n)!.key);
        expect(n.attribution!.roots).toEqual(n.attribution!.keys.slice(1));
      }
      expect(Object.keys(references)).toHaveLength(11);
    });

    it('empty composed slot: a layer no node uses gets no reference', async () => {
      const plan = await resolveExperience(EMPTY_COMPOSED_SLOT_PAYLOAD, config);

      expect(referencesOfKind(plan, 'Slot')).toEqual([]);
      expect(Object.values(plan.attribution!.references).map((ref) => ref.kind)).toEqual([
        'Experience',
        'ExperienceTemplate',
        'Component',
        'Component',
      ]);
    });

    it('derives keys from plan structure only', async () => {
      const plan = await resolveExperience(CODED_TEMPLATE_PAYLOAD, config);

      expect(Object.keys(plan.attribution!.references)).toEqual([
        'e0',
        'n1@#0',
        's@/0.slot',
        'r3@/0.slot#0',
        'n4@/0.slot#0',
        'r5@/0.slot#1',
        'n4@/0.slot#1',
      ]);
    });
  });

  describe('identity', () => {
    it('carries the experienceId and the selected variant per layer, in row order', async () => {
      const plan = await resolveExperience(
        payloadOf([node('node2-1')], FRAGMENT_SOURCE_MAP, 'experience2'),
        config
      );

      expect(plan.attribution!.identity).toBe(
        JSON.stringify(['experience2', ['experience2', 'default'], ['fragment2', 'variant2']])
      );
    });

    it('is absent without an experienceId', async () => {
      const plan = await resolve([node('node2-1')], FRAGMENT_SOURCE_MAP);

      expect(plan.attribution).toBeDefined();
      expect(plan.attribution).not.toHaveProperty('identity');
    });
  });

  it('finds a nonadjacent defining layer', async () => {
    const mapping = FRAGMENT_SOURCE_MAP.nodes['node2-1']!;
    const sourceMap = {
      ...FRAGMENT_SOURCE_MAP,
      nodes: {
        'node2-1': { ...mapping, layers: [4, 2, 3, 2, 1, 2, 0] },
      },
    };

    const adjacent = await resolve([node('node2-1')], FRAGMENT_SOURCE_MAP);
    const nonadjacent = await resolve([node('node2-1')], sourceMap);

    expect(definingKindId(nonadjacent)).toBe(definingKindId(adjacent));
    expect(definingKindId(nonadjacent)).toBeDefined();
  });

  it.each([
    ['InlineExperienceFragment', 'demo-hero'],
    ['ExperienceFragment', undefined],
  ])('resolves the outer Component across %s', async (kind, expectedId) => {
    const mapping = FRAGMENT_SOURCE_MAP.nodes['node2-1']!;
    const sourceMap = {
      ...FRAGMENT_SOURCE_MAP,
      layers: [...FRAGMENT_SOURCE_MAP.layers, { kind, id: 'nested' }],
      nodes: {
        'node2-1': { ...mapping, layers: [4, 5, 3, 2, 1, 0] },
      },
    };

    const plan = await resolve([node('node2-1')], sourceMap);

    expect(definingKindId(plan)).toBe(expectedId);
  });

  it('ignores a defining layer of the wrong kind', async () => {
    const sourceMap = {
      ...FRAGMENT_SOURCE_MAP,
      layers: FRAGMENT_SOURCE_MAP.layers.map((layer, i) =>
        i === 4 ? { kind: 'Slot', id: 'not-a-component' } : layer
      ),
    };

    const plan = await resolve([node('node2-1')], sourceMap);

    expect(referencesOfKind(plan, 'ExperienceFragment')[0]).not.toHaveProperty('entityKindId');
  });

  it('uses the first variant when a layer lists several, and logs it', async () => {
    const sourceMap = {
      ...FRAGMENT_SOURCE_MAP,
      layers: FRAGMENT_SOURCE_MAP.layers.map((layer, i) =>
        i === 3 ? { ...(layer as object), variants: [1, 0] } : layer
      ),
    };
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    const plan = await resolveExperience(payloadOf([node('node2-1')]), config, {
      sourceMap: sourceMap as ExperienceSourceMap,
      debug: true,
    });

    expect(referencesOfKind(plan, 'ExperienceFragment')[0]).toMatchObject({ variantIndex: 1 });
    expect(plan.diagnostics).toEqual([]);
    log.mockRestore();
  });

  it('skips a node with no id, and a node missing from the map', async () => {
    const plan = await resolve([node(undefined), node('not-in-map')], LANDING_SOURCE_MAP);

    expect(plan.nodes[0]).not.toHaveProperty('attribution');
    expect(plan.nodes[1]).not.toHaveProperty('attribution');
  });

  it('skips a node whose chain holds nothing referenceable', async () => {
    const sourceMap = {
      ...LANDING_SOURCE_MAP,
      layers: [{ kind: 'SomethingNew', id: 'orphan' }, { kind: 'Component' }],
      nodes: { orphan: { layers: [1, 0], scope: 0 } },
    };

    const plan = await resolve([node('orphan')], sourceMap);

    expect(plan.nodes[0]).not.toHaveProperty('attribution');
    expect(plan.attribution).toBeUndefined();
  });

  it('produces no attribution and no diagnostic for an unusable map', async () => {
    for (const bad of [
      { ...LANDING_SOURCE_MAP, version: 2 },
      { version: 1 },
      { ...LANDING_SOURCE_MAP, nodes: null },
      { ...LANDING_SOURCE_MAP, nodes: { x: { layers: 'nope' } } },
      'garbage',
    ]) {
      const plan = await resolve([node('x')], bad);

      expect(plan.attribution).toBeUndefined();
      expect(plan.nodes[0]).not.toHaveProperty('attribution');
      expect(plan.diagnostics).toEqual([]);
    }
  });

  it('clears attribution when the next resolve carries no map', async () => {
    const withMap = await resolve([node('node1-1')], EXPERIENCE_SOURCE_MAP);
    const without = await resolveExperience(payloadOf([node('node1-1')]), config);

    expect(withMap.attribution).toBeDefined();
    expect(without.attribution).toBeUndefined();
    expect(without.nodes[0]).not.toHaveProperty('attribution');
  });

  it('survives a JSON round trip', async () => {
    const plan = await resolve([node('node2-1')], FRAGMENT_SOURCE_MAP);

    expect(JSON.parse(JSON.stringify(plan.attribution))).toEqual(plan.attribution);
    expect(JSON.parse(JSON.stringify(plan.nodes[0]!.attribution))).toEqual(
      plan.nodes[0]!.attribution
    );
  });

  it('keeps one frozen record per reference, on the plan only', async () => {
    const plan = await resolve([node('node1-1'), node('node1-2')], EXPERIENCE_SOURCE_MAP);

    const references = Object.values(plan.attribution!.references);
    expect(references.every((ref) => Object.isFrozen(ref))).toBe(true);
    expect(references.every((ref) => plan.attribution!.references[ref.key] === ref)).toBe(true);
    for (const n of plan.nodes) {
      expect(Object.keys(n.attribution!)).toEqual(['keys', 'roots', 'slots']);
    }
  });

  describe('bound entry ids', () => {
    const entries = ['e0', 'e1', 'e2', 'e3'].map((id) => ({ space: 0, environment: 0, id }));
    const entry = (n: number) => ({ type: 'entry', entry: n, field: 'f', locale: 0 });

    function mapWith(
      dataAssemblies: unknown[],
      bindings: Record<string, unknown>,
      extra: Record<string, unknown> = {}
    ) {
      return {
        version: 1,
        variants: [{ type: 'personalization', id: 'default' }],
        spaces: [],
        environments: [],
        locales: [],
        entries,
        assets: [],
        layers: [
          { kind: 'Experience', id: 'exp', variants: [0] },
          { kind: 'ExperienceTemplate', id: 'page' },
          { kind: 'Component', id: 'c' },
        ],
        dataAssemblies,
        nodes: {
          n: {
            layers: [2, 1, 0],

            contentProperties: [{ type: 'dataAssembly', dataAssembly: 0, bindings }],
          },
        },
        ...extra,
      };
    }

    async function entryIdsOf(sourceMap: unknown) {
      const plan = await resolve([node('n')], sourceMap);
      const experience = refsOf(plan, plan.nodes[0]!)[0]!;
      return 'entryIds' in experience ? experience.entryIds : undefined;
    }

    it('reports the entries an Experience binds through its inline fragments', async () => {
      const plan = await resolve([node('node1-1'), node('node1-2')], EXPERIENCE_SOURCE_MAP);

      const [experience] = refsOf(plan, plan.nodes[0]!);
      expect(experience).toHaveProperty('entryIds', ['baseline', 'personalized']);
      expect(ownRef(plan, plan.nodes[0]!)).toHaveProperty('entryIds', ['personalized']);
      expect(ownRef(plan, plan.nodes[1]!)).toHaveProperty('entryIds', ['baseline']);
    });

    it("keeps a persisted Fragment's entries off the enclosing Experience", async () => {
      const plan = await resolve([node('node2-1')], FRAGMENT_SOURCE_MAP);

      expect(referencesOfKind(plan, 'ExperienceFragment')[0]).toHaveProperty('entryIds', [
        'smFragmentVariantB',
      ]);
      expect(referencesOfKind(plan, 'Experience')[0]).not.toHaveProperty('entryIds');
    });

    it('nests a layer after the last Component as a run and gives the node no own reference', async () => {
      const sourceMap = JSON.parse(
        JSON.stringify(FRAGMENT_SOURCE_MAP)
      ) as typeof FRAGMENT_SOURCE_MAP;
      sourceMap.layers.push({ kind: 'InlineExperienceFragment', id: 'late' });
      const nodes = sourceMap.nodes as Record<string, { layers: number[] }>;
      nodes['node2-1']!.layers = [5, 4, 3, 2, 1, 0];
      const plan = await resolve([node('node2-1')], sourceMap);
      const attribution = plan.nodes[0]!.attribution!;

      expect(attribution.roots.map((key) => plan.attribution!.references[key]!.kind)).toEqual([
        'ExperienceTemplate',
        'Slot',
        'ExperienceFragment',
        'Component',
        'InlineExperienceFragment',
      ]);
      expect(Object.values(plan.attribution!.references).some((ref) => 'nodeId' in ref)).toBe(
        false
      );
    });

    it('stops a Template run at the Fragment boundary too', async () => {
      const plan = await resolve([node('node2-1')], FRAGMENT_SOURCE_MAP);

      expect(referencesOfKind(plan, 'ExperienceTemplate')[0]).not.toHaveProperty('entryIds');
      expect(ownRef(plan, plan.nodes[0]!)).toHaveProperty('entryIds', ['smFragmentVariantB']);
    });

    it('unions the entries of a whole Experience', async () => {
      const plan = await resolve(
        [node('node-3-1'), node('node-3-2', { children: [node('node-3-3'), node('node-3-4')] })],
        LANDING_SOURCE_MAP
      );

      expect(referencesOfKind(plan, 'Experience')[0]).toHaveProperty('entryIds', [
        'demo-entry-card-guide',
        'demo-entry-card-on',
        'demo-entry-hero',
      ]);
    });

    it('gives a run the entries of every node it covers and a node only its own', async () => {
      const plan = await resolve(
        [node('node-3-1'), node('node-3-2', { children: [node('node-3-3'), node('node-3-4')] })],
        LANDING_SOURCE_MAP
      );

      expect(referencesOfKind(plan, 'ExperienceTemplate')[0]).toHaveProperty('entryIds', [
        'demo-entry-card-guide',
        'demo-entry-card-on',
        'demo-entry-hero',
      ]);
      // The parent node binds nothing itself, so it does not inherit its children's entries.
      expect(ownRef(plan, plan.nodes[1]!)).not.toHaveProperty('entryIds');
      expect(ownRef(plan, find(plan.nodes, 'node-3-3'))).toHaveProperty('entryIds', [
        'demo-entry-card-on',
      ]);
    });

    it('follows string paths into nested objects and collects every leaf under a subtree', async () => {
      const da = {
        return: {
          hero: { title: entry(0), sub: { body: entry(1) } },
          other: entry(2),
        },
      };

      expect(await entryIdsOf(mapWith([da], { a: ['hero', 'sub', 'body'] }))).toEqual(['e1']);
      expect(await entryIdsOf(mapWith([da], { a: ['hero'] }))).toEqual(['e0', 'e1']);
    });

    it('keeps a flat field and a nested field apart when their paths join to the same string', async () => {
      const da = { return: { 'a/b': entry(0), a: { b: entry(1) } } };

      expect(await entryIdsOf(mapWith([da], { flat: ['a/b'] }))).toEqual(['e0']);
      expect(await entryIdsOf(mapWith([da], { nested: ['a', 'b'] }))).toEqual(['e1']);
      expect(await entryIdsOf(mapWith([da], { flat: ['a/b'], nested: ['a', 'b'] }))).toEqual([
        'e0',
        'e1',
      ]);
    });

    it('follows numeric array indexes, and walks a whole array when the path ends on it', async () => {
      const da = { return: { list: [entry(0), entry(1), entry(2)] } };

      expect(await entryIdsOf(mapWith([da], { a: ['list', 1] }))).toEqual(['e1']);
      expect(await entryIdsOf(mapWith([da], { a: ['list'] }))).toEqual(['e0', 'e1', 'e2']);
    });

    it('resolves a nested Data Assembly leaf, applying its path when present', async () => {
      const parent = {
        return: {
          whole: { type: 'dataAssembly', dataAssembly: 1 },
          part: { type: 'dataAssembly', dataAssembly: 1, path: ['sub', 'content'] },
          mixed: { content: { type: 'dataAssembly', dataAssembly: 1, path: ['sub'] } },
        },
      };
      const nested = { return: { top: entry(0), sub: { content: entry(1), other: entry(2) } } };
      const das = [parent, nested];

      expect(await entryIdsOf(mapWith(das, { a: ['whole'] }))).toEqual(['e0', 'e1', 'e2']);
      expect(await entryIdsOf(mapWith(das, { a: ['part'] }))).toEqual(['e1']);
      expect(await entryIdsOf(mapWith(das, { a: ['mixed'] }))).toEqual(['e1', 'e2']);
    });

    it('ignores literals, values, assets and unknown leaves', async () => {
      const da = {
        return: {
          lit: { type: 'literal' },
          val: { type: 'value' },
          asset: { type: 'asset', asset: 0, field: 'file', locale: 0 },
          unk: { type: 'unknown' },
          weird: { type: 'somethingNew' },
        },
      };

      expect(
        await entryIdsOf(
          mapWith([da], { a: ['lit'], b: ['val'], c: ['asset'], d: ['unk'], e: ['weird'] })
        )
      ).toBeUndefined();
    });

    it('does not report entries no rendered node binds', async () => {
      const da = { return: { used: entry(0), unused: entry(3) } };

      expect(await entryIdsOf(mapWith([da], { a: ['used'] }))).toEqual(['e0']);
    });

    it('dedupes entries bound more than once, in a stable order', async () => {
      const da = { return: { one: entry(1), two: entry(1), three: entry(0) } };

      expect(await entryIdsOf(mapWith([da], { a: ['one'], b: ['two'], c: ['three'] }))).toEqual([
        'e0',
        'e1',
      ]);
    });

    it('survives a Data Assembly cycle', async () => {
      const a = { return: { loop: { type: 'dataAssembly', dataAssembly: 1 }, hit: entry(0) } };
      const b = { return: { back: { type: 'dataAssembly', dataAssembly: 0 } } };

      expect(await entryIdsOf(mapWith([a, b], { x: [] }))).toEqual(['e0']);
    });

    it('survives a Data Assembly cycle whose path grows on every step', async () => {
      const a = { return: { loop: { type: 'dataAssembly', dataAssembly: 0, path: ['x'] } } };

      expect(await entryIdsOf(mapWith([a], { x: [] }))).toBeUndefined();
    });

    it('skips a dangling or malformed binding without failing', async () => {
      const da = { return: { ok: entry(0), ghost: entry(99) } };
      const sourceMap = mapWith([da], { a: ['ok'], b: ['ghost'], c: ['missing'], d: 'nope' });

      expect(await entryIdsOf(sourceMap)).toEqual(['e0']);
    });

    it.each([
      ['dataAssemblies', { dataAssemblies: undefined }],
      ['entries', { entries: undefined }],
    ])('keeps attribution, without entry ids, when the map has no %s array', async (_, extra) => {
      const da = { return: { ok: entry(0) } };
      const plan = await resolve([node('n')], mapWith([da], { a: ['ok'] }, extra));

      expect(plan.diagnostics).toEqual([]);
      expect(refsOf(plan, plan.nodes[0]!)[0]).toMatchObject({ entityId: 'exp' });
      for (const ref of refsOf(plan, plan.nodes[0]!)) expect(ref).not.toHaveProperty('entryIds');
    });

    it('leaves entryIds off a reference bound to nothing', async () => {
      const plan = await resolve([node('node-3-1'), node('node-3-2')], LANDING_SOURCE_MAP);

      expect(ownRef(plan, plan.nodes[0]!)).toHaveProperty('entryIds', ['demo-entry-hero']);
      expect(ownRef(plan, plan.nodes[1]!)).not.toHaveProperty('entryIds');
      expect(referencesOfKind(plan, 'Experience')[0]).toHaveProperty('entryIds', [
        'demo-entry-hero',
      ]);
    });
  });
});

describe('determinism', () => {
  const tree = (ids: string[]): ExperienceNode[] => ids.map((id) => node(id));
  const fixtures: [string, ExperiencePayload][] = [
    ['EXPERIENCE_SOURCE_MAP', payloadOf(tree(['node1-1', 'node1-2']), EXPERIENCE_SOURCE_MAP, 'x')],
    ['FRAGMENT_SOURCE_MAP', payloadOf(tree(['node2-1']), FRAGMENT_SOURCE_MAP, 'experience2')],
    [
      'LANDING_SOURCE_MAP',
      payloadOf(
        [
          node('node-3-1'),
          node('node-3-2', { children: tree(['node-3-3']), aside: tree(['node-3-4']), empty: [] }),
        ],
        LANDING_SOURCE_MAP,
        'landing'
      ),
    ],
    ['REPEATED_FRAGMENT_PAYLOAD', REPEATED_FRAGMENT_PAYLOAD],
    ['CODED_TEMPLATE_PAYLOAD', CODED_TEMPLATE_PAYLOAD],
    ['COMPOSED_TEMPLATE_PAYLOAD', COMPOSED_TEMPLATE_PAYLOAD],
    ['EMPTY_COMPOSED_SLOT_PAYLOAD', EMPTY_COMPOSED_SLOT_PAYLOAD],
  ];

  /** Copy a value with every object's own properties in reverse order. Arrays keep theirs. */
  function reversed(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(reversed);
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([key, child]) => [key, reversed(child)])
    );
  }

  /** Everything the resolver writes, in order: the plan attribution and each node's attribution. */
  function snapshot(plan: PortableRenderPlan): string {
    const nodes: unknown[] = [];
    const walk = (list: PortableRenderNode[]) => {
      for (const n of list) {
        nodes.push([n.nodeId, n.attribution]);
        for (const name of Object.keys(n.slots).sort()) walk(n.slots[name]!);
      }
    };
    walk(plan.nodes);
    return JSON.stringify({ attribution: plan.attribution, nodes });
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(fixtures)('%s resolves to the same keys and records every time', async (_, payload) => {
    const base = await resolveExperience(payload, config);
    expect(base.attribution).toBeDefined();
    const { references } = base.attribution!;

    const roundTripped = await resolveExperience(JSON.parse(JSON.stringify(payload)), config);
    expect(roundTripped.attribution!.references).toEqual(references);
    expect(snapshot(roundTripped)).toBe(snapshot(base));

    const reorderedPlan = await resolveExperience(reversed(payload) as ExperiencePayload, config);
    expect(reorderedPlan.attribution!.references).toEqual(references);
    expect(snapshot(reorderedPlan)).toBe(snapshot(base));

    vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random is not allowed');
    });
    vi.spyOn(Date, 'now').mockImplementation(() => {
      throw new Error('Date.now is not allowed');
    });
    const stubbed = await resolveExperience(payload, config);
    expect(snapshot(stubbed)).toBe(snapshot(base));

    expect(JSON.parse(JSON.stringify({ references })).references).toEqual(references);
    expect(Object.keys(references).every((key) => !/[\s\p{Cc}]/u.test(key))).toBe(true);
  });
});
