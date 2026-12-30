import { resolveExperience } from '@contentful/experiences-sdk-core';
import type {
  ExperiencePayload,
  PlanAttribution,
  PortableRenderPlan,
  ReferenceAttribution,
} from '@contentful/experiences-sdk-core';

import { REPEATED_FRAGMENT_PAYLOAD } from '../../../../core/src/attribution-probe.fixtures.js';

export const experienceRecord: ReferenceAttribution = {
  key: 'e',
  kind: 'Experience',
  id: 'def',
  entityId: 'ent',
  variantId: 'v1',
};

export const slotRecord: ReferenceAttribution = { key: 's', kind: 'Slot', id: 'main' };

/** A minimal record of the given kind whose id is its key. */
export const ref = (key: string, kind: 'Component' | 'Slot' = 'Component'): ReferenceAttribution =>
  ({ key, kind, id: key }) as ReferenceAttribution;

export const planAttribution = (identity?: string): PlanAttribution => ({
  references: { e: experienceRecord, s: slotRecord },
  experience: 'e',
  ...(identity ? { identity } : {}),
});

/** A serialized `data-ctfl-attribution` value. */
export const blob = (value: unknown): string => JSON.stringify(value);

/** Resolves a core probe payload (the repeated-fragment one by default) into a real plan. */
export async function resolveFixturePlan(
  payload: unknown = REPEATED_FRAGMENT_PAYLOAD
): Promise<PortableRenderPlan> {
  const plan = await resolveExperience(payload as ExperiencePayload, { components: {} });
  if (!plan.attribution) throw new Error('fixture must resolve attribution');
  return plan;
}
