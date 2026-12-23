/*
 * Builds the element drawn around one reference. Hook- and directive-free, so the server renderer
 * and a Server Component can call it. The client renderer draws the same spec through
 * `ClientReferenceWrapper`, which adds registration.
 */

import { createElement, type ElementType, type ReactNode } from 'react';

import {
  resolveExperienceTrackingAttributes,
  TRACKING_CLICKABLE_ATTRIBUTE,
} from '@contentful/experiences-runtime';
import type {
  PlanAttribution,
  PortableRenderPlan,
  ReferenceAttribution,
} from '@contentful/experiences-sdk-core';

import type {
  ReferenceWrapperConfig,
  ReferenceWrapperOptions,
} from '../tracking/reference-wrapper-types.js';
import type {
  ExperienceTrackingAttributes,
  ExperienceTrackingOptions,
} from '../tracking/root-binding-types.js';

/** What to draw: the element type and every prop except `children` and `ref`. */
export interface WrapperSpec {
  readonly element: ElementType;
  readonly props: Record<string, unknown>;
}

/** Draws a spec. The client renderer swaps in one that registers the element. */
export type WrapperRenderer = (
  spec: WrapperSpec,
  reference: ReferenceAttribution | undefined,
  children: ReactNode,
  key?: string
) => ReactNode;

export const renderWrapperElement: WrapperRenderer = (spec, _reference, children, key) =>
  createElement(spec.element, key === undefined ? spec.props : { ...spec.props, key }, children);

const RESERVED = /^data-ctfl-/;

/** Only `className`, `id`, `style`, `aria-*` and non-reserved `data-*` reach the wrapper. */
function pickPassThrough(source: Record<string, unknown>): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined) continue;
    if (
      name === 'className' ||
      name === 'id' ||
      name === 'style' ||
      name.startsWith('aria-') ||
      (name.startsWith('data-') && !RESERVED.test(name))
    ) {
      picked[name] = value;
    }
  }
  return picked;
}

/** Whether a wrapper setting asks for no element. `undefined` means the default wrapper. */
export const isUnwrapped = (wrapper: ReferenceWrapperConfig | undefined): boolean =>
  wrapper === false;

/**
 * Merges the integrator's wrapper object with the SDK's attributes. The SDK's `data-ctfl-*`
 * always win, and `style` merges after `display: contents`. `displayContents` is never changed
 * based on `as`.
 */
export function resolveWrapperSpec(
  wrapper: ReferenceWrapperOptions | undefined,
  reference: ReferenceAttribution | undefined,
  attributes: Record<string, unknown>
): WrapperSpec {
  const { as = 'div', displayContents = true, ...rest } = wrapper ?? {};
  const passThrough = pickPassThrough(rest);
  const style = displayContents
    ? { display: 'contents', ...(passThrough.style as object | undefined) }
    : passThrough.style;
  const props: Record<string, unknown> = {
    ...passThrough,
    ...(style === undefined ? {} : { style }),
    ...attributes,
  };
  // A component `as` also receives the reference the wrapper represents.
  if (typeof as !== 'string' && reference) props.reference = reference;
  return { element: as, props };
}

/** `data-ctfl-*` overrides for the tracking props that apply to a wrapper. */
export function trackingOverrideAttributes({
  clickable,
  trackClicks,
  trackHovers,
  trackViews,
}: ExperienceTrackingOptions): Record<string, unknown> {
  return {
    ...(clickable === undefined
      ? {}
      : { [TRACKING_CLICKABLE_ATTRIBUTE]: clickable === true ? true : undefined }),
    ...(trackClicks === undefined ? {} : { 'data-ctfl-track-clicks': trackClicks }),
    ...(trackHovers === undefined ? {} : { 'data-ctfl-track-hovers': trackHovers }),
    ...(trackViews === undefined ? {} : { 'data-ctfl-track-views': trackViews }),
  };
}

/** The attributes of one reference wrapper: its key, plus the tracking overrides that apply. */
export function referenceWrapperAttributes(
  reference: ReferenceAttribution,
  tracking?: ExperienceTrackingOptions
): Record<string, unknown> {
  return {
    ...resolveExperienceTrackingAttributes(reference),
    ...(tracking ? trackingOverrideAttributes(tracking) : {}),
  };
}

/**
 * The plan wrapper's attributes. It carries the container marker, an identity-only blob that
 * binds to the records the hand-off or `setPlan` wrote for that identity, never the records
 * themselves, so a component that renders on both server and client emits the same markup.
 * Without an identity the marker is `{ "references": {} }`: the container still bounds its
 * references, and the client binds them through the plan wrapper element itself. That only holds
 * while the renderer draws that wrapper: with `wrapper={false}` nothing links the Experience to the
 * integrator's element, so it goes untracked until the plan has an `experienceId`.
 *
 * `records` is for output the browser never renders again (a React Server Component): the
 * browser may receive only that HTML, so the blob carries the whole `{ identity?, references }`.
 */
export function planWrapperAttributes(
  attribution: PlanAttribution | undefined,
  tracking: ExperienceTrackingOptions,
  records = false
): Record<string, unknown> {
  return {
    ...resolveExperienceTrackingAttributes({
      references: records ? (attribution?.references ?? {}) : {},
      ...(attribution?.identity === undefined ? {} : { identity: attribution.identity }),
      ...(attribution?.experience === undefined ? {} : { experience: attribution.experience }),
    }),
    ...trackingOverrideAttributes(tracking),
  };
}

/**
 * The plan's attributes for an element the integrator draws (`wrapper={false}`). Empty when the
 * renderer draws the plan wrapper, which already carries them, or when instrumentation is off.
 */
export function planTrackingAttributes(
  plan: PortableRenderPlan,
  instrumented: boolean,
  planWrapped: boolean,
  tracking: ExperienceTrackingOptions,
  records = false
): ExperienceTrackingAttributes {
  if (!instrumented || planWrapped) return {};
  return planWrapperAttributes(plan.attribution, tracking, records) as ExperienceTrackingAttributes;
}
