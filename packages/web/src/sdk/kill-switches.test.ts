import { afterEach, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import {
  CONSENT_CACHE_KEY,
  PROFILE_CACHE_KEY,
  ContentfulExperiences as RuntimeContentfulExperiences,
} from '@contentful/experiences-runtime';
import type { PortableRenderPlan } from '@contentful/experiences-sdk-core';
import { ContentfulExperiences } from './contentful-experiences.js';
import { clearIdentityCookies, seedConsent } from '../test/consent.js';
import { completeProfile } from '../test/fixtures/profile.js';
import { createRuntimeConfig, createRuntimeFactory } from '../test/runtime-config.js';

const environment = inject('webTestEnvironment');
const plan: PortableRenderPlan = { nodes: [], metadata: {}, debug: false, diagnostics: [] };
const resolve = { config: { components: {} } };
const interaction = { entityId: 'entry', entityKind: 'Experience' } as const;

describe.runIf(environment === 'browser')('Web SDK kill switches', () => {
  const runtimes = new Set<ContentfulExperiences>();
  const createRuntime = createRuntimeFactory(runtimes, ContentfulExperiences, () =>
    createRuntimeConfig()
  );
  beforeEach(() => seedConsent({ events: true, persistence: true }));
  afterEach(() => {
    for (const runtime of runtimes) runtime.destroy();
    runtimes.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.localStorage.clear();
    clearIdentityCookies();
  });

  describe.each(['disableOptimization', 'disableInstrumentation'] as const)('%s', (flag) => {
    it('blocks every event method, reports each call, and sends nothing', async () => {
      const onEventBlocked = vi.fn();
      const fetch = vi.fn();
      vi.stubGlobal('fetch', fetch);
      const runtime = createRuntime({ [flag]: true, onEventBlocked });
      const disabled = { accepted: false, reason: 'disabled' };

      await expect(runtime.identify({ userId: 'user' })).resolves.toEqual(disabled);
      await expect(runtime.page()).resolves.toEqual(disabled);
      await expect(runtime.track({ event: 'purchase' })).resolves.toEqual(disabled);
      await expect(
        runtime.trackView({ ...interaction, viewId: 'v', viewDurationMs: 1 })
      ).resolves.toEqual(disabled);
      await expect(runtime.trackClick(interaction)).resolves.toEqual(disabled);
      await expect(
        runtime.trackHover({ ...interaction, hoverId: 'h', hoverDurationMs: 1 })
      ).resolves.toEqual(disabled);
      await expect(runtime.trackFlagView({ name: 'flag' } as never)).resolves.toEqual(disabled);
      await runtime.flush();

      expect(onEventBlocked).toHaveBeenCalledTimes(7);
      expect(onEventBlocked).toHaveBeenCalledWith(
        expect.objectContaining({ reason: 'disabled', method: 'page' })
      );
      expect(runtime.states.blockedEventStream.current).toMatchObject({ reason: 'disabled' });
      expect(fetch).not.toHaveBeenCalled();
    });

    it('adopts and replays nothing from a server hand-off', async () => {
      const fetch = vi.fn();
      vi.stubGlobal('fetch', fetch);
      const runtime = createRuntime({ [flag]: true });
      const result = await runtime.hydrateAndTrackCurrentPage(
        {
          spaceId: 'space',
          environmentId: 'environment',
          cache: { scope: 'private-request' },
          profileId: 'server-profile',
          replay: {
            routeKey: '/route',
            events: [runtime.eventBuilder.buildPageView()],
          },
        },
        { routeKey: '/route' }
      );
      expect(result).toEqual({ accepted: false, reason: 'disabled' });
      expect(runtime.states.profile.current).toBeUndefined();
      expect(fetch).not.toHaveBeenCalled();
    });

    it('starts no connectivity or visibility listeners and no observers', () => {
      const windowListener = vi.spyOn(window, 'addEventListener');
      const documentListener = vi.spyOn(document, 'addEventListener');
      const mutationObserver = vi.fn();
      const intersectionObserver = vi.fn();
      vi.stubGlobal('MutationObserver', mutationObserver);
      vi.stubGlobal('IntersectionObserver', intersectionObserver);
      const runtime = createRuntime({ [flag]: true });
      const element = document.createElement('div');
      runtime.tracking.enable('views');
      runtime.tracking.enableElement('views', element);

      const names = [...windowListener.mock.calls, ...documentListener.mock.calls].map(
        ([name]) => name
      );
      expect(names).not.toContain('online');
      expect(names).not.toContain('offline');
      expect(names).not.toContain('visibilitychange');
      expect(mutationObserver).not.toHaveBeenCalled();
      expect(intersectionObserver).not.toHaveBeenCalled();
    });

    it('leaves profile storage and cookies inert but still persists consent', () => {
      window.localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(completeProfile('stored')));
      const runtime = createRuntime({ [flag]: true });

      expect(runtime.states.profile.current).toBeUndefined();
      expect(runtime.getFlag('flag')).toBeUndefined();
      expect(document.cookie).not.toContain('ctfl');

      runtime.consent({ events: false, persistence: true });
      expect(window.localStorage.getItem(CONSENT_CACHE_KEY)).not.toBeNull();
      expect(runtime.states.profile.current).toBeUndefined();
      expect(document.cookie).toBe('');
    });

    it('adds no SDK profile id but keeps an explicit one', async () => {
      const fetch = vi.spyOn(RuntimeContentfulExperiences.prototype, 'fetchExperience');
      fetch.mockResolvedValue(plan);
      const runtime = createRuntime({
        [flag]: true,
        defaults: { profile: completeProfile('visitor'), consent: true },
      });

      await runtime.fetchExperience({ experienceId: 'experience' }, resolve);
      expect(fetch.mock.calls[0]?.[0].personalization).toBeUndefined();

      await runtime.fetchExperience(
        { experienceId: 'experience', personalization: { profileId: 'explicit' } },
        resolve
      );
      expect(fetch.mock.calls[1]?.[0].personalization?.profileId).toBe('explicit');
    });

    it(
      flag === 'disableInstrumentation'
        ? 'adds no SDK source map, but keeps an explicit one'
        : 'still adds the SDK source map, since attribution belongs to instrumentation',
      async () => {
        const fetch = vi.spyOn(RuntimeContentfulExperiences.prototype, 'fetchExperience');
        fetch.mockResolvedValue(plan);
        const runtime = createRuntime({ [flag]: true });

        await runtime.fetchExperience({ experienceId: 'experience' }, resolve);
        expect(fetch.mock.calls[0]?.[0].extensions).toEqual(
          flag === 'disableInstrumentation' ? undefined : { sourceMap: {} }
        );

        await runtime.fetchExperience(
          { experienceId: 'experience', extensions: { sourceMap: {} } },
          resolve
        );
        expect(fetch.mock.calls[1]?.[0].extensions).toEqual({ sourceMap: {} });
      }
    );
  });

  it('still emits events when no switch is set', async () => {
    const runtime = createRuntime();
    const upsert = vi
      .spyOn(runtime.api.personalization, 'upsertProfile')
      .mockResolvedValue({ profile: completeProfile('visitor') } as never);
    expect(runtime.optimizationDisabled).toBe(false);
    await expect(runtime.page()).resolves.toMatchObject({ accepted: true });
    expect(upsert).toHaveBeenCalledTimes(1);
  });
});
