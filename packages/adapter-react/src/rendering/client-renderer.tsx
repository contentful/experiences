/*
 * Client Experience renderer. It renders the resolved plan directly, with no
 * browser-only design-property work.
 */

'use client';

import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import type { ExperienceContext, PortableRenderPlan } from '@contentful/experiences-sdk-core';

import { renderClientPlanWrapper, renderClientWrapper } from './client-reference-wrapper.js';
import { planTrackingAttributes } from './reference-wrapper.js';
import { ExperienceBoundary, hasPlanWrapper } from './experience-boundary.js';
import { isRuntimeInstrumented } from './instrumentation.js';
import { NodeRootBoundaryContext } from '../tracking/bound-node-roots.js';
import { ReferenceRoot, ReferenceRootContext } from '../tracking/reference-root.js';
import type { ReferenceWrapperOptionsProps } from '../tracking/reference-wrapper-types.js';
import type { OnExperienceNodeRoot } from '../tracking/root-binding-types.js';

import { ComponentError } from '../diagnostics/component-error.js';
import { DiagnosticReporterContext } from '../diagnostics/component-error-boundary.js';
import { DebugExperience } from '../diagnostics/debug-experience.js';
import { ExperienceProvider } from './context.js';
import { MissingComponent } from '../diagnostics/missing-component.js';
import { NodesRenderer, type RenderError, type RenderUnknown } from './nodes-renderer.js';
import type { Config, RenderContext } from '../registry/types.js';
import { RuntimeContext } from '../runtime/context.js';

const DEFAULT_CONTEXT: ExperienceContext = {
  debug: false,
  metadata: {},
};

export interface ClientExperienceRendererProps extends ReferenceWrapperOptionsProps {
  experience: PortableRenderPlan | null | undefined;
  config: Config;
  /** Shallow-merges over the plan's `metadata`. Only needed to override it. */
  metadata?: Record<string, unknown>;
  /**
   * Observability switch. When on: renders the visible missing-component box,
   * turns the default `renderUnknown` fallback into the debug component, and
   * auto-mounts `<DebugExperience>` after the tree. Defaults to the plan's `debug`.
   */
  debug?: boolean;
  renderUnknown?: RenderUnknown;
  onNodeRoot?: OnExperienceNodeRoot;
  /** Override the fallback rendered when a registered component throws. */
  renderError?: RenderError;
}

