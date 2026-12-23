// @vitest-environment jsdom

import {
  ExperienceReferenceStore,
  TRACKING_ATTRIBUTION_ATTRIBUTE,
} from '@contentful/experiences-runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createInteractionTracking } from './interaction-tracking.js';
import { TRACKING_REFS_ATTRIBUTE } from '../tracking-attributes.js';
import {
  EXPERIENCE,
  FRAGMENT,
  referenceRecord,
  click,
  stamped,
  timedInteractions,
} from '../test/tracking-dom.js';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.body.removeAttribute(TRACKING_ATTRIBUTION_ATTRIBUTE);
});

const untracked = (key: string, kind: 'Component' | 'Slot' | 'ExperienceTemplate') => ({
  key,
  kind,
  id: key,
});

describe('reference scanning', () => {
  it('registers all nine nested wrappers of the layered markup and emits views only for tracked kinds', async () => {
    const { io, events } = timedInteractions();
    const fragmentOne = { ...FRAGMENT, entityId: 'fragment-1' };
    const fragmentTwo = { ...FRAGMENT, entityId: 'fragment-2' };
    const layers = [
      ['experience', referenceRecord('experience', EXPERIENCE)],
      ['template-1', untracked('template-1', 'ExperienceTemplate')],
      ['slot-1', untracked('slot-1', 'Slot')],
      ['component-1', untracked('component-1', 'Component')],
      ['fragment-1', referenceRecord('fragment-1', fragmentOne)],
      ['component-2', untracked('component-2', 'Component')],
      ['slot-2', untracked('slot-2', 'Slot')],
      ['fragment-2', referenceRecord('fragment-2', fragmentTwo)],
      ['component-3', untracked('component-3', 'Component')],
    ] as const;
    document.body.setAttribute(
      TRACKING_ATTRIBUTION_ATTRIBUTE,
      JSON.stringify({
        references: Object.fromEntries(layers.map(([key, record]) => [key, record])),
      })
    );
    let parent: HTMLElement = document.body;
    const wrappers = layers.map(([key]) => {
      const wrapper = stamped(key, 'div');
      parent.append(wrapper);
      parent = wrapper;
      return wrapper;
    });

    const tracking = createInteractionTracking(events);
    for (const wrapper of wrappers) io.trigger(wrapper, true);
    await vi.advanceTimersByTimeAsync(1200);
    await tracking.endActive();

    expect(wrappers.map((wrapper) => events.references.lookup(wrapper)[0]?.key)).toEqual(
      layers.map(([key]) => key)
    );
    expect([...new Set(events.trackView.mock.calls.map(([args]) => args.entityId))].sort()).toEqual(
      ['fragment-1', 'fragment-2', 'landing']
    );
    tracking.destroy();
  });

  it('starts tracking when the plan reaches the store after the scan', async () => {
    const { io, events } = timedInteractions();
    document.body.setAttribute(
      TRACKING_ATTRIBUTION_ATTRIBUTE,
      JSON.stringify({ identity: 'late' })
    );
    const experience = stamped('experience', 'div');
    document.body.append(experience);
    const tracking = createInteractionTracking(events);

    io.trigger(experience, true);
    await vi.advanceTimersByTimeAsync(1200);
    await tracking.endActive();
    expect(events.trackView).not.toHaveBeenCalled();

    events.references.setPlan({
      attribution: {
        references: { experience: referenceRecord('experience', EXPERIENCE) },
        experience: 'experience',
        identity: 'late',
      },
    } as never);
    io.trigger(experience, true);
    await vi.advanceTimersByTimeAsync(1200);
    await tracking.endActive();

    expect(events.trackView).toHaveBeenCalled();
    expect(new Set(events.trackView.mock.calls.map(([args]) => args.entityId))).toEqual(
      new Set(['landing'])
    );
    tracking.destroy();
  });

  it('tracks nothing when instrumentation is disabled', async () => {
    const { io, events } = timedInteractions();
    const disabled = { ...events, references: new ExperienceReferenceStore({ disabled: true }) };
    document.body.setAttribute(
      TRACKING_ATTRIBUTION_ATTRIBUTE,
      JSON.stringify({ references: { experience: referenceRecord('experience', EXPERIENCE) } })
    );
    const experience = stamped('experience', 'div');
    experience.setAttribute(TRACKING_REFS_ATTRIBUTE, 'experience');
    document.body.append(experience);
    const tracking = createInteractionTracking(disabled);

    io.trigger(experience, true);
    await vi.advanceTimersByTimeAsync(1200);
    await tracking.endActive();

    expect(disabled.trackView).not.toHaveBeenCalled();
    tracking.destroy();
  });

  describe('elements linked in memory, with no data-ctfl-refs', () => {
    const viewed = async (io: ReturnType<typeof timedInteractions>['io'], el: Element) => {
      io.trigger(el, true);
      await vi.advanceTimersByTimeAsync(1200);
    };
    const setup = () => {
      const kit = timedInteractions();
      const container = document.createElement('div');
      const element = document.createElement('div');
      container.append(element);
      document.body.append(container);
      const link = () =>
        kit.events.references
          .forOccurrence(container)
          .register(element, referenceRecord('experience', EXPERIENCE));
      return { ...kit, container, element, link };
    };

    it('tracks an element registered before tracking starts', async () => {
      const { io, events, element, link } = setup();
      link();
      const tracking = createInteractionTracking(events);

      await viewed(io, element);
      await tracking.endActive();

      expect(events.trackView).toHaveBeenCalled();
      expect(new Set(events.trackView.mock.calls.map(([args]) => args.entityId))).toEqual(
        new Set(['landing'])
      );
      tracking.destroy();
    });

    it('tracks an element registered after tracking started, and stops when it is released', async () => {
      const { io, events, element, link } = setup();
      const tracking = createInteractionTracking(events);
      const release = link();

      await viewed(io, element);
      await tracking.endActive();
      expect(events.trackView).toHaveBeenCalled();

      release();
      events.trackView.mockClear();
      io.trigger(element, false);
      await vi.advanceTimersByTimeAsync(1200);
      io.trigger(element, true);
      await vi.advanceTimersByTimeAsync(1200);
      await tracking.endActive();
      expect(events.trackView).not.toHaveBeenCalled();
      tracking.destroy();
    });

    it('tracks it again after reset(true)', async () => {
      const { io, events, element, link } = setup();
      link();
      const tracking = createInteractionTracking(events);
      tracking.reset(true);
      tracking.syncConsent();

      await viewed(io, element);
      await tracking.endActive();

      expect(events.trackView).toHaveBeenCalled();
      tracking.destroy();
    });

    it('tracks a click on a registered Fragment button, as it does with the attribute', async () => {
      const fragment = referenceRecord('fragment-1', FRAGMENT);
      const clicks = async (linkWithAttribute: boolean) => {
        const { events } = timedInteractions();
        const container = document.createElement('div');
        const button = document.createElement('button');
        container.append(button);
        document.body.append(container);
        if (linkWithAttribute) {
          container.setAttribute(
            TRACKING_ATTRIBUTION_ATTRIBUTE,
            JSON.stringify({ references: { 'fragment-1': fragment } })
          );
          button.setAttribute(TRACKING_REFS_ATTRIBUTE, 'fragment-1');
        } else {
          events.references.forOccurrence(container).register(button, fragment);
        }
        const tracking = createInteractionTracking(events);
        click(button);
        await vi.advanceTimersByTimeAsync(0);
        tracking.destroy();
        document.body.replaceChildren();
        return events.trackClick.mock.calls.length;
      };

      expect(await clicks(true)).toBe(1);
      expect(await clicks(false)).toBe(1);
    });

    it('does not rescan the document for each element registered one at a time', async () => {
      const { io, events, container } = setup();
      const tracking = createInteractionTracking(events);
      const scan = vi.spyOn(document, 'querySelectorAll');
      const elements = Array.from({ length: 50 }, () => {
        const el = document.createElement('div');
        container.append(el);
        events.references
          .forOccurrence(container)
          .register(el, referenceRecord('experience', EXPERIENCE));
        return el;
      });
      expect(scan).not.toHaveBeenCalled();

      for (const el of elements.slice(0, 3)) io.trigger(el, true);
      await vi.advanceTimersByTimeAsync(1200);
      await tracking.endActive();
      expect(events.trackView).toHaveBeenCalled();
      tracking.destroy();
    });

    it('tracks nothing when instrumentation is disabled', async () => {
      const kit = setup();
      const disabled = {
        ...kit.events,
        references: new ExperienceReferenceStore({ disabled: true }),
      };
      disabled.references
        .forOccurrence(kit.container)
        .register(kit.element, referenceRecord('experience', EXPERIENCE));
      const tracking = createInteractionTracking(disabled);

      await viewed(kit.io, kit.element);
      await tracking.endActive();

      expect(disabled.trackView).not.toHaveBeenCalled();
      tracking.destroy();
    });
  });
});
