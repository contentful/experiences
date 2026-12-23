/*
 * Recursive renderer over PortableRenderNodes. Resolved design values auto-fill
 * matching props (below content/resolveData) and are also available via
 * `useDesignValues()`.
 */

import { Fragment, createElement, type ReactNode } from 'react';

import {
  groupReferenceRuns,
  type PlanAttribution,
  type PortableRenderNode,
  type ReferenceAttribution,
  type ReferenceRun,
  type ReferenceRunItem,
} from '@contentful/experiences-sdk-core';

import type { ComponentErrorProps } from '../diagnostics/component-error.js';
import { ExperienceNode } from '../nodes/experience-node.js';
import type { MissingComponentProps } from '../diagnostics/missing-component.js';
import { resolveNodeProps } from '../nodes/resolve-node-props.js';
import { readRegistrationWrapperSettings, type Config } from '../registry/types.js';
import type {
  ComponentWrapperConfig,
  ReferencePlacement,
  ReferenceWrapperConfig,
  ScopeConfig,
  ScopeResult,
} from '../tracking/reference-wrapper-types.js';
import type {
  ExperienceTrackingOptions,
  OnExperienceNodeRoot,
} from '../tracking/root-binding-types.js';
import {
  isUnwrapped,
  referenceWrapperAttributes,
  renderWrapperElement,
  resolveWrapperSpec,
  type WrapperRenderer,
} from './reference-wrapper.js';

export type RenderUnknown = (props: MissingComponentProps) => ReactNode;
export type RenderError = (props: ComponentErrorProps) => ReactNode;

/**
 * Reports one render-time diagnostic (unregistered id, a component that
 * threw). `ServerExperienceRenderer` passes a closure that pushes onto a
 * plain array (SSR is synchronous top-down, so the array is fully populated
 * by the time `<DebugExperience>` reads it — see the element-order note
 * there). `ClientExperienceRenderer` passes a `setState` updater instead, so
 * `<DebugExperience>` re-renders reactively when a later interaction throws.
 */
export type DiagnosticReporter = (error: Error) => void;

/** How references are wrapped for one render. Absent or `enabled: false` renders no wrappers. */
export interface WrappingConfig {
  enabled: boolean;
  /** The plan's attribution, which `groupReferenceRuns` reads. */
  attribution: PlanAttribution | undefined;
  scope?: ScopeConfig;
  component?: ComponentWrapperConfig;
  /** Top-level tracking props. They default the Fragments' tracking. */
  tracking: ExperienceTrackingOptions;
  /** Draws a wrapper. The client path swaps in one that registers the element. */
  renderWrapper?: WrapperRenderer;
}

export interface NodesRendererProps {
  nodes: PortableRenderNode[];
  config: Config;
  renderUnknown: RenderUnknown;
  renderError: RenderError;
  onDiagnostic: DiagnosticReporter;
  onNodeRoot?: OnExperienceNodeRoot;
  wrapping?: WrappingConfig;
}

interface RenderShared {
  /** Keys of the references a wrapper element was drawn for. Every other root is carried. */
  wrapped?: ReadonlySet<string>;
  config: Config;
  renderUnknown: RenderUnknown;
  renderError: RenderError;
  onDiagnostic: DiagnosticReporter;
  onNodeRoot?: OnExperienceNodeRoot;
  wrapping?: WrappingConfig;
}

export function NodesRenderer({ nodes, wrapping, ...shared }: NodesRendererProps): ReactNode {
  if (!nodes.length) return null;
  return <Fragment>{renderList(nodes, { ...shared, wrapping }, {}, false)}</Fragment>;
}

const RUN_KINDS_WITH_TRACKING = new Set(['Experience', 'ExperienceFragment']);

/**
 * Renders one sibling list. With wrappers on, `groupReferenceRuns` turns it into runs and each run
 * gets exactly one wrapper. `ungrouped` is a slot's opt-out: that slot's own wrapper and the
 * Fragment wrappers inside it are skipped.
 */
function renderList(
  nodes: PortableRenderNode[],
  shared: RenderShared,
  placement: ReferencePlacement,
  ungrouped: boolean
): ReactNode[] {
  const { wrapping } = shared;
  if (!wrapping?.enabled) {
    return nodes.map((node, index) => renderNode(node, shared, placement, index));
  }
  return renderItems(groupReferenceRuns(nodes, wrapping.attribution), shared, placement, ungrouped);
}

