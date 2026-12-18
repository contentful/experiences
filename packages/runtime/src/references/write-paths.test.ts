import { describe, expect, it, vi } from 'vitest';
import { resolveFixturePlan } from '../test/fixtures/references.js';
import { projectHandoffPlan } from '../handoff/project-handoff-plan.js';
import { ExperienceReferenceStore } from './experience-reference-store.js';
import { resolveExperienceTrackingAttributes } from './tracking-attributes.js';

vi.mock('@contentful/optimization-api-client/logger', () => ({
  createScopedLogger: () => ({ debug: vi.fn(), info: vi.fn(), log: vi.fn(), warn: vi.fn() }),
}));

/** The records an element resolves to, as plain data, so paths compare by value. */
function recordsFor(store: ExperienceReferenceStore, element: object): unknown {
  return store.lookup(element).map(({ key, reference }) => [key, reference]);
}

describe('every write path produces the same state for the same plan', () => {
  it('an adapter occurrence, a hand-off plan, a DOM blob and register agree', async () => {
    const plan = await resolveFixturePlan();
    const attribution = plan.attribution!;
    const keys = Object.keys(attribution.references);
    const expected = keys.map((key) => [key, attribution.references[key]]);
    const refs = keys.join(' ');

    const adapter = new ExperienceReferenceStore();
    const root = {};
    const adapterElement = {};
    adapter.forOccurrence(root).setPlan(plan);
    adapter.writeDOMReferences(adapterElement, { refs, container: root, attribution: undefined });

    const handoff = new ExperienceReferenceStore();
    const handoffRoot = {};
    const handoffElement = {};
    const projected = JSON.parse(JSON.stringify({ plan: projectHandoffPlan(plan) })).plan;
    // Production: Web writes the hand-off plan with no scope; the server markup carries only
    // `{ identity }`, so the container binds to the hand-off records through the shared identity.
    handoff.setPlan(projected);
    handoff.writeDOMReferences(handoffElement, {
      refs,
      container: handoffRoot,
      attribution: JSON.stringify({ identity: attribution.identity }),
    });

    const blob = new ExperienceReferenceStore();
    const container = {};
    const blobElement = {};
    blob.writeDOMReferences(blobElement, {
      refs,
      container,
      attribution: resolveExperienceTrackingAttributes(attribution)['data-ctfl-attribution'],
    });

    const registered = new ExperienceReferenceStore();
    const registeredElement = {};
    const scope = registered.forOccurrence({});
    for (const key of keys) {
      scope.register(registeredElement, attribution.references[key]!);
    }

    expect(recordsFor(adapter, adapterElement)).toEqual(expected);
    expect(recordsFor(handoff, handoffElement)).toEqual(expected);
    expect(recordsFor(blob, blobElement)).toEqual(expected);
    expect(recordsFor(registered, registeredElement)).toEqual(expected);
  });

  it('two renders of the same plan stay distinguishable by occurrence', async () => {
    const plan = await resolveFixturePlan();
    const store = new ExperienceReferenceStore();
    const [first, second] = [{}, {}];
    const [a, b] = [{}, {}];
    const key = Object.keys(plan.attribution!.references)[0]!;
    store.forOccurrence(first).setPlan(plan);
    store.forOccurrence(second).setPlan(plan);
    store.writeDOMReferences(a, { refs: key, container: first, attribution: undefined });
    store.writeDOMReferences(b, { refs: key, container: second, attribution: undefined });
    expect(store.lookup(a)[0]!.occurrence).toBe(first);
    expect(store.lookup(b)[0]!.occurrence).toBe(second);
    expect(store.lookup(a)[0]!.reference).toEqual(store.lookup(b)[0]!.reference);
  });
});
