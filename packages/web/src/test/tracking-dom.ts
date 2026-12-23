import { vi } from 'vitest';
import {
  ExperienceReferenceStore,
  TRACKING_ATTRIBUTION_ATTRIBUTE,
  TRACKING_REFS_ATTRIBUTE,
} from '@contentful/experiences-runtime';
import type { TrackingAttribution } from '../tracking/attribution.js';
import { installIOPolyfill } from './dom.js';

export const EXPERIENCE: TrackingAttribution = {
  entityId: 'landing',
  entityKind: 'Experience',
  variantId: 'root-variant',
};
export const FRAGMENT: TrackingAttribution = {
  entityId: 'hero',
  entityKind: 'ExperienceFragment',
  variantId: 'hero-variant',
  parentExperienceId: 'landing',
  parentVariantId: 'root-variant',
};

export const ATTRIBUTIONS: Record<string, TrackingAttribution> = {
  'node-experience': EXPERIENCE,
  'node-fragment': FRAGMENT,
};

/** The record core writes for an Experience or Fragment reference. */
export const referenceRecord = (key: string, attribution: TrackingAttribution) => {
  const { entityKind, ...rest } = attribution;
  return { key, kind: entityKind, id: key, variantId: 'variant', ...rest };
};

/** A `data-ctfl-attribution` value: one record per key, plus any extra blob fields. */
export const attributionBlob = (
  attributions: Record<string, TrackingAttribution>,
  extra: Record<string, unknown> = {}
): string =>
  JSON.stringify({
    references: Object.fromEntries(
      Object.entries(attributions).map(([key, attribution]) => [
        key,
        referenceRecord(key, attribution),
      ])
    ),
    ...extra,
  });

/** Stamps a plan container with `attributions`. */
export function setAttributions(
  element: Element,
  attributions: Record<string, TrackingAttribution>
): void {
  element.setAttribute(TRACKING_ATTRIBUTION_ATTRIBUTE, attributionBlob(attributions));
}

export function createEvents() {
  return {
    references: new ExperienceReferenceStore(),
    trackView: vi.fn().mockResolvedValue(true),
    trackHover: vi.fn().mockResolvedValue(true),
    trackClick: vi.fn().mockResolvedValue(true),
  };
}

/** An element listing reference keys. Defaults to a `<button>` so clicks on it count as interactive. */
export function stamped(nodeId: string, tag = 'button'): HTMLElement {
  const element = document.createElement(tag);
  element.setAttribute(TRACKING_REFS_ATTRIBUTE, nodeId);
  return element;
}

export const click = (element: Element): void => {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
};

// Lets MutationObserver callbacks (microtasks) run.
export const flushMutations = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Explicit timer, IntersectionObserver and event doubles for coordinator tests. */
export function timedInteractions() {
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
  return { io: installIOPolyfill(), events: createEvents() };
}