function renderItems(
  items: ReferenceRunItem[],
  shared: RenderShared,
  placement: ReferencePlacement,
  ungrouped: boolean
): ReactNode[] {
  return items.map((item, index) =>
    item.kind === 'node'
      ? renderNode(item.node, shared, placement, index)
      : renderRun(item, shared, placement, ungrouped, index)
  );
}

function renderNode(
  node: PortableRenderNode,
  shared: RenderShared,
  placement: ReferencePlacement,
  index: number
): ReactNode {
  return <NodeRenderer key={node.nodeId ?? index} node={node} placement={placement} {...shared} />;
}

function renderRun(
  run: ReferenceRun,
  shared: RenderShared,
  placement: ReferencePlacement,
  ungrouped: boolean,
  index: number
): ReactNode {
  const wrapping = shared.wrapping!;
  const { reference } = run;
  const key = `${run.key}:${index}`;
  const slotOptOut =
    ungrouped &&
    (reference.kind === 'Slot' ||
      reference.kind === 'ExperienceFragment' ||
      reference.kind === 'InlineExperienceFragment');
  if (slotOptOut) {
    // An opted-out slot or Fragment draws no element, so its children carry its key.
    return <Fragment key={key}>{renderItems(run.items, shared, placement, ungrouped)}</Fragment>;
  }

  // `scope` runs once per run, here, where the renderer runs. Outermost runs resolve first.
  const result: ScopeResult =
    typeof wrapping.scope === 'function'
      ? wrapping.scope({ reference, ...placement })
      : (wrapping.scope ?? {});
  if (isUnwrapped(result.wrapper)) {
    const children = renderItems(run.items, shared, placement, ungrouped);
    return <Fragment key={key}>{children}</Fragment>;
  }
  const inside: RenderShared = { ...shared, wrapped: withKey(shared.wrapped, run.key) };
  const children = renderItems(run.items, inside, placement, ungrouped);

  const tracking: ExperienceTrackingOptions = RUN_KINDS_WITH_TRACKING.has(reference.kind)
    ? {
        ...(reference.kind === 'ExperienceFragment' ? wrapping.tracking : {}),
        ...definedTracking(result),
      }
    : {};
  return (wrapping.renderWrapper ?? renderWrapperElement)(
    resolveWrapperSpec(
      result.wrapper || undefined,
      reference,
      referenceWrapperAttributes(reference, tracking)
    ),
    reference,
    children,
    key
  );
}

function withKey(keys: ReadonlySet<string> | undefined, key: string): ReadonlySet<string> {
  return new Set(keys).add(key);
}

function definedTracking(result: ScopeResult): ExperienceTrackingOptions {
  const { clickable, trackClicks, trackHovers, trackViews } = result;
  return {
    ...(clickable === undefined ? {} : { clickable }),
    ...(trackClicks === undefined ? {} : { trackClicks }),
    ...(trackHovers === undefined ? {} : { trackHovers }),
    ...(trackViews === undefined ? {} : { trackViews }),
  };
}

interface NodeRendererProps extends RenderShared {
  node: PortableRenderNode;
  placement: ReferencePlacement;
}

function NodeRenderer({
  node,
  placement,
  config,
  renderUnknown,
  renderError,
  onDiagnostic,
  onNodeRoot,
  wrapping,
  wrapped,
}: NodeRendererProps): ReactNode {
  const shared: RenderShared = {
    wrapped,
    config,
    renderUnknown,
    renderError,
    onDiagnostic,
    onNodeRoot,
    wrapping,
  };
  if (!wrapping?.enabled) return renderBare(node, shared, []);

  // The node's own node-backed reference: the root of its chain whose record has a `nodeId`.
  const records = wrapping.attribution?.references ?? {};
  const ownKey = node.attribution?.roots.find((key) => hasNodeId(records[key]));
  const own: ReferenceAttribution | undefined = ownKey === undefined ? undefined : records[ownKey];

  let wrapper: ReferenceWrapperConfig | undefined;
  if (own) {
    const context = { registration: node.registration, ...placement };
    const fromComponent: ComponentWrapperConfig | undefined = wrapping.component;
    const result = typeof fromComponent === 'function' ? fromComponent(context) : fromComponent;
    // Each level replaces the lower ones whole: result, then registration, then the default.
    wrapper =
      result?.wrapper !== undefined
        ? result.wrapper
        : readRegistrationWrapperSettings(node, config).wrapper;
  }
  const ownWrapped = own !== undefined && !isUnwrapped(wrapper);
  // A node carries the roots that have a record and that no wrapper was drawn for.
  const carriers = (node.attribution?.roots ?? []).filter(
    (key) =>
      records[key] !== undefined && !shared.wrapped?.has(key) && !(ownWrapped && key === ownKey)
  );
  const rendered = renderBare(node, shared, carriers);
  if (rendered === null || !ownWrapped) return rendered;
  return (wrapping.renderWrapper ?? renderWrapperElement)(
    resolveWrapperSpec(wrapper || undefined, own, referenceWrapperAttributes(own)),
    own,
    rendered
  );
}

