import type { PortableRenderPlan } from '@contentful/experiences-sdk-core';

export interface ProjectHandoffPlanOptions {
  /**
   * `metadata` keys the app vouches for as safe wherever the hand-off is cached or sent. Every
   * other key stays on the server. Default: none.
   */
  readonly metadataKeys?: readonly string[];
}

/**
 * Project a resolved plan to what reaches the browser: `experienceId`, `nodes`, `debug` and
 * `attribution`, plus the allowlisted `metadata` keys. The profile lives in the hand-off `state`, so
 * `personalization` is dropped, as are `deliveryDiagnostics` and `sourceMap`; `diagnostics` is
 * emptied. Pure: the input is never mutated.
 */
export function projectHandoffPlan(
  plan: PortableRenderPlan,
  options: ProjectHandoffPlanOptions = {}
): PortableRenderPlan {
  return {
    ...(plan.experienceId === undefined ? {} : { experienceId: plan.experienceId }),
    nodes: plan.nodes,
    metadata: Object.fromEntries(
      (options.metadataKeys ?? [])
        .filter((key) => Object.hasOwn(plan.metadata, key))
        .map((key) => [key, plan.metadata[key]])
    ),
    debug: plan.debug,
    diagnostics: [],
    ...(plan.attribution === undefined ? {} : { attribution: plan.attribution }),
  };
}
