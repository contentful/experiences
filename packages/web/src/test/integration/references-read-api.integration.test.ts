// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ExperienceReferenceStore,
  resolveExperienceTrackingAttributes,
  type ExperienceReferences,
  type ResolvedReference,
} from '@contentful/experiences-runtime';
import type { PortableRenderPlan, ReferenceAttribution } from '@contentful/experiences-sdk-core';

import { ContentfulExperiences } from '../../sdk/contentful-experiences.js';
import { resolveAdrExamplePlan } from '../fixtures/adr-example-plan.js';
import { createRuntimeConfig } from '../runtime-config.js';

/*
 * The interoperability proof. `findReferences` is a stand-in for an adjacent package such as
 * Preview. It imports only the registry: no adapter, no scanner, no analytics.
 */

afterEach(() => {
  document.body.innerHTML = '';
});

const attributes = (input: Parameters<typeof resolveExperienceTrackingAttributes>[0]) =>
  resolveExperienceTrackingAttributes(input) as Record<string, string>;

/** The ADR's example page: one element per reference, the plan wrapper being the Experience's. */
function renderPage(plan: PortableRenderPlan): HTMLElement {
  const attribution = plan.attribution!;
  const byKind = (kind: string, id?: string) =>
    Object.values(attribution.references).find(
      (record) => record.kind === kind && (id === undefined || record.id === id)
    )!;
  const element = (record: ReferenceAttribution, ...children: HTMLElement[]): HTMLElement => {
    const el = document.createElement('div');
    for (const [name, value] of Object.entries(attributes(record))) el.setAttribute(name, value);
    el.append(...children);
    return el;
  };

  const root = document.createElement('div');
  for (const [name, value] of Object.entries(attributes(attribution))) {
    root.setAttribute(name, value);
  }
  root.append(
    element(
      byKind('ExperienceTemplate'),
      element(
        byKind('Slot', 'content'),
        element(byKind('Component', 'Hero')),
        element(
          byKind('ExperienceFragment', 'promo'),
          element(
            byKind('Component', 'Banner'),
            element(
              byKind('Slot', 'actions'),
              element(byKind('ExperienceFragment', 'cta'), element(byKind('Component', 'Button')))
            )
          )
        )
      )
    )
  );
  document.body.append(root);
  return root;
}

/** The DOM path: read the attributes, write them to the registry, read the records back. */
function findThroughDom(references: ExperienceReferences, root: HTMLElement): ResolvedReference[] {
  const found: ResolvedReference[] = [];
  for (const el of [root, ...Array.from(root.querySelectorAll('[data-ctfl-refs]'))]) {
    const container = el.closest('[data-ctfl-attribution]')!;
    references.writeDOMReferences(el, {
      refs: el.getAttribute('data-ctfl-refs'),
      container,
      attribution: container.getAttribute('data-ctfl-attribution'),
    });
    found.push(...references.lookup(el));
  }
  return found;
}

/** The reference path: hand the registry the plan and each element's references. */
function findThroughReferences(
  references: ExperienceReferences,
  root: HTMLElement,
  plan: PortableRenderPlan
): ResolvedReference[] {
  const scope = references.forOccurrence(root);
  scope.setPlan(plan);
  const found: ResolvedReference[] = [];
  for (const el of [root, ...Array.from(root.querySelectorAll('[data-ctfl-refs]'))]) {
    for (const key of el.getAttribute('data-ctfl-refs')!.split(' ')) {
      scope.register(el, plan.attribution!.references[key]!);
    }
    found.push(...references.lookup(el));
  }
  return found;
}

const keysOf = (found: readonly ResolvedReference[]): string[] => found.map((r) => r.key).sort();

