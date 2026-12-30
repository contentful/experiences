import { resolveExperienceTrackingAttributes } from '@contentful/experiences-runtime';
import type { NodeAttribution } from '@contentful/experiences-sdk-core';

import type { ExperienceRootProps, ExperienceTrackingOptions } from './root-binding-types.js';

/**
 * `data-ctfl-refs` for a node's roots, plus the optimization-compatible overrides.
 * NT-4732: the seam for unwrapped nodes. The default render path does not use it, because a node's
 * wrapper carries its references.
 */
export function getNodeTrackingAttributes(
  attribution: NodeAttribution | undefined,
  { clickable, trackClicks, trackHovers, trackViews }: ExperienceTrackingOptions
): ExperienceRootProps {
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
