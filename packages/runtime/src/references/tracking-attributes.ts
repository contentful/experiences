import {
  TRACKING_ATTRIBUTION_ATTRIBUTE,
  TRACKING_REFS_ATTRIBUTE,
  type TrackingAttributes,
  type TrackingAttributionInput,
} from './types.js';

/**
 * Builds the tracking attributes for a plan, a node or a single reference.
 *
 * - Plan: spread onto each rendered Experience container. Carries the whole records once as
 *   `{ identity?, references }`, plus the Experience's own key when the plan has one.
 * - Node: spread onto the outermost element the node renders. Lists the references the node is
 *   top-level of, or nothing when there are none.
 * - Reference: lists that one key.
 *
 * The shapes have disjoint member names (`references`, `roots`, `kind`), so they are told apart
 * by those. It never emits `data-ctfl-clickable`; callers that take a `clickable` option do.
 */
export function resolveExperienceTrackingAttributes(
  attribution: TrackingAttributionInput | undefined
): TrackingAttributes {
  if (!attribution) return {};

  if ('references' in attribution) {
    const { identity, references, experience } = attribution;
    const attributes: TrackingAttributes = {
      // `JSON.stringify` omits an undefined `identity`.
      [TRACKING_ATTRIBUTION_ATTRIBUTE]: JSON.stringify({ identity, references }),
    };
    if (experience !== undefined) attributes[TRACKING_REFS_ATTRIBUTE] = experience;
    return attributes;
  }

  if ('roots' in attribution) {
    return attribution.roots.length > 0
      ? { [TRACKING_REFS_ATTRIBUTE]: attribution.roots.join(' ') }
      : {};
  }

  return { [TRACKING_REFS_ATTRIBUTE]: attribution.key };
}
