import { describe, expect, it } from 'vitest';
import type { PortableRenderPlan } from '@contentful/experiences-sdk-core';
import { getExperiencesCacheSafetyWarnings } from './experiences-handoff.js';
import { projectHandoffPlan } from './project-handoff-plan.js';

const full = {
  experienceId: 'experience',
  nodes: [{ id: 'a' }],
  metadata: { secret: true },
  debug: true,
  sourceMap: { sources: [] },
  attribution: { records: [] },
  personalization: { profile: { id: 'p' } },
  deliveryDiagnostics: [{ code: 'x' }],
  diagnostics: [new Error('boom')],
} as unknown as PortableRenderPlan;

describe('projectHandoffPlan', () => {
  it('keeps nodes, debug, experienceId and attribution and drops the rest', () => {
    const projected = projectHandoffPlan(full);
    expect(projected).toEqual({
      experienceId: 'experience',
      nodes: full.nodes,
      metadata: {},
      debug: true,
      diagnostics: [],
      attribution: full.attribution,
    });
  });

  it('omits experienceId and attribution when undefined', () => {
    const projected = projectHandoffPlan({
      nodes: [],
      metadata: {},
      debug: false,
      diagnostics: [],
    });
    expect('experienceId' in projected).toBe(false);
    expect('attribution' in projected).toBe(false);
  });

  it('does not mutate its input and survives JSON', () => {
    const projected = projectHandoffPlan(full);
    expect(full.personalization).toBeDefined();
    expect(full.sourceMap).toBeDefined();
    expect(JSON.parse(JSON.stringify(projected))).toEqual(projected);
  });

  it('keeps only the allowlisted metadata keys that exist', () => {
    const projected = projectHandoffPlan(
      { ...full, metadata: { locale: 'de', secret: true } } as PortableRenderPlan,
      { metadataKeys: ['locale', 'missing'] }
    );
    expect(projected.metadata).toEqual({ locale: 'de' });
  });

  it('produces output the cache-safety gate accepts in every scope', () => {
    const plan = projectHandoffPlan(full, { metadataKeys: ['secret'] });
    for (const cache of [{ scope: 'private-request' as const }, { scope: 'static' as const }]) {
      expect(
        getExperiencesCacheSafetyWarnings({
          spaceId: 's',
          environmentId: 'e',
          cache,
          plan,
        } as never)
      ).toEqual([]);
    }
  });
});
