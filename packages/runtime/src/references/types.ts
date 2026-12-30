import type {
  NodeAttribution,
  PlanAttribution,
  ReferenceAttribution,
} from '@contentful/experiences-sdk-core';

/** Marks a plan container and carries `{ identity?, references }` as JSON. */
export const TRACKING_ATTRIBUTION_ATTRIBUTE = 'data-ctfl-attribution';

/** Space-separated reference keys. The attribute does not say which kind a key is. */
export const TRACKING_REFS_ATTRIBUTE = 'data-ctfl-refs';

/**
 * Opts an element into click tracking when it is not otherwise interactive. Links, buttons, form
 * controls, `[role="button"]`, `[role="link"]` and elements with an `onclick` handler count already.
 * Set it to `"true"`. Callers that take a `clickable` option emit it; the attribute resolvers do not.
 */
export const TRACKING_CLICKABLE_ATTRIBUTE = 'data-ctfl-clickable';

export interface TrackingAttributes {
  [TRACKING_ATTRIBUTION_ATTRIBUTE]?: string;
  [TRACKING_REFS_ATTRIBUTE]?: string;
}

/** What `resolveExperienceTrackingAttributes` accepts. The three shapes have disjoint member names. */
export type TrackingAttributionInput = PlanAttribution | NodeAttribution | ReferenceAttribution;

/**
 * One rendered instance of a plan, compared by identity. On the DOM path it is the container
 * element that carries the blob. On the reference path it is the render root the adapter owns.
 */
export type PlanOccurrence = object;

/** A reference resolved for an element: the key, its whole record, and the occurrence it belongs to. */
export interface ResolvedReference {
  readonly key: string;
  readonly reference: ReferenceAttribution;
  readonly occurrence: PlanOccurrence;
}

/**
 * Writes bound to one render root. Create it once per root (`forOccurrence`) and hand it to the
 * components below, so `setPlan` and `register` always agree on the occurrence.
 */
export interface ReferenceScope<TElement extends object = object> {
  /** Write a plan's attribution for this occurrence. Replaces what it held. Returns the release. */
  setPlan(plan: PlanLike | undefined): () => void;
  /** Link an element to a record. It binds to this occurrence's plan records, whichever came first. */
  register(element: TElement, reference: ReferenceAttribution): () => void;
}

/** What `setPlan` reads from a plan. */
export interface PlanLike {
  readonly attribution?: PlanAttribution;
}

/** Raw attribute values the DOM scanner read. The store parses them; the scanner keeps no state. */
export interface DOMReferenceInput {
  /** The element's `data-ctfl-refs`. */
  readonly refs: string | null | undefined;
  /** The nearest `data-ctfl-attribution` element, which may be the element itself. */
  readonly container: object;
  /** The container's raw `data-ctfl-attribution` value. */
  readonly attribution: string | null | undefined;
}

/** The elements whose link state changed since the last notification. */
export interface ReferenceChange<TElement extends object = object> {
  /** Elements that went from no links to at least one. */
  readonly linked: readonly TElement[];
  /** Elements that went from at least one link to none. */
  readonly unlinked: readonly TElement[];
}

/** Non-reactive, synchronous, DOM-free store of references. One per runtime. */
export interface ExperienceReferences<TElement extends object = object> {
  /**
   * Write a plan that has no container or render root of its own, such as the hand-off plan. Its
   * records are shared by the plan's `identity`, so a container whose blob carries that identity
   * resolves them. Returns the release, which is safe to run more than once. Inert when
   * instrumentation is disabled. Use `forOccurrence` for a render.
   */
  setPlan(plan: PlanLike | undefined): () => void;
  /** Bind writes to one render root. Pass the root once; every write through it shares it. */
  forOccurrence(occurrence: PlanOccurrence): ReferenceScope<TElement>;
  /** The DOM path's entry point. The container's blob is parsed once per container and raw string. */
  writeDOMReferences(element: TElement, input: DOMReferenceInput): () => void;
  /** The references an element resolves to, in the order the element lists them. */
  lookup(element: TElement): readonly ResolvedReference[];
  /**
   * Coarse: one call per effective change to what `lookup` can return. That is a plan write or
   * release, or an element link or unlink. No-ops (an identical blob, a repeated link) do not fire.
   * The change lists the elements that became linked or unlinked, so a consumer can observe
   * elements it never held. Both are empty for a plan write; re-read through `lookup`. An element
   * linked and unlinked inside one `batch` appears in neither. A throwing listener affects nobody
   * else. Wrap bulk writes in `batch` to get one call.
   */
  subscribe(listener: (change: ReferenceChange<TElement>) => void): () => void;
  /** Elements that currently hold at least one link, for a consumer that subscribes late. Held weakly. */
  linkedElements(): readonly TElement[];
  /** Run `fn`, then notify once if anything changed inside it. Calls may nest. */
  batch(fn: () => void): void;
  /** Drop everything and ignore later writes. */
  dispose(): void;
}
