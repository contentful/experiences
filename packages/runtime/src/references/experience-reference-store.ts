import type { ReferenceAttribution } from '@contentful/experiences-sdk-core';
import { createScopedLogger } from '@contentful/optimization-api-client/logger';
import type {
  DOMReferenceInput,
  ExperienceReferences,
  PlanOccurrence,
  ReferenceScope,
  ResolvedReference,
} from './types.js';
import { parseReferenceAttribution, parseReferenceRecords } from './validate.js';

const log = createScopedLogger('Experiences:References');

const noop = (): void => undefined;

const isObjectLike = (value: unknown): value is object =>
  (typeof value === 'object' && value !== null) || typeof value === 'function';

const sameHeld = (a: Held, b: Held): boolean =>
  a.identity === b.identity &&
  a.records.size === b.records.size &&
  everyRecord(b, (key, record) => sameRecord(a.records.get(key), record));

const everyRecord = (
  held: Held,
  test: (key: string, record: ReferenceAttribution) => boolean
): boolean => {
  for (const [key, record] of held.records) if (!test(key, record)) return false;
  return true;
};

/** Records are small and JSON-shaped, so a serialized comparison is exact and cheap. */
const sameRecord = (a: ReferenceAttribution | undefined, b: ReferenceAttribution): boolean =>
  a !== undefined && JSON.stringify(a) === JSON.stringify(b);

/** What one occurrence holds: its plan identity (shared records) or its own records. */
interface Held {
  identity?: string;
  records: Map<string, ReferenceAttribution>;
  /** The attribution object a `setPlan` write came from, to skip rewriting an unchanged plan. */
  source?: object;
}

interface Registration {
  readonly occurrence: PlanOccurrence;
  readonly key: string;
  /** The latest record a `register` call supplied. Used when the store holds no record. */
  fallback?: ReferenceAttribution;
  /** Live owners of this link. The link goes away when the last owner releases. */
  count: number;
}

type LinkCandidate = Pick<Registration, 'occurrence' | 'key' | 'fallback'>;

interface ParsedBlob {
  readonly raw: string;
  readonly identity?: string;
  readonly records: Map<string, ReferenceAttribution>;
}

interface ContainerEntry {
  raw: string | undefined;
  uses: number;
  /** True when the container's holder came from its blob, not from `setPlan`. */
  owned: boolean;
}

/**
 * Non-reactive, DOM-free store of references. Records are keyed by (plan identity, key) when the
 * plan has an identity, so occurrences of one plan share them. Otherwise they stay on the occurrence.
 * Elements link to (occurrence, key), resolved at lookup, so write order does not matter.
 */
export class ExperienceReferenceStore<
  TElement extends object = object,
