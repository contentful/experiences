/*
 * Server-safe Experience renderer. It renders the resolved plan directly.
 */

import type { ReactNode } from 'react';

import type { ExperienceContext, PortableRenderPlan } from '@contentful/experiences-sdk-core';

import { ExperienceBoundary, hasPlanWrapper } from './experience-boundary.js';
import { planTrackingAttributes } from './reference-wrapper.js';
import { isInstrumentationEnabled, type InstrumentationSource } from './instrumentation.js';
import type { ReferenceWrapperOptionsProps } from '../tracking/reference-wrapper-types.js';

import { ComponentError } from '../diagnostics/component-error.js';
import { DebugExperience } from '../diagnostics/debug-experience.js';
import { ExperienceProvider } from './context.js';
import { MissingComponent } from '../diagnostics/missing-component.js';
import { NodesRenderer, type RenderError, type RenderUnknown } from './nodes-renderer.js';
import type { Config, RenderContext } from '../registry/types.js';

const DEFAULT_CONTEXT: ExperienceContext = {
  debug: false,
  metadata: {},
};

const noopTrackingRef = (): void => {};

export interface ServerExperienceRendererProps extends ReferenceWrapperOptionsProps {
  /**
   * The runtime, for its `config.disableInstrumentation`. A Server Component has no runtime context,
   * so the instrumentation switch reaches it here. Omit it to render wrappers.
   */
  experiences?: InstrumentationSource;
  experience: PortableRenderPlan | null | undefined;
  config: Config;
  /** Shallow-merges over the plan's `metadata`. Only needed to override it. */
  metadata?: Record<string, unknown>;
  /**
   * Observability switch. When on: renders the visible missing-component box,
   * turns the default `renderUnknown` fallback into the debug component, and
   * auto-mounts `<DebugExperience>` (the resolved-plan JSON panel) after the
   * tree. Defaults to the plan's `debug`.
   */
  debug?: boolean;
  /** Override the fallback rendered for unregistered component types. */
  renderUnknown?: RenderUnknown;
  /** Override the fallback rendered when a registered component throws. */
  renderError?: RenderError;
  /**
   * Put the plan's records in the `data-ctfl-attribution` blob (`{ identity?, references }`), for
   * output the browser never renders again, such as a React Server Component. The browser may
   * receive only that HTML. Leave it off when a Client Component renders the same plan, or when
   * the hand-off already carries the records: the blob is then identity-only and server and
   * client markup match.
   */
  embedRecords?: boolean;
}

export function ServerExperienceRenderer({
  experience,
  config,
  metadata,
  debug,
  experiences,
  wrapper,
  scope,
  component,
  clickable,
  trackClicks,
  trackHovers,
  trackViews,
  children,
  renderUnknown = MissingComponent,
  renderError = ComponentError,
  embedRecords = false,
}: ServerExperienceRendererProps): ReactNode {
  if (!experience) return null;
  // The only other place the instrumentation switch is read. The server never writes the store.
  const instrumented = isInstrumentationEnabled(experiences);

  // `??`, not `||`, so an explicit `debug={false}` overrides a debug-on plan.
  const resolvedDebug = debug ?? experience.debug;
  const renderContext: RenderContext = {
    ...DEFAULT_CONTEXT,
    debug: resolvedDebug,
    metadata: { ...DEFAULT_CONTEXT.metadata, ...experience.metadata, ...(metadata ?? {}) },
  };

  // Render-time diagnostics (unregistered id, a component that threw),
  // collected into a plain array rather than React state: SSR is synchronous
  // top-down, so by the time `<DebugExperience>` renders — after the tree,
  // see the element-order note below — this array is already fully populated.
  // Seeded with the resolve-time diagnostics up front rather than spreading
  // them in later: `<DebugExperience>` below reads this array by reference
  // (`errors={renderDiagnostics}`), not a spread copy — a copy would be built
  // right here, before React ever renders `tree` and gets a chance to push
  // into it.
  const renderDiagnostics: Error[] = [...(experience.diagnostics ?? [])];
  // Dedup by message, the guard `NodeRenderer` used to hold in a `useRef`. It
  // lives here so that module stays hook-free and therefore server-renderable.
  // One pass on the server, so this mostly guards a node that reports the same
  // message from several slots.
  const seenDiagnostics = new Set(renderDiagnostics.map((error) => error.message));
  const onDiagnostic = (error: Error): void => {
    if (seenDiagnostics.has(error.message)) return;
    seenDiagnostics.add(error.message);
    renderDiagnostics.push(error);
  };

  const tree = (
    <NodesRenderer
      nodes={experience.nodes}
      config={config}
      renderUnknown={renderUnknown}
      renderError={renderError}
      onDiagnostic={onDiagnostic}
      wrapping={{
        enabled: instrumented,
        attribution: experience.attribution,
        scope,
        component,
        tracking: { clickable, trackClicks, trackHovers, trackViews },
      }}
    />
  );

  // The node tree renders BEFORE `<DebugExperience>` — required, not
  // stylistic. React's render is synchronous top-down; if DebugExperience
  // rendered first (as it used to), it would read `renderDiagnostics` before
  // any descendant had a chance to push into it, and always see it empty.
  return (
    <ExperienceProvider value={renderContext}>
      <ExperienceBoundary
        experience={experience}
        wrapper={wrapper}
        tracking={{ clickable, trackClicks, trackHovers, trackViews }}
        enabled={instrumented}
        records={embedRecords}
      >
        {children
          ? children(tree, {
              trackingAttributes: planTrackingAttributes(
                experience,
                instrumented,
                hasPlanWrapper(instrumented, wrapper),
                { clickable, trackClicks, trackHovers, trackViews },
                embedRecords
              ),
              trackingRef: noopTrackingRef,
            })
          : tree}
        {resolvedDebug ? (
          <DebugExperience experience={experience} errors={renderDiagnostics} />
        ) : null}
      </ExperienceBoundary>
    </ExperienceProvider>
  );
}
