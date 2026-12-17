/*
 * Turns an XDA Experience payload into a runtime-neutral PortableRenderPlan.
 * Walks nodes recursively, splits content + design props, runs any registered
 * `resolveData` hooks in parallel, and resolves design values for the renderer.
 */

import { resolveAttribution } from './attribution.js';
import { createDebugLogger, type DebugLogger } from './debug-logger.js';
import type {
  DesignPropValue,
  ExperienceContext,
  ExperienceDeliveryDiagnostic,
  ExperienceSourceMap,
  ExperienceNode,
  ExperiencePayload,
  PortableRegistration,
  PortableRenderNode,
  PortableRenderPlan,
  ResolveContext,
  ResolveToken,
} from './types.js';
import { applyTokenResolver, resolveDesignProperties } from './design-properties.js';

/**
 * Structural type the resolver walker depends on. Matches the React /
 * Svelte adapter `Config` shape but doesn't require importing them —
 * render-core stays decoupled from any framework.
 *
 * Registry values are typed as `unknown` because each adapter accepts
 * either a bare framework component (function / Svelte class / etc.) OR
 * a config-object shape with `{ component, defaults?, resolveData? }`.
 * The resolver only cares about `resolveData`; it duck-types each entry
 * at runtime and ignores anything without it.
 */
export interface ResolverConfig {
  components: Record<string, unknown>;
  experienceTemplates?: Record<string, unknown>;
  /**
   * Resolves `DesignToken` design properties to runtime values. Mirrors the
   * adapter `Config.resolveToken`, so server and client agree without the
   * caller re-supplying it. Used during server-side pre-resolution.
   */
  resolveToken?: ResolveToken;
}

function getResolver(
  entry: unknown
):
  | ((ctx: ResolveContext) => Record<string, unknown> | Promise<Record<string, unknown>>)
  | undefined {
  if (typeof entry !== 'object' || entry === null) return undefined;
  const candidate = (entry as { resolveData?: unknown }).resolveData;
  return typeof candidate === 'function'
    ? (candidate as (
        ctx: ResolveContext
      ) => Record<string, unknown> | Promise<Record<string, unknown>>)
    : undefined;
}

export interface ResolveExperienceOptions {
  /**
   * Arbitrary per-render metadata exposed to every resolver as
   * `ctx.experience.metadata`. Defaults to `{}`.
   */
  metadata?: Record<string, unknown>;
  /**
   * Observability switch. When on, `resolveExperience` logs the resolution
   * steps and per-node `resolveData` fan-out timings. Threads through to the
   * resolver context as `ctx.experience.debug`. Defaults to `false`.
   */
  debug?: boolean;
  /**
   * Source map carried onto the plan. An explicit map wins over
   * `payload.extensions.sourceMap`. Omit to use the payload's map, if it
   * carries one.
   */
  sourceMap?: ExperienceSourceMap;
}

const DEFAULT_EXPERIENCE: ExperienceContext = {
  debug: false,
  metadata: {},
};

function normalizeDeliveryDiagnostics(
  errors: unknown
): readonly ExperienceDeliveryDiagnostic[] | undefined {
  if (!Array.isArray(errors)) return undefined;
  const diagnostics: ExperienceDeliveryDiagnostic[] = [];
  for (const error of errors) {
    if (error === null || typeof error !== 'object') continue;
    const { fieldPath, message } = error as { fieldPath?: unknown; message?: unknown };
    if (typeof fieldPath === 'string' && typeof message === 'string') {
      diagnostics.push({ fieldPath, message });
    }
  }
  return diagnostics.length > 0 ? diagnostics : undefined;
}

/**
 * Registry lookup for a built node. A node's `kind` decides which half of the
 * customer Config owns its implementation — components and Experience
 * Templates are otherwise interchangeable at every other step.
 */
