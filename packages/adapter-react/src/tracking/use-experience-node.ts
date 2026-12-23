'use client';

import { useContext, useEffect, useMemo, useRef } from 'react';

import type { NodeAttribution } from '@contentful/experiences-sdk-core';

import type { ContentfulComponent, ContentfulExperienceTemplate } from '../registry/types.js';
import { getNodeTrackingAttributes } from './node-tracking-attributes.js';
import { TRACKING_ATTRIBUTION_ATTRIBUTE } from '@contentful/experiences-runtime';
import { NodeCarriersContext } from './node-carriers.js';
import { ReferenceRootContext } from './reference-root.js';
import type {
  ExperienceTrackingAttributes,
  ExperienceTrackingOptions,
} from './root-binding-types.js';

/** A ref callback for one root. Stable for a given key. */
export type TrackingRef = (element: HTMLElement | null) => void | (() => void);

export interface ExperienceNodeTracking {
  /** The nearest node's raw Contentful payload, or `null` outside a rendered node. */
  contentful: ContentfulComponent | ContentfulExperienceTemplate | null;
  /** The node's references, as `contentful.attribution`. */
  attribution: NodeAttribution | undefined;
  /**
   * `data-ctfl-refs` and the tracking overrides for the references the renderer did not wrap.
   * Spread them on each root. Empty when the renderer wraps every reference.
   */
  trackingAttributes: ExperienceTrackingAttributes;
  /** Registers the element it is attached to with each reference the node carries. */
  trackingRef: TrackingRef;
  /**
   * One ref per root of a component with several roots. `key` is yours: different for each root of
   * the component, the same for the same root on every render.
   */
  getTrackingRef(key: string): TrackingRef;
}

const NO_ATTRIBUTES: ExperienceTrackingAttributes = {};
const DEFAULT_ROOT_KEY = '\0root';

/**
 * Carriers for a node, and the refs that register its elements.
 *
 * Apply `trackingAttributes` or `trackingRef` to a root, never both, and never to a reference the
 * renderer already wraps (those are empty).
 */
export function useExperienceNode(options: ExperienceTrackingOptions = {}): ExperienceNodeTracking {
  const value = useContext(NodeCarriersContext);
  const root = useContext(ReferenceRootContext);
  const contentful = value?.contentful ?? null;
  const attribution = contentful?.attribution;
  const carriers = value?.carriers;
  // Compared by content: the renderer builds the array on every render.
  const carrierKey = carriers?.join(' ') ?? '';
  const { clickable, trackClicks, trackHovers, trackViews } = options;

  const trackingAttributes = useMemo(
    () =>
      !carriers?.length
        ? NO_ATTRIBUTES
        : getNodeTrackingAttributes(
            { keys: attribution?.keys ?? [...carriers], roots: [...carriers], slots: {} },
            { clickable, trackClicks, trackHovers, trackViews }
          ),
    [carrierKey, attribution, clickable, trackClicks, trackHovers, trackViews]
  );

  // Elements by root key, and what each one registered. A ref only records the element; the
  // registration runs after the commit, when the plan wrapper's element (the occurrence) is set.
  const elements = useRef(new Map<string, HTMLElement>());
  const registered = useRef(new Map<string, { element: HTMLElement; release: () => void }>());
  const refs = useRef(new Map<string, TrackingRef>());
  const pending = useRef(false);
  const warnedNoAttribution = useRef(false);
  const live = useRef({ root, carriers });
  live.current = { root, carriers };

  function sync() {
    const { root: current, carriers: keys } = live.current;
    const scope = current?.scope();
    const records = current?.records;
    for (const [rootKey, entry] of registered.current) {
      if (elements.current.get(rootKey) === entry.element && scope && keys?.length) continue;
      entry.release();
      registered.current.delete(rootKey);
    }
    if (!scope || !records || !keys?.length) return;
    for (const [rootKey, element] of elements.current) {
      if (registered.current.has(rootKey)) continue;
      if (!warnedNoAttribution.current && !element.closest(`[${TRACKING_ATTRIBUTION_ATTRIBUTE}]`)) {
        warnedNoAttribution.current = true;
        console.warn(
          `[@contentful/experiences-react] A tracked element has no \`${TRACKING_ATTRIBUTION_ATTRIBUTE}\` element above it, so its reference keys cannot be resolved. Draw the plan wrapper or spread the Experience's \`trackingAttributes\` on an ancestor.`
        );
      }
      const releases = keys.flatMap((key) => {
        const record = records[key];
        return record ? [scope.register(element, record)] : [];
      });
      registered.current.set(rootKey, {
        element,
        release: () => releases.forEach((release) => release()),
      });
    }
  }

  function schedule() {
    if (pending.current) return;
    pending.current = true;
    queueMicrotask(() => {
      pending.current = false;
      sync();
    });
  }

  function createRef(rootKey: string): TrackingRef {
    return (element) => {
      if (element === null) {
        // React 18 calls the ref with `null`. React 19 runs the returned cleanup instead.
        elements.current.delete(rootKey);
        schedule();
        return undefined;
      }
      elements.current.set(rootKey, element);
      schedule();
      return () => {
        if (elements.current.get(rootKey) === element) elements.current.delete(rootKey);
        schedule();
      };
    };
  }

  function getTrackingRef(key: string): TrackingRef {
    let ref = refs.current.get(key);
    if (!ref) {
      ref = createRef(key);
      refs.current.set(key, ref);
    }
    return ref;
  }

  // The carriers or the render root changed: register again against the new ones.
  useEffect(() => {
    for (const entry of registered.current.values()) entry.release();
    registered.current.clear();
    sync();
  }, [root, carrierKey]);
  useEffect(
    () => () => {
      for (const entry of registered.current.values()) entry.release();
      registered.current.clear();
    },
    []
  );

  return {
    contentful,
    attribution,
    trackingAttributes,
    trackingRef: getTrackingRef(DEFAULT_ROOT_KEY),
    getTrackingRef,
  };
}
