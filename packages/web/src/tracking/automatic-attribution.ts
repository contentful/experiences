import {
  TRACKING_ATTRIBUTION_ATTRIBUTE,
  TRACKING_REFS_ATTRIBUTE,
  type ExperienceReferences,
  type ResolvedReference,
} from '@contentful/experiences-runtime';

import type { TrackingAttribution } from './attribution.js';
import { toInteractionArgs, type InteractionKey } from './interaction-detector.js';

type AutomaticKey = Extract<InteractionKey, object>;

interface ElementLink {
  readonly refs: string | null;
  readonly container: Element;
  readonly attribution: string | null;
  readonly release: () => void;
}

/**
 * What the scanner offers the detectors. It reads raw attributes, hands them to the reference
 * store and reads records back; it keeps no key or kind lookup of its own.
 */
export interface ReferenceScanner {
  /** Every Experience and Fragment reference the element lists, in the order it lists them. */
  readAutomaticKeys(element: Element): AutomaticKey[];
  /** A manual-view root measures only its final tracked reference, independently of sibling roots. */
  readManualViewKey(element: Element): AutomaticKey | undefined;
  /** Drop the element's link in the store. Safe to call for an element that was never scanned. */
  forget(element: Element): void;
  /** Group scans so the store's subscribers hear about them once. */
  batch(fn: () => void): void;
  /** Drop every link this scanner wrote. */
  dispose(): void;
}

/** Analytics reports Experiences and Fragments only; every other kind is skipped. */
function toTrackingAttribution({ reference }: ResolvedReference): TrackingAttribution | undefined {
  if (reference.kind !== 'Experience' && reference.kind !== 'ExperienceFragment') return undefined;
  return {
    entityId: reference.entityId,
    entityKind: reference.kind,
    entityKindId: reference.entityKindId,
    variantId: reference.variantId,
    variantIndex: reference.variantIndex,
    optimizationId: reference.optimizationId,
    parentExperienceId: reference.parentExperienceId,
    parentVariantId: reference.parentVariantId,
    entryIds: reference.entryIds,
  };
}

/**
 * Creates the scanner for one reference store. A scan never throws: a key the store cannot resolve,
 * or a record of another kind, is simply absent from the result.
 */
export function createReferenceScanner(references: ExperienceReferences): ReferenceScanner {
  const links = new Map<Element, ElementLink>();
  // Key objects are the detectors' grouping identity, so an unchanged record keeps its object.
  const keys = new WeakMap<object, Map<string, { signature: string; key: AutomaticKey }>>();
  const manualViews = new WeakMap<Element, { signature: string; key: AutomaticKey }>();

  const forget = (element: Element): void => {
    const link = links.get(element);
    if (!link) return;
    links.delete(element);
    link.release();
  };

  /** Write the element's raw attributes into the store, once per distinct triple. */
  const write = (element: Element): void => {
    const refs = element.getAttribute(TRACKING_REFS_ATTRIBUTE);
    const container = element.closest(`[${TRACKING_ATTRIBUTION_ATTRIBUTE}]`);
    if (!refs?.trim() || !container) {
      forget(element);
      return;
    }
    const attribution = container.getAttribute(TRACKING_ATTRIBUTION_ATTRIBUTE);
    const held = links.get(element);
    if (held?.refs === refs && held.container === container && held.attribution === attribution)
      return;
    // Write before releasing so a changed element never passes through an empty state.
    const release = references.writeDOMReferences(element, { refs, container, attribution });
    links.set(element, { refs, container, attribution, release });
    held?.release();
  };

  const resolve = (element: Element): AutomaticKey[] => {
    write(element);
    return references.lookup(element).flatMap((resolved) => {
      const attribution = toTrackingAttribution(resolved);
      if (!attribution) return [];
      const signature = JSON.stringify(toInteractionArgs(attribution));
      let occurrence = keys.get(resolved.occurrence);
      if (!occurrence) keys.set(resolved.occurrence, (occurrence = new Map()));
      let cached = occurrence.get(resolved.key);
      if (cached?.signature !== signature) {
        cached = { signature, key: { localKey: resolved.key, attribution } };
        occurrence.set(resolved.key, cached);
      }
      return [cached.key];
    });
  };

  return {
    readAutomaticKeys: resolve,
    readManualViewKey(element) {
      const selected = resolve(element).at(-1);
      if (!selected) return undefined;
      const signature = JSON.stringify(toInteractionArgs(selected.attribution));
      let cached = manualViews.get(element);
      if (cached?.signature !== signature) {
        cached = { signature, key: { ...selected } };
        manualViews.set(element, cached);
      }
      return cached.key;
    },
    forget,
    batch: (fn) => references.batch(fn),
    dispose() {
      references.batch(() => {
        for (const element of [...links.keys()]) forget(element);
      });
    },
  };
}
