import type { DebugLogger } from './debug-logger.js';
import type {
  ExperienceReference,
  ExperienceSourceMap,
  NodeAttribution,
  NodeReference,
  PlanAttribution,
  PortableRenderNode,
  ReferenceAttribution,
  ReferenceKind,
} from './types.js';

const SUPPORTED_VERSION = 1;

type EntityKind = ExperienceReference['kind'];
type EntryReference = ExperienceReference | NodeReference;
type VariantFields = Pick<ExperienceReference, 'optimizationId' | 'variantId' | 'variantIndex'>;
type Rec = Record<string, unknown>;
type PathSegment = string | number;

const REFERENCE_KINDS: ReadonlySet<string> = new Set<ReferenceKind>([
  'Experience',
  'ExperienceFragment',
  'InlineExperienceFragment',
  'ExperienceTemplate',
  'Component',
  'Slot',
]);

const DEFINING_LAYER_KIND: Record<EntityKind, ReferenceKind> = {
  Experience: 'ExperienceTemplate',
  ExperienceFragment: 'Component',
};

function asRecord(value: unknown): Rec | undefined {
  return typeof value === 'object' && value !== null ? (value as Rec) : undefined;
}

function asIndex(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function rowAt(rows: unknown[], ref: unknown): Rec | undefined {
  const index = asIndex(ref);
  return index === undefined ? undefined : asRecord(rows[index]);
}

function isPath(value: unknown): value is PathSegment[] {
  return Array.isArray(value) && value.every((s) => typeof s === 'string' || Number.isInteger(s));
}

function isEntityKind(kind: ReferenceKind): kind is EntityKind {
  return kind === 'Experience' || kind === 'ExperienceFragment';
}

function isNodeKind(kind: ReferenceKind | undefined): boolean {
  return kind === 'Component' || kind === 'ExperienceTemplate';
}

/** A source-map layer row that can be referenced: a known kind with an id. */
interface Layer {
  record: Rec;
  kind: ReferenceKind;
  id: string;
}

function parseLayer(value: unknown): Layer | undefined {
  const record = asRecord(value);
  const kind = asString(record?.kind);
  const id = asString(record?.id);
  if (record === undefined || kind === undefined || id === undefined) return undefined;
  return REFERENCE_KINDS.has(kind) ? { record, kind: kind as ReferenceKind, id } : undefined;
}

interface Context {
  nodes: Rec;
  layers: (Layer | undefined)[];
  variants: unknown[];
  entries: unknown[];
  dataAssemblies: unknown[];
  log: DebugLogger;
  references: Record<string, ReferenceAttribution>;
  referenceEntries: Map<string, Set<string>>;
  variantFields: Map<number, VariantFields>;
  bindingEntries: Map<string, readonly string[]>;
  experience: string | undefined;
}

function createContext(sourceMap: ExperienceSourceMap, log: DebugLogger): Context | undefined {
  const map = asRecord(sourceMap);
  if (map?.version !== SUPPORTED_VERSION) {
    log.log(`ignoring source map: unsupported version ${String(map?.version)}`);
    return undefined;
  }
  const nodes = asRecord(map.nodes);
  if (!Array.isArray(map.layers) || !Array.isArray(map.variants) || nodes === undefined) {
    log.log('ignoring source map: missing layers, variants or nodes');
    return undefined;
  }
  return {
    nodes,
    layers: map.layers.map(parseLayer),
    variants: map.variants,
    entries: Array.isArray(map.entries) ? map.entries : [],
    dataAssemblies: Array.isArray(map.dataAssemblies) ? map.dataAssemblies : [],
    log,
    references: {},
    referenceEntries: new Map(),
    variantFields: new Map(),
    bindingEntries: new Map(),
    experience: undefined,
  };
}

function readVariant(ctx: Context, row: number, layer: Layer): VariantFields {
  const cached = ctx.variantFields.get(row);
  if (cached !== undefined) return cached;

  const fields: VariantFields = { variantId: 'default' };
  ctx.variantFields.set(row, fields);
  const refs = layer.record.variants;
  if (!Array.isArray(refs) || refs.length === 0) return fields;
  if (refs.length > 1) {
    ctx.log.log(`layer "${layer.id}" lists ${refs.length} variants; using the first`);
  }

  const variant = rowAt(ctx.variants, refs[0]);
  const optimizationId = asString(variant?.optimizationId);
  const variantIndex = variant?.variantIndex;
  fields.variantId = asString(variant?.variantId) ?? 'default';
  if (optimizationId !== undefined) fields.optimizationId = optimizationId;
  if (typeof variantIndex === 'number') fields.variantIndex = variantIndex;
  return fields;
}

function entriesBoundAt(ctx: Context, assemblyRow: number, path: PathSegment[]): readonly string[] {
  const cacheKey = `${assemblyRow}|${JSON.stringify(path)}`;
  const cached = ctx.bindingEntries.get(cacheKey);
  if (cached !== undefined) return cached;

  const found = new Set<string>();
  // Assembly rows currently being followed. A path can grow on every step of a cycle, so
  // the row alone is the cycle guard.
  const active = new Set<number>();

  const followAssembly = (row: number, path: PathSegment[]): void => {
    const assembly = asRecord(ctx.dataAssemblies[row]);
    if (assembly === undefined || active.has(row)) return;
    active.add(row);
    walk(assembly.return, path);
    active.delete(row);
  };

  const walkLeaf = (leaf: Rec, path: PathSegment[]): void => {
    if (leaf.type === 'entry') {
      const entryId = asString(rowAt(ctx.entries, leaf.entry)?.id);
      if (entryId !== undefined) found.add(entryId);
    } else if (leaf.type === 'dataAssembly') {
      const row = asIndex(leaf.dataAssembly);
      const leafPath = isPath(leaf.path) ? leaf.path : [];
      if (row !== undefined) followAssembly(row, [...leafPath, ...path]);
    }
  };

  const walk = (value: unknown, path: PathSegment[]): void => {
    const [head, ...rest] = path;

    if (Array.isArray(value)) {
      if (head === undefined) value.forEach((child) => walk(child, []));
      else if (typeof head === 'number') walk(value[head], rest);
      return;
    }

    const record = asRecord(value);
    if (record === undefined) return;
    if (typeof record.type === 'string') walkLeaf(record, path);
    else if (head === undefined) Object.values(record).forEach((child) => walk(child, []));
    else walk(record[String(head)], rest);
  };

  followAssembly(assemblyRow, path);
  const ids = [...found];
  ctx.bindingEntries.set(cacheKey, ids);
  return ids;
}

function readNodeEntries(ctx: Context, entry: Rec): string[] {
  const properties: unknown[] = Array.isArray(entry.contentProperties)
    ? entry.contentProperties
    : [];
  const ids = new Set<string>();

  for (const property of properties) {
    const item = asRecord(property);
    const assemblyRow = asIndex(item?.dataAssembly);
    const bindings = asRecord(item?.bindings);
    if (item?.type !== 'dataAssembly' || assemblyRow === undefined || bindings === undefined) {
      continue;
    }
    for (const path of Object.values(bindings).filter(isPath)) {
      for (const id of entriesBoundAt(ctx, assemblyRow, path)) ids.add(id);
    }
  }
  return [...ids];
}

function addEntries(ctx: Context, key: string, entryIds: string[]): void {
  const owned = ctx.referenceEntries.get(key) ?? new Set<string>();
  for (const id of entryIds) owned.add(id);
  ctx.referenceEntries.set(key, owned);
}

/** The node's layer rows, outermost first. Delivery lists them innermost first. */
function readChain(entry: Rec): number[] {
  const { layers } = entry;
  if (!Array.isArray(layers) || !layers.every(Number.isInteger)) return [];
  return [...new Set([...(layers as number[])].reverse())];
}

// Keys are opaque DOM tokens. Escape separators and control characters in slot
// names so whitespace splitting and HTML round trips preserve the same key.
function slotListPath(listPath: string, index: number, slotName: string): string {
  const slotPath = slotName.replace(/[%/\s\p{Cc}]/gu, (part) => encodeURIComponent(part));
  return `${listPath}/${index}.${slotPath}`;
}

/** Where a node sits in the plan, and the attributed node around it. */
interface Placement {
  parent: AttributedNode | undefined;
  /** The parent's slot this node is in. Unset when `parent` is not the direct owner. */
  slotName: string | undefined;
  previous: AttributedNode | undefined;
  listPath: string;
  index: number;
}

/** One attributed node's chain: per position, its layer row, key and whether that key is a run. */
interface AttributedNode {
  rows: number[];
  keys: (string | undefined)[];
  runs: boolean[];
  attribution: NodeAttribution;
}

function chainKey(
  ctx: Context,
  rows: number[],
  position: number,
  ownAt: number,
  inherited: number,
  at: Placement,
  samePrefix: boolean
): { key: string | undefined; run: boolean } {
  const row = rows[position]!;
  const layer = ctx.layers[row];
  const { parent, previous } = at;
  if (layer === undefined) return { key: undefined, run: true };
  if (parent !== undefined && position < inherited) {
    return { key: parent.keys[position], run: parent.runs[position]! };
  }
  if (position === 0 && layer.kind === 'Experience') return { key: `e${row}`, run: true };
  if (
    parent !== undefined &&
    at.slotName !== undefined &&
    position === parent.rows.length &&
    inherited === parent.rows.length &&
    layer.kind === 'Slot' &&
    layer.id === at.slotName
  ) {
    return { key: parent.attribution.slots[at.slotName], run: true };
  }
  if (position === ownAt) return { key: `n${row}@${at.listPath}#${at.index}`, run: false };
  const reused =
    samePrefix && previous?.rows[position] === row && previous.runs[position] === true
      ? previous.keys[position]
      : undefined;
  return { key: reused ?? `r${row}@${at.listPath}#${at.index}`, run: true };
}

/**
 * The id of the layer that defines `kind`, looking inward from `position`. The
 * defining layer need not be adjacent (inline fragment layers can sit between),
 * but another Experience or ExperienceFragment ends the search: it belongs to
 * that inner reference.
 */
function findDefiningLayerId(
  ctx: Context,
  rows: number[],
  position: number,
  kind: EntityKind
): string | undefined {
  const definingKind = DEFINING_LAYER_KIND[kind];
  for (const row of rows.slice(position + 1)) {
    const layer = ctx.layers[row];
    if (layer === undefined) continue;
    if (isEntityKind(layer.kind)) return undefined;
    if (layer.kind === definingKind) return layer.id;
  }
  return undefined;
}

function buildReference(
  ctx: Context,
  key: string,
  rows: number[],
  position: number,
  layer: Layer,
  nodeId: string | undefined,
  rootExperience: ExperienceReference | undefined
): ReferenceAttribution {
  const { kind, id } = layer;
  if (isEntityKind(kind)) {
    const reference: ExperienceReference = {
      key,
      kind,
      id,
      entityId: id,
      ...readVariant(ctx, rows[position]!, layer),
    };
    const definingId = findDefiningLayerId(ctx, rows, position, kind);
    if (definingId !== undefined) reference.entityKindId = definingId;
    if (kind === 'ExperienceFragment' && rootExperience !== undefined) {
      reference.parentExperienceId = rootExperience.entityId;
      reference.parentVariantId = rootExperience.variantId;
    }
    return reference;
  }
  if (kind === 'Component' || kind === 'ExperienceTemplate') {
    return nodeId === undefined ? { key, kind, id } : { key, kind, id, nodeId };
  }
  return { key, kind, id };
}

function attributeNode(
  ctx: Context,
  node: PortableRenderNode,
  at: Placement
): AttributedNode | undefined {
  const entry =
    node.nodeId === undefined
      ? undefined
      : Object.hasOwn(ctx.nodes, node.nodeId)
        ? asRecord(ctx.nodes[node.nodeId])
        : undefined;
  if (entry === undefined) return undefined;
  const rows = readChain(entry);
  const { parent, previous } = at;

  let inherited = 0;
  while (parent !== undefined && inherited < parent.rows.length) {
    if (rows[inherited] !== parent.rows[inherited]) break;
    inherited += 1;
  }

  // The node's own reference is the innermost layer of its chain, when that layer is a
  // Component or Template the node does not inherit from its parent. A chain that ends in any
  // other layer has no own reference: every layer in it is an ordinary, hierarchically nested run.
  const last = rows.length - 1;
  const ownAt = last >= inherited && isNodeKind(ctx.layers[rows[last]!]?.kind) ? last : -1;

  const keys: (string | undefined)[] = [];
  const runs: boolean[] = [];
  // A sibling's run key is only reusable while every enclosing layer matches as well.
  let samePrefix = previous !== undefined;
  let rootExperience: ExperienceReference | undefined;
  let planKey: string | undefined;

  for (const [position, row] of rows.entries()) {
    const { key, run } = chainKey(ctx, rows, position, ownAt, inherited, at, samePrefix);
    samePrefix &&=
      previous?.rows[position] === row && previous.keys[position] === key && position !== ownAt;
    keys.push(key);
    runs.push(run);

    const layer = ctx.layers[row];
    if (key === undefined || layer === undefined) continue;
    const nodeId = position === ownAt ? node.nodeId : undefined;
    const reference = (ctx.references[key] ??= buildReference(
      ctx,
      key,
      rows,
      position,
      layer,
      nodeId,
      rootExperience
    ));
    if (reference.kind === 'Experience' && rootExperience === undefined) {
      rootExperience = reference as ExperienceReference;
    }
    if (position === 0 && layer.kind === 'Experience') {
      planKey = key;
      ctx.experience ??= key;
    }
  }

  const nodeKeys = [...new Set(keys.filter((key) => key !== undefined))];
  if (nodeKeys.length === 0) return undefined;

  const parentKeys = new Set(parent?.attribution.keys);
  const slots: Record<string, string> = {};
  for (const slotName of Object.keys(node.slots).sort()) {
    const key = `s@${slotListPath(at.listPath, at.index, slotName)}`;
    ctx.references[key] ??= { key, kind: 'Slot', id: slotName };
    slots[slotName] = key;
  }
  const attribution: NodeAttribution = {
    keys: nodeKeys,
    roots: nodeKeys.filter((key) => !parentKeys.has(key) && key !== planKey),
    slots,
  };

  const entryIds = readNodeEntries(ctx, entry);
  if (entryIds.length > 0) {
    const nearestEntity = nodeKeys.findLast((key) => isEntityKind(ctx.references[key]!.kind));
    if (nearestEntity !== undefined) addEntries(ctx, nearestEntity, entryIds);
    // Entries belong to the nearest enclosing entity (Experience or Fragment). A Component or
    // Template reference, own or run, takes them only while it sits inside that same entity.
    let enclosing: string | undefined;
    for (const [position, key] of keys.entries()) {
      if (key === undefined) continue;
      const kind = ctx.references[key]!.kind;
      if (isEntityKind(kind)) enclosing = key;
      else if (
        isNodeKind(kind) &&
        enclosing === nearestEntity &&
        (position === ownAt || runs[position])
      ) {
        addEntries(ctx, key, entryIds);
      }
    }
  }

  node.attribution = attribution;
  return { rows, keys, runs, attribution };
}

function assignSiblings(
  ctx: Context,
  siblings: PortableRenderNode[],
  parent: AttributedNode | undefined,
  slotName: string | undefined,
  listPath: string
): void {
  let previous: AttributedNode | undefined;
  for (const [index, node] of siblings.entries()) {
    const own = attributeNode(ctx, node, { parent, slotName, previous, listPath, index });
    previous = own;

    // Sorted, so key and record order never depend on the payload's property order.
    for (const name of Object.keys(node.slots).sort()) {
      const children = node.slots[name]!;
      const childPath = slotListPath(listPath, index, name);
      assignSiblings(ctx, children, own ?? parent, own ? name : undefined, childPath);
    }
  }
}

function readIdentity(ctx: Context, experienceId: string): string {
  const selections: [string, string][] = [];
  for (const [row, layer] of ctx.layers.entries()) {
    const refs = layer?.record.variants;
    if (layer === undefined || !Array.isArray(refs) || refs.length === 0) continue;
    selections.push([layer.id, readVariant(ctx, row, layer).variantId]);
  }
  return JSON.stringify([experienceId, ...selections]);
}

/**
 * Resolve every reference in a plan from its source map, and write each
 * attributed node's `attribution`. Keys derive from plan structure only (list
 * path, slot name, sibling index and layer row), so the same payload always
 * gives the same keys and records in the same order.
 */
export function resolveAttribution(
  sourceMap: ExperienceSourceMap | undefined,
  nodes: PortableRenderNode[],
  log: DebugLogger,
  experienceId?: string
): PlanAttribution | undefined {
  if (sourceMap === undefined) return undefined;
  const ctx = createContext(sourceMap, log);
  if (ctx === undefined) return undefined;

  assignSiblings(ctx, nodes, undefined, undefined, '');

  const references = Object.values(ctx.references);
  if (references.length === 0) return undefined;
  for (const reference of references) {
    const ids = ctx.referenceEntries.get(reference.key);
    // Only Experience, Fragment, Component and Template keys ever collect entries.
    if (ids !== undefined) (reference as EntryReference).entryIds = [...ids].sort();
    Object.freeze(reference);
  }

  const attribution: PlanAttribution = { references: ctx.references };
  if (ctx.experience !== undefined) attribution.experience = ctx.experience;
  if (experienceId !== undefined) attribution.identity = readIdentity(ctx, experienceId);
  return attribution;
}
