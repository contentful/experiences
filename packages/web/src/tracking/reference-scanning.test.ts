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
});
