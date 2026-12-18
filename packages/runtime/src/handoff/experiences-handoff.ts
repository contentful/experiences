import {
  ChangeArray,
  parseWithFriendlyError as parseOptimizationSchema,
} from '@contentful/optimization-api-client/api-schemas';
import * as z from 'zod/mini';
import type { PortableRenderPlan } from '@contentful/experiences-sdk-core';
import type {
  DestinationRedirectResult,
  PersonalizationOptions,
} from '@contentful/experiences-client';
import { EventProfileSchema, type EventProfile } from '../events/event-methods.js';
import {
  validatePreparedEvents,
  type PreparedPersonalizationEvent,
} from '../events/prepared-events.js';

export type ExperiencesCacheMetadata =
  | { readonly scope: 'private-request'; readonly key?: string }
  | {
      readonly scope: 'public-permutation';
      /** Caller-owned key covering Experience identity/revision, environment, locale, and every rendered permutation dimension. */
      readonly key: string;
      /** Application-owned invalidation tags; framework limits are enforced by the adapter. */
      readonly tags?: readonly string[];
    }
  | { readonly scope: 'static'; readonly key?: string };

export interface ExperiencesHandoff {
  readonly spaceId: string;
  readonly environmentId: string;
  readonly cache: ExperiencesCacheMetadata;
  /** Aggregate internal hydration data, including SDK-owned custom flags. */
  readonly state?: { readonly profile?: EventProfile; readonly changes?: ChangeArray };
  /** Continuation identity, not proof that prepared events were committed. */
  readonly profileId?: string;
  /**
   * The plan the server rendered, projected by `projectHandoffPlan`. Web writes its attribution
   * to the reference store before hydration. It carries no profile: `state` holds that.
   */
  readonly plan?: PortableRenderPlan;
  readonly replay?: {
    /** Application route identity: pathname plus search, beginning with `/`. */
    readonly routeKey: string;
    /** Exact finalized XDA-evaluated events, with at most one final page. */
    readonly events: readonly (
      PreparedPersonalizationEvent | NonNullable<PersonalizationOptions['events']>[number]
    )[];
    /** Captured content/request locale for Personalization, independent of event context. */
    readonly locale?: string;
  };
}

/** Content failure does not discard a valid evaluated replay. */
export interface FetchExperienceForHandoffResult {
  readonly handoff: ExperiencesHandoff;
  /**
   * The full resolved plan, for rendering on the server. It never leaves the process; what reaches
   * the browser is its projection, `handoff.plan`.
   */
  readonly plan?: PortableRenderPlan;
  readonly redirect?: DestinationRedirectResult['redirect'];
  readonly error?: unknown;
}

export type ExperiencesScope = Pick<ExperiencesHandoff, 'spaceId' | 'environmentId'>;

export type ExperiencesCacheSafetyWarningCode =
  | 'profile-state-in-public-cache'
  | 'missing-public-permutation-cache-key'
  | 'plan-private-data-in-handoff';

export interface ExperiencesCacheSafetyWarning {
  readonly code: ExperiencesCacheSafetyWarningCode;
  readonly message: string;
  readonly path?: readonly string[];
}

const PublicCacheTagsSchema = z.optional(
  z.array(z.string().check(z.refine((tag) => tag.trim() !== '')))
);

const CacheSchema = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('private-request'), key: z.optional(z.string()) }),
  z.object({
    scope: z.literal('public-permutation'),
    key: z.string(),
    tags: PublicCacheTagsSchema,
  }),
  z.object({ scope: z.literal('static'), key: z.optional(z.string()) }),
]);

const ReplayEnvelopeSchema = z.object({
  routeKey: z.string(),
  events: z.array(z.unknown()),
  locale: z.optional(z.string()),
});

const ExperiencesHandoffEnvelopeSchema = z.object({
  spaceId: z.string(),
  environmentId: z.string(),
  cache: CacheSchema,
  state: z.optional(
    z.object({ profile: z.optional(EventProfileSchema), changes: z.optional(ChangeArray) })
  ),
  profileId: z.optional(z.string()),
  // Pass-through: attribution records are validated by the reference store's `setPlan`.
  plan: z.optional(z.looseObject({ nodes: z.array(z.unknown()) })),
  replay: z.optional(ReplayEnvelopeSchema),
});

type HandoffEnvelope = Omit<ExperiencesHandoff, 'replay'> & {
  readonly replay?: Omit<NonNullable<ExperiencesHandoff['replay']>, 'events'> & {
    readonly events: readonly unknown[];
  };
};

