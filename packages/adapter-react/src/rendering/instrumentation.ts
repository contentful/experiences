/*
 * The one place the instrumentation switch is read: `experiences.config.disableInstrumentation`.
 * The optimization switch does not change markup, so it is not read here.
 */

/** The part of a runtime the switch lives on. A snapshot runtime has no `config`. */
export interface InstrumentationSource {
  readonly config?: { readonly disableInstrumentation?: boolean };
}

export function isInstrumentationEnabled(
  experiences: InstrumentationSource | null | undefined
): boolean {
  return experiences?.config?.disableInstrumentation !== true;
}

/**
 * The switch as the client renderer sees it. The provider carries it from the first render, so a
 * snapshot runtime agrees with the server render; a bare live runtime is read directly.
 */
export function isRuntimeInstrumented(
  runtime:
    | {
        readonly disableInstrumentation?: boolean;
        readonly isLive: boolean;
        readonly sdk: object;
      }
    | null
    | undefined
): boolean {
  if (!runtime) return true;
  if (runtime.disableInstrumentation !== undefined) return runtime.disableInstrumentation !== true;
  return runtime.isLive ? isInstrumentationEnabled(runtime.sdk as InstrumentationSource) : true;
}
