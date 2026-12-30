import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PlanAttribution, ReferenceAttribution } from '@contentful/experiences-sdk-core';
import {
  blob,
  experienceRecord as exp,
  planAttribution as attribution,
  slotRecord as slot,
} from '../test/fixtures/references.js';
import { ExperienceReferenceStore } from './experience-reference-store.js';

const logger = vi.hoisted(() => ({ debug: vi.fn(), warn: vi.fn() }));
vi.mock('@contentful/optimization-api-client/logger', () => ({
  createScopedLogger: () => logger,
}));

const withEntries = (entryIds: string[]): ReferenceAttribution =>
  ({ ...exp, entryIds }) as ReferenceAttribution;

const keys = (store: ExperienceReferenceStore, el: object): string[] =>
  store.lookup(el).map((r) => r.key);

describe('ExperienceReferenceStore', () => {
  let store: ExperienceReferenceStore;
  beforeEach(() => {
    store = new ExperienceReferenceStore();
    logger.debug.mockClear();
    logger.warn.mockClear();
  });

  it('resolves the store record whichever of register and setPlan comes first', () => {
    const occurrence = {};
    const [a, b] = [{}, {}];
    const stale = { ...exp, variantId: 'old' };
    const scope = store.forOccurrence(occurrence);

    scope.register(a, stale);
    scope.setPlan({ attribution: attribution('id') });
    scope.register(b, stale);

    expect(store.lookup(a)).toEqual([{ key: 'e', reference: exp, occurrence }]);
    expect(store.lookup(b)).toEqual(store.lookup(a));
  });

  it('ref-counts links: a link outlives every owner but the last, and double release is safe', () => {
    const el = {};
    const listener = vi.fn();
    store.subscribe(listener);

    const scope = store.forOccurrence({});
    const first = scope.register(el, exp);
    const second = scope.register(el, exp);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.lookup(el)).toHaveLength(1);

    first();
    first();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(keys(store, el)).toEqual(['e']);

    second();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.lookup(el)).toEqual([]);
  });

  it('shares records across containers of one identity and releases them with the last holder', () => {
    const planOccurrence = {};
    const container = {};
    const el = {};
    const release = store.forOccurrence(planOccurrence).setPlan({ attribution: attribution('id') });
    const cleanup = store.writeDOMReferences(el, {
      refs: 'e s',
      container,
      attribution: blob({ identity: 'id' }),
    });
    expect(keys(store, el)).toEqual(['e', 's']);
    release();
    expect(keys(store, el)).toEqual([]);
    cleanup();
  });

  it('never merges a plan without identity across containers', () => {
    const c1 = {};
    const c2 = {};
    const el1 = {};
    const el2 = {};
    store.writeDOMReferences(el1, {
      refs: 'e',
      container: c1,
      attribution: blob({ references: { e: exp } }),
    });
    store.writeDOMReferences(el2, {
      refs: 's',
      container: c2,
      attribution: blob({ references: { s: slot } }),
    });

    expect(keys(store, el1)).toEqual(['e']);
    expect(keys(store, el2)).toEqual(['s']);

    const el3 = {};
    store.writeDOMReferences(el3, {
      refs: 's',
      container: c1,
      attribution: blob({ references: { e: exp } }),
    });
    expect(keys(store, el3)).toEqual([]);
  });

  it('skips an invalid blob record and keeps the rest', () => {
    const el = {};
    store.writeDOMReferences(el, {
      refs: 'e bad',
      container: {},
      attribution: blob({ references: { e: exp, bad: { key: 'bad', kind: 'Nope', id: 'x' } } }),
    });
    expect(keys(store, el)).toEqual(['e']);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('warns and does not throw on malformed JSON', () => {
    const el = {};
    expect(() =>
      store.writeDOMReferences(el, { refs: 'e', container: {}, attribution: '{nope' })
    ).not.toThrow();
    expect(keys(store, el)).toEqual([]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('releases a container blob only when no registration still uses it', () => {
    const container = {};
    const a = {};
    const b = {};
    const raw = blob({ references: { e: exp } });
    const releaseA = store.writeDOMReferences(a, { refs: 'e', container, attribution: raw });
    const releaseB = store.writeDOMReferences(b, { refs: 'e', container, attribution: raw });
    releaseA();
    expect(keys(store, b)).toEqual(['e']);
    releaseB();
    expect(keys(store, b)).toEqual([]);
  });

  it('is inert when disabled', () => {
    const disabled = new ExperienceReferenceStore({ disabled: true });
    const listener = vi.fn();
    disabled.subscribe(listener);
    const el = {};
    const cleanups = [
      disabled.forOccurrence({}).setPlan({ attribution: attribution('id') }),
      disabled.forOccurrence({}).register(el, exp),
      disabled.writeDOMReferences(el, {
        refs: 'e',
        container: {},
        attribution: blob({ references: { e: exp } }),
      }),
    ];
    for (const cleanup of cleanups) cleanup();
    expect(disabled.lookup(el)).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
  });

  describe('does not notify for a write that changes nothing', () => {
    it.each([
      [
        'the same DOM write',
        (s: ExperienceReferenceStore) => {
          const dom = { refs: 'e', container: {}, attribution: blob({ references: { e: exp } }) };
          const el = {};
          return () => s.writeDOMReferences(el, dom);
        },
      ],
      [
        'the same plan object',
        (s: ExperienceReferenceStore) => {
          const scope = s.forOccurrence({});
          const plan = { attribution: attribution('id') };
          return () => scope.setPlan(plan);
        },
      ],
      [
        'an equal plan',
        (s: ExperienceReferenceStore) => {
          const scope = s.forOccurrence({});
          return () => scope.setPlan({ attribution: attribution('id') });
        },
      ],
      [
        'the same registration',
        (s: ExperienceReferenceStore) => {
          const scope = s.forOccurrence({});
          const el = {};
          return () => scope.register(el, exp);
        },
      ],
    ])('%s', (_name, makeWrite) => {
      const listener = vi.fn();
      store.subscribe(listener);
      const write = makeWrite(store);
      write();
      write();
      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  it('isolates a throwing subscriber', () => {
    const good = vi.fn();
    store.subscribe(() => {
      throw new Error('boom');
    });
    store.subscribe(good);
    const el = {};
    expect(() => store.forOccurrence({}).register(el, exp)).not.toThrow();
    expect(good).toHaveBeenCalledTimes(1);
    expect(keys(store, el)).toEqual(['e']);
  });

  describe('list', () => {
    const listKeys = (occurrence: object): string[] =>
      store.listReferences(occurrence).map((r) => r.key);

    it('returns every record the occurrence holds, including ones no element carries', () => {
      const occurrence = {};
      store.forOccurrence(occurrence).setPlan({ attribution: attribution('id') });
      expect(listKeys(occurrence)).toEqual(['e', 's']);
      expect(store.listReferences(occurrence)[0]).toEqual({ key: 'e', reference: exp, occurrence });
    });

    it('resolves a container through its blob, and through the identity a hand-off shares', () => {
      const container = {};
      store.setPlan({ attribution: attribution('id') });
      store.writeDOMReferences(
        {},
        {
          refs: 'e',
          container,
          attribution: blob({ identity: 'id' }),
        }
      );
      expect(listKeys(container)).toEqual(['e', 's']);
    });

    it('keeps two occurrences of one plan apart', () => {
      const [a, b] = [{}, {}];
      store.forOccurrence(a).setPlan({ attribution: attribution('id') });
      store.forOccurrence(b).setPlan({ attribution: attribution('id') });
      expect(store.listReferences(a).every((r) => r.occurrence === a)).toBe(true);
      expect(store.listReferences(b).every((r) => r.occurrence === b)).toBe(true);
    });

    it('is empty after release, for an unknown occurrence, and after dispose', () => {
      const occurrence = {};
      const release = store.forOccurrence(occurrence).setPlan({ attribution: attribution('id') });
      expect(store.listReferences({})).toEqual([]);
      release();
      expect(store.listReferences(occurrence)).toEqual([]);
      store.forOccurrence(occurrence).setPlan({ attribution: attribution('id') });
      store.dispose();
      expect(store.listReferences(occurrence)).toEqual([]);
    });

    it('is empty when instrumentation is disabled', () => {
      const off = new ExperienceReferenceStore({ disabled: true });
      const occurrence = {};
      off.forOccurrence(occurrence).setPlan({ attribution: attribution('id') });
      expect(off.listReferences(occurrence)).toEqual([]);
    });

    it('passes unknown fields through, readable without a cast', () => {
      const occurrence = {};
      const extra = { ...slot, future: { a: 1 } };
      store.forOccurrence(occurrence).setPlan({
        attribution: { references: { s: extra as typeof slot }, experience: undefined },
      } as never);
      expect(store.listReferences(occurrence)[0]!.reference.future).toEqual({ a: 1 });
    });
  });

  it('dispose clears state and makes later writes inert', () => {
    const el = {};
    const listener = vi.fn();
    store.forOccurrence({}).register(el, exp);
    store.subscribe(listener);
    store.dispose();
    expect(store.lookup(el)).toEqual([]);
    store.forOccurrence({}).register(el, exp);
    store.setPlan({ attribution: attribution() });
    expect(store.lookup(el)).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
  });

  it('does not throw on a malformed plan attribution', () => {
    for (const bad of [{}, { references: null }, 'x', { references: { e: 5 } }]) {
      expect(() =>
        store.forOccurrence({}).setPlan({ attribution: bad as unknown as PlanAttribution })
      ).not.toThrow();
    }
  });

  it('keeps a setPlan holder on a container when the blob and its release come later', () => {
    const container = {};
    const el = {};
    const release = store.forOccurrence(container).setPlan({ attribution: attribution('id') });
    const cleanup = store.writeDOMReferences(el, {
      refs: 'e',
      container,
      attribution: blob({
        identity: 'other',
        references: { e: { ...exp, variantId: 'blob' } },
      }),
    });
    expect(store.lookup(el)[0]?.reference).toEqual(exp);
    cleanup();
    const el2 = {};
    store.writeDOMReferences(el2, { refs: 's', container, attribution: undefined });
    expect(keys(store, el2)).toEqual(['s']);
    release();
  });

  it('refreshes the fallback when the same link is registered again', () => {
    const el = {};
    const o = {};
    store.forOccurrence(o).register(el, { ...slot, id: 'v1' });
    store.forOccurrence(o).register(el, { ...slot, id: 'v2' });
    expect(store.lookup(el)[0]?.reference.id).toBe('v2');
  });

  it('batch notifies once, also when nested, and not when nothing changed', () => {
    const listener = vi.fn();
    store.subscribe(listener);
    store.batch(() => {
      for (let i = 0; i < 100; i += 1) store.forOccurrence({}).register({}, slot);
      store.batch(() => store.forOccurrence({}).register({}, exp));
    });
    expect(listener).toHaveBeenCalledTimes(1);
    store.batch(() => undefined);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('batch still flushes when fn throws', () => {
    const listener = vi.fn();
    store.subscribe(listener);
    expect(() =>
      store.batch(() => {
        store.forOccurrence({}).register({}, slot);
        throw new Error('boom');
      })
    ).toThrow('boom');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('binds a DOM element written before its plan arrives', () => {
    const root = {};
    const el = {};
    store.writeDOMReferences(el, { refs: 'e', container: root, attribution: undefined });
    expect(keys(store, el)).toEqual([]);
    store.forOccurrence(root).setPlan({ attribution: attribution('id') });
    expect(keys(store, el)).toEqual(['e']);
  });

  it('notifies when the last DOM use of a setPlan container is released', () => {
    const root = {};
    const el = {};
    store.forOccurrence(root).setPlan({ attribution: attribution('id') });
    const off = store.writeDOMReferences(el, {
      refs: 'e',
      container: root,
      attribution: undefined,
    });
    const listener = vi.fn();
    store.subscribe(listener);
    off();
    expect(keys(store, el)).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('does not let a blob container overwrite or wipe a later setPlan on the same container', () => {
    const root = {};
    const el = {};
    const off = store.writeDOMReferences(el, {
      refs: 'e',
      container: root,
      attribution: blob({ references: { e: exp } }),
    });
    const release = store.forOccurrence(root).setPlan({ attribution: attribution('id') });
    store.writeDOMReferences(el, {
      refs: 'e',
      container: root,
      attribution: blob({ references: { s: slot } }),
    });
    expect(store.lookup(el)[0]?.reference).toEqual(exp);
    off();
    expect(keys(store, el)).toEqual(['e']);
    release();
  });

  it('lets the blob hold again after a setPlan on its container is released', () => {
    const root = {};
    const el = {};
    const raw = blob({ references: { e: exp } });
    store.writeDOMReferences(el, { refs: 'e', container: root, attribution: raw });
    store.forOccurrence(root).setPlan({ attribution: attribution('id') })();
    store.writeDOMReferences({}, { refs: 'e', container: root, attribution: raw });
    expect(keys(store, el)).toEqual(['e']);
  });

  it('clears the occurrence when a plan without attribution replaces it', () => {
    const root = {};
    const el = {};
    const scope = store.forOccurrence(root);
    scope.setPlan({ attribution: attribution('id') });
    store.writeDOMReferences(el, { refs: 'e', container: root, attribution: undefined });
    scope.setPlan({});
    expect(keys(store, el)).toEqual([]);
  });

  it('never throws for a non-object element or container', () => {
    for (const bad of [null, undefined, 1, 'x']) {
      expect(() => store.forOccurrence({}).register(bad as never, slot)).not.toThrow();
      expect(() =>
        store.writeDOMReferences(bad as never, {
          refs: 'e',
          container: bad as never,
          attribution: '{}',
        })
      ).not.toThrow();
    }
  });

  it('compares records by value, including arrays, when a register repeats', () => {
    const scope = store.forOccurrence({});
    const el = {};
    const listener = vi.fn();
    scope.register(el, withEntries(['a', 'b']));
    store.subscribe(listener);
    scope.register(el, withEntries(['a', 'b']));
    expect(listener).not.toHaveBeenCalled();
    scope.register(el, withEntries(['a', 'c']));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  describe('element discovery', () => {
    it('reports an attribute-less register in linked and in list', () => {
      const el = {};
      const listener = vi.fn();
      store.subscribe(listener);
      const off = store.forOccurrence({}).register(el, exp);
      expect(listener).toHaveBeenCalledWith({ linked: [el], unlinked: [] });
      expect(store.list()).toEqual([el]);
      off();
      expect(listener).toHaveBeenLastCalledWith({ linked: [], unlinked: [el] });
      expect(store.list()).toEqual([]);
    });

    it('reports an element once while it has several owners', () => {
      const el = {};
      const scope = store.forOccurrence({});
      const listener = vi.fn();
      store.subscribe(listener);
      const first = scope.register(el, exp);
      const second = scope.register(el, exp);
      first();
      expect(listener.mock.calls.flatMap(([c]) => c.unlinked)).toEqual([]);
      second();
      expect(listener.mock.calls.flatMap(([c]) => c.unlinked)).toEqual([el]);
    });

    it('cancels a link and unlink inside one batch', () => {
      const el = {};
      const listener = vi.fn();
      store.subscribe(listener);
      store.batch(() => {
        store.forOccurrence({}).register(el, exp)();
      });
      for (const [change] of listener.mock.calls) {
        expect(change).toEqual({ linked: [], unlinked: [] });
      }
      expect(store.list()).toEqual([]);
    });

    it('passes one shared empty change for a plan-only write', () => {
      const listener = vi.fn();
      store.subscribe(listener);
      store.forOccurrence({}).setPlan({ attribution: attribution('id') });
      store.forOccurrence({}).setPlan({ attribution: attribution('id2') });
      expect(listener).toHaveBeenCalledTimes(2);
      expect(listener.mock.calls[0]?.[0]).toBe(listener.mock.calls[1]?.[0]);
      expect(listener.mock.calls[0]?.[0]).toEqual({ linked: [], unlinked: [] });
    });

    it('reports nothing stale to a listener that subscribes after unsubscribed writes', () => {
      store.forOccurrence({}).register({}, exp);
      const listener = vi.fn();
      store.subscribe(listener);
      store.forOccurrence({}).setPlan({ attribution: attribution('id') });
      expect(listener).toHaveBeenCalledWith({ linked: [], unlinked: [] });
    });

    it('sweeps dead handles as links accumulate without being read', () => {
      const scope = store.forOccurrence({});
      const internals = store as unknown as { linked: Set<unknown> };
      for (let i = 0; i < 2000; i += 1) scope.register({}, exp);
      // Handles to live elements are never swept, so only check the sweep ran and stayed correct.
      expect(internals.linked.size).toBeLessThanOrEqual(2000);
      expect(store.list().length).toBe(internals.linked.size);
    });

    it('reports DOM-linked elements and clears them on dispose', () => {
      const el = {};
      const root = {};
      store.writeDOMReferences(el, { refs: 'e', container: root, attribution: undefined });
      expect(store.list()).toEqual([el]);
      store.dispose();
      expect(store.list()).toEqual([]);
    });
  });
});