export function ClientExperienceRenderer({
  experience,
  config,
  metadata,
  debug,
  wrapper,
  scope,
  component,
  clickable,
  trackClicks,
  trackHovers,
  trackViews,
  children,
  onNodeRoot,
  renderUnknown = MissingComponent,
  renderError = ComponentError,
}: ClientExperienceRendererProps): ReactNode {
  // The instrumentation switch is read here and in the server renderer, nowhere else. The provider
  // carries it into the snapshot phase, so a snapshot runtime agrees with the live one.
  const runtime = useContext(RuntimeContext);
  const live = runtime?.isLive ? runtime.sdk : undefined;
  const instrumented = isRuntimeInstrumented(runtime);
  const references = live?.references;
  const planReferences = experience?.attribution?.references;
  // One render root per runtime and plan: its scope is created once and shared by every wrapper.
  const root = useMemo(
    () => new ReferenceRoot(references, planReferences),
    [references, planReferences]
  );
  // The plan wrapper's element, for the `onNodeRoot` boundary check.
  const boundary = useMemo(
    () => ({
      get current() {
        return root.element;
      },
    }),
    [root]
  );
  const planWrapped = hasPlanWrapper(instrumented, wrapper);
  const attribution = experience?.attribution;
  const experienceKey = attribution?.experience;
  const experienceRecord = experienceKey ? attribution?.references[experienceKey] : undefined;
  // The element `trackingRef` linked, and the release for its registration.
  const linked = useRef<{ element: HTMLElement; release: (() => void) | undefined } | undefined>(
    undefined
  );
  // Follows the render root and the plan, like the plan wrapper's ref: a callback that kept the
  // first root would leave a new root without its occurrence element.
  const trackingRef = useCallback(
    (element: HTMLElement | null) => {
      const previous = linked.current;
      linked.current = undefined;
      if (previous) {
        previous.release?.();
        if (root.element === previous.element) root.element = null;
      }
      if (!element || !instrumented || planWrapped) return;
      root.element = element;
      linked.current = {
        element,
        release: experienceRecord ? root.scope()?.register(element, experienceRecord) : undefined,
      };
    },
    [root, instrumented, planWrapped, experienceRecord]
  );
  const warnedBoundary = useRef(false);
  useEffect(() => {
    if (!experience || !instrumented) return;
    return root.scope()?.setPlan(experience);
  }, [root, experience, instrumented]);
  useEffect(() => {
    if (
      process.env.NODE_ENV === 'production' ||
      warnedBoundary.current ||
      !experience ||
      !onNodeRoot ||
      !planWrapped ||
      root.element
    ) {
      return;
    }
    warnedBoundary.current = true;
    console.warn(
      '[@contentful/experiences-react] ClientExperienceRenderer could not attach its plan wrapper ref. ' +
        'A custom "wrapper.as" component must forward the ref to its HTML root for "onNodeRoot" registration.'
    );
  }, [experience, onNodeRoot, planWrapped, root]);
  const warnedIdentity = useRef(false);
  const untrackedExperience =
    instrumented && !planWrapped && !!attribution?.experience && attribution.identity === undefined;
  useEffect(() => {
    if (
      process.env.NODE_ENV === 'production' ||
      warnedIdentity.current ||
      !untrackedExperience ||
      root.element
    ) {
      return;
    }
    warnedIdentity.current = true;
    console.warn(
      '[@contentful/experiences-react] The plan wrapper is not drawn ("wrapper={false}") and the plan has no ' +
        '"experienceId", so nothing links the Experience to your element: its views, hovers and clicks will ' +
        'not be tracked until the plan has an "experienceId".'
    );
  }, [untrackedExperience, root]);
  const [renderDiagnostics, setRenderDiagnostics] = useState<Error[]>([]);
  // A `setState` updater rather than the SSR renderer's plain-array push: this
  // tree stays mounted and interactive, so a component that throws well after
  // first paint (a later re-render, an event handler) must still make
  // `<DebugExperience>` re-render with the new diagnostic — a mutated array
  // wouldn't trigger that.
  //
  // `queueMicrotask` defers the actual `setState` call: most of these
  // diagnostics (component-not-registered, malformed-slot,
  // experience-template-not-registered) are reported synchronously from
  // *inside* NodeRenderer's own render body, i.e. while React is mid-render
  // of a descendant — calling this component's setState right there is
  // exactly React's "Cannot update a component while rendering a different
  // component" anti-pattern. Escaping to a microtask (same "break the
  // synchronous call chain" rationale as core's resolveData deferral)
  // schedules the update for after the current render/commit fully unwinds.
  // `component-render-error`, reported from `componentDidCatch`, is already
  // commit-phase-safe — deferring it too is harmless and keeps one code path.
  // This is client-only (NodeRenderer's own onDiagnostic call is unchanged
  // and stays synchronous — see nodes-renderer.tsx for why SSR needs that):
  // `ServerExperienceRenderer` threads a plain synchronous array-push
  // closure instead of this setState-backed one, so SSR is unaffected.
  const onDiagnostic = useCallback((error: Error) => {
    queueMicrotask(() => {
      // Dedup by message, the guard `NodeRenderer` used to hold in a `useRef`.
      // It lives here so that module stays hook-free and therefore usable from
      // a React Server Component. Returning `prev` unchanged also skips a
      // pointless re-render, which matters more here than on the server: every
      // ancestor re-render re-reports the same diagnostic.
      setRenderDiagnostics((prev) =>
        prev.some((seen) => seen.message === error.message) ? prev : [...prev, error]
      );
    });
  }, []);

  if (!experience) return null;
  // `??`, not `||`, so an explicit `debug={false}` overrides a debug-on plan.
  const resolvedDebug = debug ?? experience.debug;
  const renderContext: RenderContext = {
    ...DEFAULT_CONTEXT,
    debug: resolvedDebug,
    metadata: { ...DEFAULT_CONTEXT.metadata, ...experience.metadata, ...(metadata ?? {}) },
  };

  const tree = (
    <NodesRenderer
      nodes={experience.nodes}
      config={config}
      renderUnknown={renderUnknown}
      renderError={renderError}
      onDiagnostic={onDiagnostic}
      onNodeRoot={onNodeRoot}
      wrapping={{
        enabled: instrumented,
        attribution: experience.attribution,
        scope,
        component,
        tracking: { clickable, trackClicks, trackHovers, trackViews },
        renderWrapper: renderClientWrapper,
      }}
    />
  );

  return (
    <ExperienceProvider value={renderContext}>
      <ReferenceRootContext.Provider value={root}>
        <NodeRootBoundaryContext.Provider value={planWrapped ? boundary : undefined}>
          <ExperienceBoundary
            experience={experience}
            wrapper={wrapper}
            tracking={{ clickable, trackClicks, trackHovers, trackViews }}
            enabled={instrumented}
            renderPlanWrapper={renderClientPlanWrapper}
          >
            {/*
        Established here, not in `ServerExperienceRenderer`: this Provider
        (and the closure it carries) never crosses a Server→Client boundary
        because everything from `ClientExperienceRenderer` down is already
        client-rendered. `ComponentErrorBoundary` reads it via `contextType`
        to report a render-time throw without receiving a callback prop —
        see component-error-boundary.tsx for why that specifically matters.
      */}
            <DiagnosticReporterContext.Provider value={onDiagnostic}>
              {children
                ? children(tree, {
                    trackingAttributes: planTrackingAttributes(
                      experience,
                      instrumented,
                      planWrapped,
                      {
                        clickable,
                        trackClicks,
                        trackHovers,
                        trackViews,
                      }
                    ),
                    trackingRef,
                  })
                : tree}
            </DiagnosticReporterContext.Provider>
            {resolvedDebug ? (
              <DebugExperience
                experience={experience}
                errors={[...(experience.diagnostics ?? []), ...renderDiagnostics]}
              />
            ) : null}
          </ExperienceBoundary>
        </NodeRootBoundaryContext.Provider>
      </ReferenceRootContext.Provider>
    </ExperienceProvider>
  );
}