> implements ExperienceReferences<TElement> {
  private readonly disabled: boolean;
  private held = new Map<PlanOccurrence, Held>();
  /** Occurrences contributing records to each identity. */
  private identities = new Map<string, Set<Held>>();
  private readonly elements = new WeakMap<object, Registration[]>();
  private containers = new Map<object, ContainerEntry>();
  private readonly blobs = new WeakMap<object, ParsedBlob>();
  private listeners = new Set<() => void>();
  private disposed = false;
  private batchDepth = 0;
  private dirty = false;

  constructor(options: { disabled?: boolean } = {}) {
    this.disabled = options.disabled === true;
  }

  setPlan(plan: Parameters<ExperienceReferences<TElement>['setPlan']>[0]): () => void {
    return this.writePlan(plan, plan?.attribution);
  }

  forOccurrence(occurrence: PlanOccurrence): ReferenceScope<TElement> {
    return {
      setPlan: (plan) => this.writePlan(plan, occurrence),
      register: (element, reference) => this.writeReference(element, reference, occurrence),
    };
  }

  batch(fn: () => void): void {
    this.batchDepth += 1;
    try {
      fn();
    } finally {
      this.batchDepth -= 1;
      if (this.batchDepth === 0 && this.dirty) {
        this.dirty = false;
        this.flush();
      }
    }
  }

  private writePlan(
    plan: Parameters<ExperienceReferences<TElement>['setPlan']>[0],
    occurrence: PlanOccurrence | undefined
  ): () => void {
    if (this.inert()) return noop;
    const attribution = plan?.attribution;
    if (!occurrence) return noop;
    // A plan without attribution clears what the occurrence held, so a live update cannot leave stale records.
    if (!attribution) {
      if (plan !== undefined && this.drop(occurrence)) this.notify();
      return noop;
    }
    const container = this.containers.get(occurrence);
    if (container) container.owned = false;

    const current = this.held.get(occurrence);
    // The same attribution written again changes nothing, so it is not parsed or notified.
    if (current?.source === attribution) return this.releaseOnce(occurrence, current);

    const next: Held = { ...parseReferenceRecords(attribution, log), source: attribution };
    if (current && sameHeld(current, next)) return this.releaseOnce(occurrence, current);
    return this.releaseOnce(occurrence, this.hold(occurrence, next));
  }

  private writeReference(
    element: TElement,
    reference: ReferenceAttribution,
    occurrence: PlanOccurrence
  ): () => void {
    if (this.inert() || !isObjectLike(element)) return noop;
    const record = parseReferenceAttribution(reference);
    if (!record) {
      log.debug('Ignoring an invalid reference record');
      return noop;
    }
    const { registration, changed } = this.link(element, {
      occurrence,
      key: record.key,
      fallback: record,
    });
    if (changed) this.notify();
    return this.unlinkOnce(element, [registration]);
  }

  writeDOMReferences(element: TElement, input: DOMReferenceInput): () => void {
    const { container } = input;
    if (this.inert() || !isObjectLike(element) || !isObjectLike(container)) return noop;
    const entry = this.containers.get(container) ?? { raw: undefined, uses: 0, owned: false };
    let changed = false;

    const blob = this.parseBlob(container, input.attribution);
    // A holder written by `setPlan` on the same container is never overwritten by its blob.
    if (blob && entry.raw !== blob.raw && (entry.owned || !this.held.has(container))) {
      entry.owned = true;
      this.hold(container, { identity: blob.identity, records: blob.records }, false);
      entry.raw = blob.raw;
      changed = true;
    }
    entry.uses += 1;
    this.containers.set(container, entry);

    const registrations: Registration[] = [];
    for (const key of input.refs?.split(/\s+/).filter(Boolean) ?? []) {
      // Always link: `lookup` resolves at read time, so a plan written later still binds.
      const link = this.link(element, { occurrence: container, key });
      registrations.push(link.registration);
      changed ||= link.changed;
    }
    if (changed) this.notify();

    let released = false;
    const unlink = this.unlinkOnce(element, registrations, false);
    return () => {
      if (released) return;
      released = true;
      const removed = unlink();
      const current = this.containers.get(container);
      if (current && --current.uses <= 0) {
        this.containers.delete(container);
        const dropped = current.owned && this.drop(container);
        if (dropped || removed) this.notify();
      } else if (removed) this.notify();
    };
  }

  lookup(element: TElement): readonly ResolvedReference[] {
    if (this.inert()) return [];
    const resolved: ResolvedReference[] = [];
    for (const registration of this.elements.get(element) ?? []) {
      const reference = this.resolve(registration);
      if (reference) {
        resolved.push({ key: registration.key, reference, occurrence: registration.occurrence });
      }
    }
    return resolved;
  }

  subscribe(listener: () => void): () => void {
    if (this.disposed) return noop;
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.disposed = true;
    this.held.clear();
    this.identities.clear();
    this.containers.clear();
    this.listeners.clear();
  }

  private inert(): boolean {
    return this.disabled || this.disposed;
  }

  /** Replace what the occurrence holds. */
  private hold(occurrence: PlanOccurrence, next: Held, notify = true): Held {
    this.drop(occurrence);
    this.held.set(occurrence, next);
    if (next.identity !== undefined) {
      const holders = this.identities.get(next.identity) ?? new Set<Held>();
      holders.add(next);
      this.identities.set(next.identity, holders);
    }
    if (notify) this.notify();
    return next;
  }

  /** Forget what the occurrence holds. Returns whether it held anything. */
  private drop(occurrence: PlanOccurrence): boolean {
    const current = this.held.get(occurrence);
    if (!current) return false;
    this.held.delete(occurrence);
    if (current.identity !== undefined) {
      const holders = this.identities.get(current.identity);
      holders?.delete(current);
      if (holders?.size === 0) this.identities.delete(current.identity);
    }
    return true;
  }

  private releaseOnce(occurrence: PlanOccurrence, held: Held): () => void {
    return () => {
      if (this.held.get(occurrence) !== held) return;
      this.drop(occurrence);
      // A container's blob may be held again by the next scan.
      const container = this.containers.get(occurrence);
      if (container) {
        container.raw = undefined;
        container.owned = false;
      }
      this.notify();
    };
  }

  /** The occurrence's own record first, then any occurrence sharing its identity. */
  private resolve({ occurrence, key, fallback }: LinkCandidate): ReferenceAttribution | undefined {
    const own = this.held.get(occurrence);
    const found = own?.records.get(key);
    if (found) return found;
    if (own?.identity !== undefined) {
      for (const holder of this.identities.get(own.identity) ?? []) {
        const shared = holder.records.get(key);
        if (shared) return shared;
      }
    }
    return fallback;
  }

  /** Add one owner to the (element, occurrence, key) link, creating it on first use. */
  private link(
    element: TElement,
    candidate: LinkCandidate
  ): { registration: Registration; changed: boolean } {
    const list = this.elements.get(element) ?? [];
    const existing = list.find(
      (r) => r.occurrence === candidate.occurrence && r.key === candidate.key
    );
    if (existing) {
      existing.count += 1;
      const refreshed =
        candidate.fallback !== undefined && !sameRecord(existing.fallback, candidate.fallback);
      if (refreshed) existing.fallback = candidate.fallback;
      return { registration: existing, changed: refreshed };
    }
    const registration: Registration = { ...candidate, count: 1 };
    list.push(registration);
    this.elements.set(element, list);
    return { registration, changed: true };
  }

  /** Release one owner of each link. A link is removed when its last owner releases. */
  private unlinkOnce(
    element: TElement,
    registrations: readonly Registration[],
    notify = true
  ): () => boolean {
    let done = false;
    return () => {
      if (done || this.disposed) return false;
      done = true;
      const gone = registrations.filter((r) => --r.count <= 0);
      const list = this.elements.get(element);
      if (gone.length === 0 || !list) return false;
      this.elements.set(
        element,
        list.filter((r) => !gone.includes(r))
      );
      if (notify) this.notify();
      return true;
    };
  }

  /** Parse the container's blob once per raw string. Malformed JSON warns and yields nothing. */
  private parseBlob(container: object, raw: string | null | undefined): ParsedBlob | undefined {
    if (!raw) return undefined;
    const cached = this.blobs.get(container);
    if (cached?.raw === raw) return cached;
    try {
      const parsed: ParsedBlob = { raw, ...parseReferenceRecords(JSON.parse(raw), log) };
      this.blobs.set(container, parsed);
      return parsed;
    } catch {
      log.warn('Ignoring a malformed data-ctfl-attribution value');
      return undefined;
    }
  }

  private notify(): void {
    if (this.batchDepth > 0) this.dirty = true;
    else this.flush();
  }

  private flush(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        log.warn('A reference listener threw', error);
      }
    }
  }
}