function renderBare(
  node: PortableRenderNode,
  shared: RenderShared,
  carriers: readonly string[]
): ReactNode {
  const { config, renderUnknown, renderError, onDiagnostic, onNodeRoot } = shared;
  const { kind, id } = node.registration;
  const isExperienceTemplate = kind === 'experienceTemplate';

  // Diagnostics are reported straight to `onDiagnostic`, synchronously during
  // render. Deliberate: this component is shared between SSR and CSR, and
  // `useEffect` never runs during `renderToStaticMarkup`/streaming SSR — an
  // effect-deferred report would silently vanish on the server.
  //
  // Dedup lives in `onDiagnostic` (see both renderers), not here. An ancestor
  // re-render re-executes this whole function, so an unregistered id or
  // malformed slot would otherwise be re-reported every time — the collectors
  // drop a message they already hold. Keeping the guard there rather than in a
  // `useRef` is what lets this module stay hook-free, and therefore usable from
  // a React Server Component: `ServerExperienceRenderer` renders it without a
  // `'use client'` boundary, which is what keeps `config` (component
  // references, unserializable) from having to cross one.

  // Pre-render each slot's children as an *array* of ReactNodes (one keyed
  // element per child), not a single wrapping node. A component can drop the
  // array straight into JSX for the common "just render them" case (React
  // renders keyed arrays), or map/filter/wrap the children individually.
  //
  // Slot name → prop name, for both node kinds: a coded Experience Template
  // declaring a `content` slot receives a `content` prop. `children` is not a
  // special case, just the conventional default slot name.
  const slotProps: Record<string, ReactNode[]> = {};
  for (const [slotName, children] of Object.entries(node.slots)) {
    // Defensive: `node.slots[x]` is typed as an array, but a hand-built
    // PortableRenderPlan (a supported path — customers can construct one
    // directly instead of going through `resolveExperience`) is not
    // type-checked at runtime. Warn + drop rather than letting `.map` throw.
    if (!Array.isArray(children)) {
      const message =
        `Slot "${slotName}" on ${kind} "${id}"${node.nodeId ? ` (node "${node.nodeId}")` : ''} ` +
        `is not an array of nodes; rendering it as empty instead of throwing.`;
      if (typeof console !== 'undefined') {
        console.warn(`[@contentful/experiences-react] ${message}`);
      }
      onDiagnostic(new Error(message));
      slotProps[slotName] = [];
      continue;
    }
    const ungrouped =
      readRegistrationWrapperSettings(node, config).slots?.[slotName]?.scope?.wrapper === false;
    slotProps[slotName] = renderList(
      children,
      shared,
      { parent: node.registration, slot: slotName },
      ungrouped
    );
  }

  const resolved = resolveNodeProps(node, config);
  if (resolved.status === 'unregistered') {
    // An unregistered Experience Template would blank the page if we swapped
    // it for the missing-component box, so warn and render its slot children
    // unwrapped — the content survives, the diagnostic names what's missing.
    if (isExperienceTemplate) {
      const message = `No experience template registered for id "${id}". Rendering its slot children without the experience template wrapper.`;
      if (typeof console !== 'undefined') {
        console.warn(`[@contentful/experiences-react] ${message}`);
      }
      onDiagnostic(new Error(message));
      return <Fragment>{Object.values(slotProps).flat()}</Fragment>;
    }
    // `MissingComponent` (the default `renderUnknown`) does its own
    // console.warn; a custom override may not, so the diagnostic is recorded
    // here regardless of which fallback ends up rendering.
    onDiagnostic(
      new Error(
        `No component registered for id "${id}"${node.nodeId ? ` (nodeId: ${node.nodeId})` : ''}.`
      )
    );
    return createElement(renderUnknown, { componentId: id, nodeId: node.nodeId });
  }
  // Slots go through the explicit `slots` prop so a slot can't collide with one
  // of ExperienceNode's own prop names.
  return (
    <ExperienceNode
      node={resolved}
      renderError={renderError}
      slots={slotProps}
      onNodeRoot={onNodeRoot}
      carriers={carriers}
    />
  );
}

function hasNodeId(reference: ReferenceAttribution | undefined): boolean {
  return !!reference && 'nodeId' in reference && reference.nodeId !== undefined;
}
