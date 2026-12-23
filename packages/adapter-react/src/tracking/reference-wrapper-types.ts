/*
 * The wrapper configuration surface (ADR option 2): `wrapper`, `scope` and `component`, plus the
 * registration `wrapper` and `slots` fields. Types only, so registries and server modules can
 * import it freely.
 */

import type { CSSProperties, ElementType, ReactNode } from 'react';

import type { PortableRegistration, ReferenceAttribution } from '@contentful/experiences-sdk-core';

import type {
  ExperienceTrackingAttributes,
  ExperienceTrackingOptions,
} from './root-binding-types.js';

/**
 * Fields placed directly on a wrapper object. They reach the wrapper in every render state.
 * `data-ctfl-*` is reserved: the SDK's values always win.
 */
export interface ReferenceWrapperPassThrough {
  className?: string;
  id?: string;
  style?: CSSProperties;
  [attribute: `aria-${string}`]: string | number | boolean | undefined;
  [attribute: `data-${string}`]: string | number | boolean | undefined;
}

/** The element drawn around one reference. */
export interface ReferenceWrapperOptions extends ReferenceWrapperPassThrough {
  /**
   * Any HTML element that can have children, or a component that forwards the wrapper's
   * attributes, children and ref to its root. A component also receives `reference`.
   */
  as?: ElementType;
  /**
   * Defaults to `true`. `false` gives the wrapper its own box. The SDK never changes it based on
   * `as`.
   */
  displayContents?: boolean;
}

/** `false` renders no wrapper. */
export type ReferenceWrapperConfig = ReferenceWrapperOptions | false;

/**
 * Where a reference sits in the node tree. `parent` is the registration of the node whose slot
 * holds the reference and `slot` is that slot's name; both are `undefined` for the Experience's
 * top-level nodes. A run nested in another run keeps the owning node's `parent` and `slot`.
 */
export interface ReferencePlacement {
  readonly parent?: PortableRegistration;
  readonly slot?: string;
}

/** What a `scope` function receives. Read `reference.kind` to choose. */
export interface ScopeContext extends ReferencePlacement {
  readonly reference: ReferenceAttribution;
}

/** What a `scope` result may set. The tracking fields apply to Experiences and Fragments only. */
export interface ScopeResult extends ExperienceTrackingOptions {
  wrapper?: ReferenceWrapperConfig;
}

/**
 * Configures Fragments, inline Fragments, slots, composed template and component runs and nested
 * Experiences. The function form runs once per run, where the renderer runs.
 */
export type ScopeConfig = ScopeResult | ((context: ScopeContext) => ScopeResult);

/** What a `component` function receives. */
export interface ComponentContext extends ReferencePlacement {
  readonly registration: PortableRegistration;
}

/** What a `component` result may set. Analytics does not report on components. */
export interface ComponentResult {
  wrapper?: ReferenceWrapperConfig;
}

/** Configures node-backed Component and Experience Template references. */
export type ComponentWrapperConfig =
  ComponentResult | ((context: ComponentContext) => ComponentResult);

/** A registration's per-slot settings. `scope.wrapper: false` leaves that slot ungrouped. */
export interface SlotRegistration {
  scope?: { wrapper?: false };
}

/** What a renderer's children function receives next to the rendered nodes. */
export interface ExperienceRenderContext {
  /**
   * The plan's `data-ctfl-attribution` marker and `data-ctfl-refs` for the Experience. Spread them
   * on the one element that bounds the plan when `wrapper={false}`. Empty when the renderer draws
   * the plan wrapper, or when instrumentation is off.
   */
  readonly trackingAttributes: ExperienceTrackingAttributes;
  /**
   * A ref for the one element that bounds the plan, for when `wrapper={false}` and you don't want
   * `data-ctfl-*` attributes on it. It links that element to the Experience, and releases it when
   * the ref receives `null` or the element changes. Use it or `trackingAttributes`, never both. A
   * no-op when the renderer draws the plan wrapper, when instrumentation is off, and on the server.
   */
  readonly trackingRef: (element: HTMLElement | null) => void;
}

/** Props that configure the wrappers, shared by the client and the server renderer. */
export interface ReferenceWrapperOptionsProps extends ExperienceTrackingOptions {
  /**
   * Draws the rendered nodes inside your own element, with the plan's `trackingAttributes`
   * (ADR option 5). Combine it with `wrapper={false}`.
   */
  children?: (content: ReactNode, context: ExperienceRenderContext) => ReactNode;
  /** Configures the plan wrapper, and so the Experience. `false` renders no plan wrapper. */
  wrapper?: ReferenceWrapperConfig;
  scope?: ScopeConfig;
  component?: ComponentWrapperConfig;
}
