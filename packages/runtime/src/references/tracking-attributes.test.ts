import { describe, expect, it, vi } from 'vitest';
import { resolveExperience } from '@contentful/experiences-sdk-core';
import type {
  ExperienceNode,
  ExperiencePayload,
  PlanAttribution,
  ReferenceAttribution,
} from '@contentful/experiences-sdk-core';

import {
  EXPERIENCE_SOURCE_MAP,
  FRAGMENT_SOURCE_MAP,
  LANDING_SOURCE_MAP,
} from '../../../core/src/attribution.fixtures.js';
import {
  CODED_TEMPLATE_PAYLOAD,
  COMPOSED_TEMPLATE_PAYLOAD,
  EMPTY_COMPOSED_SLOT_PAYLOAD,
  REPEATED_FRAGMENT_PAYLOAD,
} from '../../../core/src/attribution-probe.fixtures.js';
import { ref } from '../test/fixtures/references.js';
import { resolveExperienceTrackingAttributes } from './tracking-attributes.js';
import { parseReferenceRecords } from './validate.js';

const config = { components: {} };

function node(id: string, slots?: Record<string, ExperienceNode[]>): ExperienceNode {
  return {
    id,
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

function sourceMapPayload(nodes: ExperienceNode[], sourceMap: unknown, id: string) {
  return {
    sys: { type: 'Experience', id },
    nodes,
    extensions: { sourceMap },
  } as unknown as ExperiencePayload;
}

const PAYLOADS: [string, ExperiencePayload][] = [
  ['REPEATED_FRAGMENT_PAYLOAD', REPEATED_FRAGMENT_PAYLOAD as unknown as ExperiencePayload],
  ['CODED_TEMPLATE_PAYLOAD', CODED_TEMPLATE_PAYLOAD as unknown as ExperiencePayload],
  ['COMPOSED_TEMPLATE_PAYLOAD', COMPOSED_TEMPLATE_PAYLOAD as unknown as ExperiencePayload],
  ['EMPTY_COMPOSED_SLOT_PAYLOAD', EMPTY_COMPOSED_SLOT_PAYLOAD as unknown as ExperiencePayload],
  [
    'EXPERIENCE_SOURCE_MAP',
    sourceMapPayload([node('node1-1'), node('node1-2')], EXPERIENCE_SOURCE_MAP, 'x'),
  ],
  ['FRAGMENT_SOURCE_MAP', sourceMapPayload([node('node2-1')], FRAGMENT_SOURCE_MAP, 'experience2')],
  [
    'LANDING_SOURCE_MAP',
    sourceMapPayload(
      [
        node('node-3-1'),
        node('node-3-2', {
          children: [node('node-3-3')],
          aside: [node('node-3-4')],
          empty: [],
        }),
      ],
      LANDING_SOURCE_MAP,
      'landing'
    ),
  ],
];

describe('resolveExperienceTrackingAttributes', () => {
  it('writes a plan as one blob of whole records plus the experience key', () => {
    const attribution: PlanAttribution = {
      identity: 'exp:default',
      experience: 'a',
      references: {
        a: {
          key: 'a',
          kind: 'Experience',
          id: 'exp',
          entityId: 'exp',
          variantId: 'default',
          extra: 'kept',
        } as ReferenceAttribution,
        b: ref('b'),
      },
    };

    const attributes = resolveExperienceTrackingAttributes(attribution);

    expect(Object.keys(attributes).sort()).toEqual(['data-ctfl-attribution', 'data-ctfl-refs']);
    expect(attributes['data-ctfl-refs']).toBe('a');
    expect(JSON.parse(attributes['data-ctfl-attribution']!)).toEqual({
      identity: 'exp:default',
      references: attribution.references,
    });
  });

  it('omits the identity and the experience key when the plan has none', () => {
    const attributes = resolveExperienceTrackingAttributes({ references: { b: ref('b') } });

    expect(attributes).not.toHaveProperty('data-ctfl-refs');
    expect(JSON.parse(attributes['data-ctfl-attribution']!)).toEqual({
      references: { b: ref('b') },
    });
  });

  it('writes a node as its roots, space-separated', () => {
    expect(
      resolveExperienceTrackingAttributes({ keys: ['a', 'b', 'c'], roots: ['b', 'c'], slots: {} })
    ).toEqual({ 'data-ctfl-refs': 'b c' });
  });

  it('writes nothing for a node without roots', () => {
    expect(resolveExperienceTrackingAttributes({ keys: ['a'], roots: [], slots: {} })).toEqual({});
  });

  it('writes a single reference as its key', () => {
    expect(resolveExperienceTrackingAttributes(ref('k', 'Slot'))).toEqual({
      'data-ctfl-refs': 'k',
    });
  });

  it('writes nothing without attribution', () => {
    expect(resolveExperienceTrackingAttributes(undefined)).toEqual({});
  });

  describe('with real plans', () => {
    it.each(PAYLOADS)('%s round-trips through the blob parser', async (_, payload) => {
      const plan = await resolveExperience(payload, config);
      const attribution = plan.attribution!;
      expect(attribution).toBeDefined();

      const attributes = resolveExperienceTrackingAttributes(attribution);
      const blob = JSON.parse(attributes['data-ctfl-attribution']!);

      expect(blob.identity).toBe(attribution.identity);
      const log = { warn: vi.fn() };
      const parsed = parseReferenceRecords(blob, log);
      expect(Object.fromEntries(parsed.records)).toEqual(attribution.references);
      expect(parsed.identity).toBe(attribution.identity);
      expect(log.warn).not.toHaveBeenCalled();
      expect(attributes['data-ctfl-refs']).toBe(attribution.experience);
    });
  });
});