function lookupEntry(config: ResolverConfig, registration: PortableRegistration): unknown {
  return registration.kind === 'experienceTemplate'
    ? config.experienceTemplates?.[registration.id]
    : config.components[registration.id];
}

/**
 * Extract the id (component or experienceTemplate) from its
 * `ResourceLink` URN. Real URN shapes:
 *   crn:contentful:::experience:spaces/$self/environments/$self/components/<id>
 *   crn:contentful:::experience:spaces/$self/environments/$self/experienceTemplates/<id>
 *
 * The id is the final path segment. We split on `/` and take the last
 * non-empty piece so this also tolerates trailing slashes or alternative
 * prefix shapes.
 */
function extractIdFromUrn(urn: string): string {
  const segments = urn.split('/').filter((s) => s.length > 0);
  return segments[segments.length - 1] ?? urn;
}

/**
 * Read the ResourceLink a node points at. Which key is present is the only
 * difference between the two node variants: `experienceTemplate` means the
 * implementation lives in the customer's `experienceTemplates` registry,
 * `component` in `components`. Both carry ids in the same URN shape, the same
 * props shape, and the same slots — so everything downstream is kind-agnostic.
 *
 * `ExperienceNode` is a closed union, so a typed caller cannot produce anything
 * else. Payloads, however, are untrusted JSON at runtime, and the realistic way
 * a third shape arrives is a node kind *newer than this SDK*. Returns `null`
 * for anything unidentifiable rather than letting the ref access throw — see
 * `buildNode`.
 */
function readNodeRef(
  node: ExperienceNode
): { kind: PortableRegistration['kind']; urn: string } | null {
  const isExperienceTemplate = 'experienceTemplate' in node;
  const ref = isExperienceTemplate
    ? node.experienceTemplate
    : 'component' in node
      ? node.component
      : undefined;
  // Cast because the runtime value may violate the declared type: a node can
  // carry `component: {}`, which satisfies `'component' in node` but has no urn.
  const urn = (ref as { sys?: { urn?: unknown } } | undefined)?.sys?.urn;
  if (typeof urn !== 'string' || urn.length === 0) return null;
  return { kind: isExperienceTemplate ? 'experienceTemplate' : 'component', urn };
}

/**
 * Guards a top-level payload field that must be an array. A malformed or
 * partial payload (bad JSON, a hand-authored payload with the wrong shape)
 * should degrade to an empty experience rather than throwing and failing the
 * whole render — same "dropping beats throwing" rationale as
 * `warnUnrenderableNode` below, just one level up the tree.
 */
function ensureArray<T>(
  value: unknown,
  field: string,
  log: DebugLogger,
  diagnostics: Error[]
): T[] {
  if (Array.isArray(value)) return value as T[];
  const message =
    `Experience payload's "${field}" is not an array (got ${value === null ? 'null' : typeof value}); ` +
    `treating it as empty instead of throwing. This usually means a malformed or partial payload — ` +
    `check what produced it.`;
  if (typeof console !== 'undefined') {
    console.warn(`[@contentful/experiences] ${message}`);
  }
  log.log(message);
  diagnostics.push(new Error(message));
  return [];
}

/** Total node count in a payload subtree, the node itself included. */
function countPayloadNodes(node: ExperienceNode): number {
  const slots = (node as { slots?: Record<string, unknown> }).slots;
  let total = 1;
  if (slots && typeof slots === 'object') {
    for (const children of Object.values(slots)) {
      if (!Array.isArray(children)) continue;
      for (const child of children) total += countPayloadNodes(child as ExperienceNode);
    }
  }
  return total;
}

/**
 * The one case where a node is dropped. AIS-413 was the opposite failure —
 * a node kind the SDK recognized and could have rendered, skipped behind a
 * vague warning, taking its whole subtree with it — so the bar here is that
 * nothing vanishes without a diagnostic naming what was lost.
 *
 * Dropping beats throwing: a `resolveExperience` rejection fails the entire
 * experience, so one unrecognized node in a sidebar would take down every page
 * containing it, for a payload the customer does not control and cannot fix.
 */