describe('reading references through the registry alone', () => {
  it.each([
    ['DOM path', findThroughDom],
    ['reference path', findThroughReferences],
  ] as const)('finds all nine references with whole records (%s)', async (_name, find) => {
    const plan = await resolveAdrExamplePlan();
    const expected = plan.attribution!.references;
    const store = new ExperienceReferenceStore();
    const root = renderPage(plan);

    const found = find(store, root, plan);

    expect(keysOf(found)).toEqual(Object.keys(expected).sort());
    expect(found).toHaveLength(9);
    for (const { key, reference } of found) expect(reference).toEqual(expected[key]);
    expect(new Set(found.map((r) => r.reference.kind))).toEqual(
      new Set(['Experience', 'ExperienceTemplate', 'Slot', 'Component', 'ExperienceFragment'])
    );
    // Whole records: the node-backed kinds keep `nodeId` and `entryIds`.
    const hero = found.find((r) => r.reference.id === 'Hero')!.reference;
    expect(hero).toMatchObject({
      kind: 'Component',
      nodeId: 'hero-node',
      entryIds: ['hero-entry'],
    });
    const page = found.find((r) => r.reference.kind === 'ExperienceTemplate')!.reference;
    expect(page).toMatchObject({ nodeId: 'page-node' });
    // The whole page, including what no element needs to be asked about.
    expect(keysOf(store.listReferences(root))).toEqual(Object.keys(expected).sort());
  });

  it('reads the same records through both paths', async () => {
    const plan = await resolveAdrExamplePlan();
    const dom = new ExperienceReferenceStore();
    const refs = new ExperienceReferenceStore();
    const domRoot = renderPage(plan);
    const refRoot = renderPage(plan);
    const viaDom = findThroughDom(dom, domRoot);
    const viaRefs = findThroughReferences(refs, refRoot, plan);
    const records = (found: ResolvedReference[]) =>
      found.map(({ key, reference }) => [key, reference]).sort();
    expect(records(viaDom)).toEqual(records(viaRefs));
    expect(dom.listReferences(domRoot).map((r) => r.reference)).toEqual(
      refs.listReferences(refRoot).map((r) => r.reference)
    );
  });

  it('lets fields the carrier added reach the reader without a cast', async () => {
    const plan = await resolveAdrExamplePlan();
    const store = new ExperienceReferenceStore();
    const root = renderPage(plan);
    const blob = JSON.parse(root.getAttribute('data-ctfl-attribution')!);
    const hero = Object.values(blob.references as Record<string, ReferenceAttribution>).find(
      (record) => record.id === 'Hero'
    )!;
    (hero as unknown as Record<string, unknown>).addedLater = { n: 1 };
    root.setAttribute('data-ctfl-attribution', JSON.stringify(blob));

    const found = findThroughDom(store, root);

    expect(found.find((r) => r.key === hero.key)!.reference.addedLater).toEqual({ n: 1 });
  });

  describe('subscribers', () => {
    it('hear later registration and cleanup, and a throwing one affects nobody', async () => {
      const plan = await resolveAdrExamplePlan();
      const store = new ExperienceReferenceStore();
      const first = vi.fn();
      const second = vi.fn();
      store.subscribe(() => {
        throw new Error('boom');
      });
      store.subscribe(first);
      store.subscribe(second);
      const root = renderPage(plan);

      const release = store.forOccurrence(root).setPlan(plan);
      expect(first).toHaveBeenCalledTimes(1);
      expect(store.listReferences(root)).toHaveLength(9);

      const el = root.querySelector('[data-ctfl-refs]')!;
      const unregister = store
        .forOccurrence(root)
        .register(el, plan.attribution!.references[plan.attribution!.experience!]!);
      expect(first).toHaveBeenCalledTimes(2);
      expect(store.lookup(el)).toHaveLength(1);

      unregister();
      release();
      expect(first).toHaveBeenCalledTimes(4);
      expect(second).toHaveBeenCalledTimes(4);
      expect(store.lookup(el)).toEqual([]);
      expect(store.listReferences(root)).toEqual([]);
    });
  });

  it('discovers an element linked only in memory, with no attribute, without holding it', async () => {
    const plan = await resolveAdrExamplePlan();
    const store = new ExperienceReferenceStore();
    const changes: Array<{ linked: readonly object[]; unlinked: readonly object[] }> = [];
    store.subscribe((change) => changes.push(change));
    const root = document.createElement('div');
    const el = document.createElement('div');
    root.append(el);

    const unregister = store
      .forOccurrence(root)
      .register(el, plan.attribution!.references[plan.attribution!.experience!]!);

    expect(el.hasAttribute('data-ctfl-refs')).toBe(false);
    expect(store.list()).toEqual([el]);
    expect(changes.at(-1)).toEqual({ linked: [el], unlinked: [] });
    expect(store.lookup(el)).toHaveLength(1);

    unregister();
    expect(store.list()).toEqual([]);
    expect(changes.at(-1)).toEqual({ linked: [], unlinked: [el] });
  });

  it('notifies on later DOM-path registration and cleanup too', async () => {
    const plan = await resolveAdrExamplePlan();
    const store = new ExperienceReferenceStore();
    const listener = vi.fn();
    store.subscribe(() => {
      throw new Error('boom');
    });
    store.subscribe(listener);
    const root = renderPage(plan);
    const el = root;
    const container = root;

    const release = store.writeDOMReferences(el, {
      refs: el.getAttribute('data-ctfl-refs'),
      container,
      attribution: container.getAttribute('data-ctfl-attribution'),
    });
    expect(listener).toHaveBeenCalled();
    expect(store.listReferences(container)).toHaveLength(9);

    const before = listener.mock.calls.length;
    release();
    expect(listener.mock.calls.length).toBeGreaterThan(before);
    expect(store.lookup(el)).toEqual([]);
    expect(store.listReferences(container)).toEqual([]);
  });

  describe('the switches', () => {
    const runtimes: ContentfulExperiences[] = [];
    afterEach(() => {
      for (const runtime of runtimes.splice(0)) runtime.destroy();
    });

    it.each([
      ['disableInstrumentation', 0],
      ['disableOptimization', 9],
    ] as const)('%s leaves %d references readable', async (flag, expected) => {
      const plan = await resolveAdrExamplePlan();
      const runtime = new ContentfulExperiences(createRuntimeConfig({ [flag]: true }));
      runtimes.push(runtime);
      const root = renderPage(plan);

      const viaDom = findThroughDom(runtime.references, root);
      const viaRefs = findThroughReferences(runtime.references, renderPage(plan), plan);

      expect(new Set(viaDom.map((r) => r.key)).size).toBe(expected);
      expect(new Set(viaRefs.map((r) => r.key)).size).toBe(expected);
      expect(runtime.references.listReferences(root)).toHaveLength(expected);
    });
  });
});