function getPrivateHandoffPath(handoff: HandoffEnvelope): readonly string[] | undefined {
  if (handoff.state?.profile !== undefined) return ['state', 'profile'];
  if (handoff.state?.changes !== undefined) return ['state', 'changes'];
  if (handoff.profileId !== undefined) return ['profileId'];
  if (handoff.replay !== undefined) return ['replay'];
  return undefined;
}

/** Plan fields that may hold visitor or private data and never travel in a handoff. */
const HANDOFF_PLAN_PRIVATE_FIELDS = [
  'personalization',
  'deliveryDiagnostics',
  'sourceMap',
] as const;

/** Advisory cache diagnostics; callers choose when to assert. */
export function getExperiencesCacheSafetyWarnings(
  handoff: HandoffEnvelope
): readonly ExperiencesCacheSafetyWarning[] {
  const warnings: ExperiencesCacheSafetyWarning[] = [];
  const privatePath = getPrivateHandoffPath(handoff);
  if (handoff.cache.scope !== 'private-request' && privatePath !== undefined) {
    warnings.push({
      code: 'profile-state-in-public-cache',
      message:
        'Profile state, changes, identity and replay must not be included in public or static Experiences caches.',
      path: privatePath,
    });
  }
  for (const field of HANDOFF_PLAN_PRIVATE_FIELDS) {
    if (handoff.plan?.[field] === undefined) continue;
    warnings.push({
      code: 'plan-private-data-in-handoff',
      message: `A handoff plan must not carry ${field}; project it with projectHandoffPlan.`,
      path: ['plan', field],
    });
  }
  if (Array.isArray(handoff.plan?.diagnostics) && handoff.plan.diagnostics.length > 0) {
    warnings.push({
      code: 'plan-private-data-in-handoff',
      message: 'A handoff plan must have empty diagnostics; project it with projectHandoffPlan.',
      path: ['plan', 'diagnostics'],
    });
  }
  if (handoff.cache.scope === 'public-permutation' && !handoff.cache.key?.trim()) {
    warnings.push({
      code: 'missing-public-permutation-cache-key',
      message: 'Public Experiences permutations must include a nonempty cache.key.',
      path: ['cache', 'key'],
    });
  }
  return warnings;
}

/** Reject private data in public/static handoffs and a missing public key. */
export function assertExperiencesCacheSafety(handoff: HandoffEnvelope): void {
  const warnings = getExperiencesCacheSafetyWarnings(handoff);
  if (warnings.length !== 0) {
    throw new TypeError(warnings.map(({ message }) => message).join(' '));
  }
}

/** A handoff from another Contentful scope never mutates this runtime. */
export function assertExperiencesHandoffScope(
  handoff: ExperiencesScope,
  scope: ExperiencesScope
): void {
  if (handoff.spaceId !== scope.spaceId || handoff.environmentId !== scope.environmentId) {
    throw new TypeError('Experiences handoff does not match this space or environment');
  }
}

function validateHandoffEnvelope(handoff: HandoffEnvelope, scope?: ExperiencesScope): void {
  assertExperiencesCacheSafety(handoff);
  if (scope !== undefined) assertExperiencesHandoffScope(handoff, scope);
  if (handoff.replay !== undefined && !handoff.replay.routeKey.startsWith('/')) {
    throw new TypeError('Experiences handoff requires a pathname/search route key');
  }
}

/** @internal Browser replay consumption defers event validation to prepared admission. */
export function parseExperiencesHandoffEnvelope(
  input: unknown,
  scope?: ExperiencesScope
): HandoffEnvelope {
  const handoff = parseOptimizationSchema(
    ExperiencesHandoffEnvelopeSchema,
    input
  ) as HandoffEnvelope;
  validateHandoffEnvelope(handoff, scope);
  return handoff;
}

/** Strictly validate an untrusted handoff, including prepared events. This is metadata validation, not HTTP cache enforcement. */
export function parseExperiencesHandoff(
  input: unknown,
  scope?: ExperiencesScope
): ExperiencesHandoff {
  const { replay, ...handoff } = parseExperiencesHandoffEnvelope(input, scope);
  return {
    ...handoff,
    ...(replay === undefined
      ? {}
      : { replay: { ...replay, events: validatePreparedEvents(replay.events) } }),
  };
}

/** Validate trusted producer data with the same contract as browser input. */
export function createExperiencesHandoff(input: ExperiencesHandoff): ExperiencesHandoff {
  return parseExperiencesHandoff(input);
}