function warnUnrenderableNode(node: ExperienceNode, log: DebugLogger, diagnostics: Error[]): void {
  const id = (node as { id?: unknown }).id;
  const label = typeof id === 'string' ? ` "${id}"` : '';
  const keys = Object.keys(node);
  const descendants = countPayloadNodes(node) - 1;
  const message =
    `Skipping unidentifiable node${label}: expected a \`component\` or \`experienceTemplate\` ` +
    `ResourceLink carrying a urn, got keys [${keys.join(', ')}]. Dropping it and ${descendants} ` +
    `descendant node(s). A payload node kind this SDK does not know is usually a version skew — ` +
    `upgrading @contentful/experiences-sdk-core may be all that is needed.`;
  if (typeof console !== 'undefined') {
    console.warn(`[@contentful/experiences] ${message}`);
  }
  log.log(message);
  diagnostics.push(new Error(message));
}

/**
 * Walk a sibling list into IR nodes, dropping any node `buildNode` cannot
 * identify. Used for both the top-level list and every slot.
 */
function buildNodes(
  nodes: ExperienceNode[],
  config: ResolverConfig,
  nodeRefs: PortableRenderNode[],
  log: DebugLogger,
  diagnostics: Error[]
): PortableRenderNode[] {
  const built: PortableRenderNode[] = [];
  for (const node of nodes) {
    const one = buildNode(node, config, nodeRefs, log, diagnostics);
    if (one !== null) built.push(one);
  }
  return built;
}

/**
 * Recursively turn a payload node into an IR node. The collected `nodeRefs`
 * array is for the resolver pass — every built node with a registered
 * resolver gets a reference appended so we can run them in parallel without
 * walking the tree twice.
 *
 * Returns `null` only for a node whose ResourceLink cannot be read, which
 * `warnUnrenderableNode` has already reported. Callers go through `buildNodes`.
 */
function buildNode(
  node: ExperienceNode,
  config: ResolverConfig,
  nodeRefs: PortableRenderNode[],
  log: DebugLogger,
  diagnostics: Error[]
): PortableRenderNode | null {
  const ref = readNodeRef(node);
  if (ref === null) {
    warnUnrenderableNode(node, log, diagnostics);
    return null;
  }
  const registration: PortableRegistration = {
    kind: ref.kind,
    id: extractIdFromUrn(ref.urn),
  };
  const nodeId = typeof node.id === 'string' ? node.id : undefined;

  const slots: Record<string, PortableRenderNode[]> = {};
  if (node.slots) {
    for (const [slotName, children] of Object.entries(node.slots)) {
      if (!Array.isArray(children)) {
        const message =
          `Slot "${slotName}" on ${registration.kind} "${registration.id}"` +
          `${nodeId ? ` (node "${nodeId}")` : ''} is not an array of nodes (got ` +
          `${children === null ? 'null' : typeof children}); treating it as empty instead of ` +
          `failing the whole experience. A hand-built payload with the wrong slot shape is the ` +
          `usual cause.`;
        if (typeof console !== 'undefined') {
          console.warn(`[@contentful/experiences] ${message}`);
        }
        log.log(message);
        diagnostics.push(new Error(message));
        slots[slotName] = [];
        continue;
      }
      slots[slotName] = buildNodes(children, config, nodeRefs, log, diagnostics);
    }
  }

  const built: PortableRenderNode = {
    registration,
    props: {
      content: { ...(node.contentProperties ?? {}) },
      // Resolved design values are written by the pre-resolution pass below.
      design: {},
      designRaw: { ...(node.designProperties ?? {}) } as Record<string, DesignPropValue>,
    },
    slots,
  };
  if (node.id) built.nodeId = node.id;
  if (getResolver(lookupEntry(config, registration))) {
    nodeRefs.push(built);
  }
  return built;
}

