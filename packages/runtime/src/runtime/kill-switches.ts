/** Turning instrumentation off also turns optimization off. */
export function isOptimizationDisabled(config: {
  readonly disableInstrumentation?: boolean;
  readonly disableOptimization?: boolean;
}): boolean {
  return config.disableOptimization === true || config.disableInstrumentation === true;
}
