/*
 * The attribute contract is owned by `@contentful/experiences-runtime`: the writer, the attribute
 * names and the store that parses what the writer emits. This subpath stays as a re-export for
 * anyone already importing it from here.
 */
export {
  resolveExperienceTrackingAttributes,
  TRACKING_ATTRIBUTION_ATTRIBUTE,
  TRACKING_CLICKABLE_ATTRIBUTE,
  TRACKING_REFS_ATTRIBUTE,
} from '@contentful/experiences-runtime';
export type { TrackingAttributes, TrackingAttributionInput } from '@contentful/experiences-runtime';