// Resolve a node's raw design values and tokens.
function preResolveDesignProperties(
  design: Record<string, DesignPropValue>,
  resolveToken: ResolveToken | undefined
): { props: Record<string, unknown>; unresolved: string[] } {
  return applyTokenResolver(resolveDesignProperties(design), resolveToken);
}

// Warn when resolveToken left tokens unresolved, so pass-through keys are diagnosable.
function warnUnresolvedTokens(
  label: string,
  unresolved: string[],
  log: DebugLogger,
  diagnostics: Error[]
): void {
  if (!unresolved.length) return;
  const message = `resolveToken returned undefined for token id(s) on "${label}": ${unresolved.join(', ')}. Resolved design (getDesignValues()) will carry the raw, unresolved DesignToken for those keys.`;
  if (typeof console !== 'undefined') {
    console.warn(`[@contentful/experiences] ${message}`);
  }
  log.log(`unresolved token id(s) on "${label}": ${unresolved.join(', ')}`);
  for (const tokenId of unresolved) {
    diagnostics.push(
      new Error(
        `Design token "${tokenId}" on ${label} has no \`resolveToken\` mapping; the raw token reaches the component unresolved.`
      )
    );
  }
}

// Depth-first token resolution for a node and its slot children.
function preResolveNodeTree(
  node: PortableRenderNode,
  resolveToken: ResolveToken | undefined,
  log: DebugLogger,
  diagnostics: Error[]
): void {
  const { props, unresolved } = preResolveDesignProperties(node.props.designRaw, resolveToken);
  node.props.design = props;
  warnUnresolvedTokens(
    `${node.registration.kind}:${node.registration.id}`,
    unresolved,
    log,
    diagnostics
  );
  for (const children of Object.values(node.slots)) {
    for (const child of children) {
      preResolveNodeTree(child, resolveToken, log, diagnostics);
    }
  }
}

/**
 * Turns an Experience payload (XDA response shape) into a PortableRenderPlan
 * ready to hand to a renderer. Walks the tree, classifies props, captures
 * slots, and runs any component-declared `resolveData` hooks (sync or async)
 * in parallel.
 *
 * Implementation note: the function is always async — even when no component
 * declares a resolver, the cost is one microtask. Customers get a single
 * uniform call site.
 */
