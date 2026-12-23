'use client';

import { createContext, useContext } from 'react';
import type { ContentfulExperiences, WebExperiencesRuntime } from '@contentful/experiences-web';

interface PresentationState {
  readonly error: Error | undefined;
  /** Activation/state hydration is terminal; this does not assert content or identity success. */
  readonly isContentReady: boolean;
  /**
   * The instrumentation kill switch, known from the first render. A snapshot runtime has no
   * `config`, so the provider carries the switch for it: the snapshot phase and the server render
   * draw the same wrappers as the live phase.
   */
  readonly disableInstrumentation?: boolean;
}

export type RuntimeContextValue = PresentationState &
  (
    | { readonly isLive: true; readonly sdk: ContentfulExperiences }
    | { readonly isLive: false; readonly sdk: WebExperiencesRuntime }
  );

export const RuntimeContext = createContext<RuntimeContextValue | null>(null);

export function useRuntimeContext(): RuntimeContextValue {
  const context = useContext(RuntimeContext);
  if (!context)
    throw new Error('Experiences hooks require an ExperiencesRoot or ExperiencesProvider.');
  return context;
}

export function useExperiences(): WebExperiencesRuntime {
  return useRuntimeContext().sdk;
}
