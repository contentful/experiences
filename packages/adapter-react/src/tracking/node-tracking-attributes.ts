import { resolveExperienceTrackingAttributes } from '@contentful/experiences-runtime';
import type { NodeAttribution } from '@contentful/experiences-sdk-core';

import type {
  ExperienceTrackingAttributes,
  ExperienceTrackingOptions,
} from './root-binding-types.js';

/**
 * `data-ctfl-refs` for a node's roots, plus the optimization-compatible overrides.
 * `useExperienceNode()` and a node's root binding use it for the references no wrapper carries.
 */
export function getNodeTrackingAttributes(
  attribution: NodeAttribution | undefined,
  { clickable, trackClicks, trackHovers, trackViews }: ExperienceTrackingOptions
): ExperienceTrackingAttributes {
  return {
    ...resolveExperienceTrackingAttributes(attribution),
    ...(clickable === undefined
      ? {}
      : { 'data-ctfl-clickable': clickable === true ? true : undefined }),
    ...(trackClicks === undefined ? {} : { 'data-ctfl-track-clicks': trackClicks }),
    ...(trackHovers === undefined ? {} : { 'data-ctfl-track-hovers': trackHovers }),
    ...(trackViews === undefined ? {} : { 'data-ctfl-track-views': trackViews }),
  };
}
