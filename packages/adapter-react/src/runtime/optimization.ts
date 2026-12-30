/*
 * The one place the adapter reads the optimization kill switch, resolved once by the runtime
 * (`disableOptimization`, or `disableInstrumentation`, which implies it). When it is off the
 * adapter adds no automatic page events; explicit consumer options still apply.
 */

/** The part of a live runtime the switch lives on. */
export interface OptimizationSource {
  readonly optimizationDisabled?: boolean;
}

export function isOptimizationEnabled(sdk: OptimizationSource | null | undefined): boolean {
  return sdk?.optimizationDisabled !== true;
}