export async function resolveExperience(
  payload: ExperiencePayload,
  config: ResolverConfig,
  options: ResolveExperienceOptions = {}
): Promise<PortableRenderPlan> {
  const log = createDebugLogger(options.debug, 'core');
  log.lazy('resolveExperience called with payload', () => payload);

  const diagnostics: Error[] = [];

  // A payload that isn't an object at all (missing fetch result, a raw
  // `null`/`undefined` handed in by a broken transform step) can't be
  // guarded field-by-field via `ensureArray` below — that only guards once
  // we're already inside a `payload.nodes` access. Guard the whole payload
  // first so we degrade to an empty experience instead of throwing a raw
  // TypeError, and report exactly one diagnostic rather than double-counting
  // once we also run `nodes` through `ensureArray`.
  const isPlainPayload = payload !== null && typeof payload === 'object';
  if (!isPlainPayload) {
    const message =
      `Experience payload is ${payload === null ? 'null' : typeof payload}, not an object; ` +
      `treating it as an empty experience (no nodes) instead of throwing. This ` +
      `usually means the fetch or transform pipeline handed resolveExperience a missing or ` +
      `malformed payload — check what produced it.`;
    if (typeof console !== 'undefined') {
      console.warn(`[@contentful/experiences] ${message}`);
    }
    log.log(message);
    diagnostics.push(new Error(message));
  }
  const payloadNodes = isPlainPayload
    ? ensureArray<ExperienceNode>(payload.nodes, 'nodes', log, diagnostics)
    : [];
  // Pass 1: walk the payload into the IR. Collect refs to nodes that need
  // resolveData so pass 2 can run them in parallel without re-walking.
  const nodeRefs: PortableRenderNode[] = [];
  const nodes: PortableRenderNode[] = buildNodes(payloadNodes, config, nodeRefs, log, diagnostics);
  log.log(`built ${nodes.length} top-level node(s); ${nodeRefs.length} declare resolveData`);

  // Pass 2: run every node's resolveData hook in parallel.
  const experience: ExperienceContext = {
    debug: options.debug ?? DEFAULT_EXPERIENCE.debug,
    metadata: {
      ...DEFAULT_EXPERIENCE.metadata,
      ...(options.metadata ?? {}),
    },
  };

  const tasks: Array<Promise<void>> = [];

  for (const node of nodeRefs) {
    const resolver = getResolver(lookupEntry(config, node.registration));
    if (!resolver) continue;
    const ctx: ResolveContext = {
      content: node.props.content,
      design: node.props.designRaw,
      experience,
    };
    tasks.push(
      // Deferred via `.then(() => resolver(ctx))` rather than
      // `Promise.resolve(resolver(ctx))`: the latter calls `resolver(ctx)`
      // eagerly as an argument, so a resolver that throws *synchronously*
      // escapes immediately instead of becoming a rejection. The `onFailure`
      // handler below never rethrows, so one broken resolver can't fail the
      // `Promise.all` for every other node.
      Promise.resolve()
        .then(() => resolver(ctx))
        .then(
          (resolved) => {
            node.props.resolved = resolved;
          },
          (err: unknown) => {
            const label = `${node.registration.kind}:${node.registration.id}`;
            const reason = err instanceof Error ? err.message : String(err);
            const message =
              `resolveData for ${label}${node.nodeId ? ` (node "${node.nodeId}")` : ''} threw or ` +
              `rejected: ${reason}. Rendering the node without resolved data instead of failing ` +
              `the whole experience.`;
            if (typeof console !== 'undefined') {
              console.warn(`[@contentful/experiences] ${message}`);
            }
            log.log(message);
            diagnostics.push(new Error(message, { cause: err instanceof Error ? err : undefined }));
          }
        )
    );
  }

  // Time the fan-out as a whole rather than per-resolver — one aggregate line
  // keeps the timing signal without a line per node (which gets noisy fast).
  if (tasks.length > 0) {
    await log.time(`${tasks.length} resolveData hook(s)`, () => Promise.all(tasks));
  }

  for (const node of nodes) {
    preResolveNodeTree(node, config.resolveToken, log, diagnostics);
  }
  log.log('resolved design properties');

  // Reuse `experience.metadata` rather than re-merging, so resolvers and the
  // renderer read the same object.
  const plan: PortableRenderPlan = {
    nodes,
    diagnostics,
    metadata: experience.metadata,
    debug: experience.debug,
  };
  const experienceId = isPlainPayload ? payload.sys?.id : undefined;
  if (typeof experienceId === 'string' && experienceId.trim().length > 0) {
    plan.experienceId = experienceId;
  }
  const deliveryDiagnostics = normalizeDeliveryDiagnostics(
    isPlainPayload ? payload.errors : undefined
  );
  if (deliveryDiagnostics) plan.deliveryDiagnostics = deliveryDiagnostics;
  const sourceMap =
    options.sourceMap ?? (isPlainPayload ? payload.extensions?.sourceMap : undefined);
  if (sourceMap) {
    plan.sourceMap = sourceMap;
    const attribution = resolveAttribution(sourceMap, nodes, log, plan.experienceId);
    if (attribution) plan.attribution = attribution;
  }
  const personalization = isPlainPayload ? payload.extensions?.personalization : undefined;
  const profile = personalization?.profile;
  const changes = personalization?.changes;
  if (profile?.id) {
    plan.personalization = {
      profile,
      ...(Array.isArray(changes) ? { changes } : {}),
    };
  }
  return plan;
}
