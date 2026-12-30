import {
  ExperienceFetchError,
  NotFoundError,
  type RequestRuntime,
} from '@contentful/experiences-node';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FetchExperienceOptions } from '@contentful/experiences-runtime';
import {
  resolveRequestPolicy as resolvePolicy,
  loadPrimaryExperience as loadPrimary,
} from './request-policy.js';
import { profileFixture } from '../test/fixtures/profile.js';
import type { ServerConfig, ServerRequestContext } from './server-config.js';

const config: ServerConfig = {
  spaceId: 'space',
  environmentId: 'master',
  delivery: { accessToken: 'server' },
  config: { components: {} },
  request: { experience: { experienceId: 'home' } },
};
const context: ServerRequestContext = {
  request: {
    url: 'https://example.com/page?q=a+b&tag=first&tag=last',
    headers: new globalThis.Headers(),
  },
  headers: new globalThis.Headers(),
  cookies: { get: () => undefined },
  requestUrl: 'https://example.com/page?q=a+b&tag=first&tag=last',
  routeKey: '/page?q=a+b&tag=first&tag=last',
};
const plan = { nodes: [], diagnostics: [], metadata: {}, debug: false };
const fetchExperience = vi.fn<RequestRuntime['fetchExperience']>().mockResolvedValue(plan);
const fetchExperienceForHandoff = vi.fn(async () => ({ plan }));
const request = {
  isPreview: false,
  fetchExperience,
  fetchExperienceForHandoff,
} as unknown as RequestRuntime;

describe('Next primary request policy', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    { destinationId: 'site', path: '/', parameters: {} },
    { destinationId: 'site', nodeId: 'node', extensions: {} },
  ])('validates the managed descriptor before preparation callbacks (%j)', async (selector) => {
    const prepare = vi.fn();
    await expect(
      resolvePolicy(
        config,
        {
          experience: selector as never,
          initialEvents: prepare,
          pagePayload: prepare,
          resolveOptions: prepare,
          composeRequest: prepare,
        },
        context
      ).then((resolved) => loadPrimary(request, resolved, context, config))
    ).rejects.toBeInstanceOf(TypeError);
    expect(prepare).not.toHaveBeenCalled();
    expect(fetchExperience).not.toHaveBeenCalled();
    expect(fetchExperienceForHandoff).not.toHaveBeenCalled();
  });

  it.each([
    { mode: 'ssr' as const, experience: { experienceId: 'missing' } },
    { mode: 'hybrid' as const, experience: { destinationId: 'site', path: '/missing' } },
  ])(
    'classifies primary content 404 without discarding handoff ($mode, $experience)',
    async ({ mode, experience }) => {
      const error = new NotFoundError();
      const handoff = {
        spaceId: 'space',
        environmentId: 'master',
        cache: { scope: 'private-request' as const },
      };
      if (mode === 'ssr') fetchExperience.mockRejectedValueOnce(error);
      else fetchExperienceForHandoff.mockResolvedValueOnce({ error, handoff } as never);
      const resolved = await resolvePolicy(config, { mode, experience }, context);
      const result = await loadPrimary(request, resolved, context, config);
      expect(result).toMatchObject({ notFound: true, error, handoff });
      expect(result.plan).toBeUndefined();
      expect(result.initialPageOwner).toBe(mode === 'ssr' ? 'server' : undefined);
    }
  );

  it.each(['ssr', 'hybrid'] as const)(
    'preserves a destination redirect and composes once (%s)',
    async (mode) => {
      const redirect = { path: '/target?from=source' };
      const composeRequest = vi.fn();
      const descriptor = { destinationId: 'site', path: '/page', locale: 'de-DE' };
      const resolved = await resolvePolicy(
        config,
        { mode, experience: descriptor, composeRequest },
        context
      );
      if (mode === 'ssr') fetchExperience.mockResolvedValueOnce({ redirect });
      else fetchExperienceForHandoff.mockResolvedValueOnce({ redirect } as never);
      const result = await loadPrimary(request, resolved, context, config);
      expect(result.redirect).toEqual(redirect);
      expect(result.plan).toBeUndefined();
      expect(result.experience).toEqual(descriptor);
      expect(result.experienceId).toBeUndefined();
      expect(result.handoff).toBeUndefined();
      expect(composeRequest).toHaveBeenCalledExactlyOnceWith(request, result, context);
      const called = mode === 'ssr' ? fetchExperience : fetchExperienceForHandoff;
      expect(called.mock.calls[0]?.[0]).toMatchObject({
        destinationId: 'site',
        path: '/page',
        locale: 'de-DE',
        personalization: {
          events: [
            {
              type: 'page',
              properties: expect.objectContaining({
                path: '/page',
                search: '?q=a+b&tag=first&tag=last',
              }),
            },
          ],
        },
      });
    }
  );

  it('reports the fetched Experience identity for destination content', async () => {
    fetchExperience.mockResolvedValueOnce({ ...plan, experienceId: 'selected' });
    const resolved = await resolvePolicy(
      config,
      { mode: 'ssr', experience: { destinationId: 'site', nodeId: 'node' } },
      context
    );
    const result = await loadPrimary(request, resolved, context, config);
    expect(result.experienceId).toBe('selected');
    expect(result.experience).toEqual({ destinationId: 'site', nodeId: 'node' });
  });

  it('defaults to hybrid and resolves a mode callback once with override precedence', async () => {
    expect((await resolvePolicy(config, {}, context)).mode).toBe('hybrid');
    const bound = vi.fn(() => 'hybrid' as const);
    const override = vi.fn(async () => 'ssr' as const);
    const resolved = await resolvePolicy(
      { ...config, request: { ...config.request!, mode: bound } },
      { mode: override },
      context
    );
    expect(resolved.mode).toBe('ssr');
    expect(override).toHaveBeenCalledExactlyOnceWith(context);
    expect(bound).not.toHaveBeenCalled();
    // @ts-expect-error Runtime callers must receive the same validation.
    await expect(resolvePolicy(config, { mode: 'invalid' }, context)).rejects.toThrow(
      'request.mode'
    );
  });

  it('uses ordinary SSR fetch with automatic page intent and server ownership', async () => {
    const composeRequest = vi.fn();
    const resolved = await resolvePolicy(
      config,
      {
        mode: 'ssr',
        experience: { experienceId: 'home', personalization: { preflight: true } },
        composeRequest,
      },
      context
    );
    const result = await loadPrimary(request, resolved, context, config);
    expect(fetchExperience).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        personalization: {
          preflight: true,
          events: [{ type: 'page', properties: expect.objectContaining({ path: '/page' }) }],
        },
      }),
      { config: config.config }
    );
    expect(fetchExperienceForHandoff).not.toHaveBeenCalled();
    expect(result.initialPageOwner).toBe('server');
    expect(result.notFound).toBeUndefined();
    expect(result.handoff).toEqual({
      spaceId: 'space',
      environmentId: 'master',
      cache: { scope: 'private-request' },
    });
    expect(result.experience.personalization).toBeUndefined();
    expect(composeRequest).toHaveBeenCalledExactlyOnceWith(request, result, context);
  });

  it('hydrates SSR evaluation state and preserves current request identity on content failure', async () => {
    const profile = profileFixture('evaluated');
    const personalized = { ...plan, personalization: { profile, changes: [] } };
    fetchExperience.mockResolvedValueOnce(personalized);
    const facade = { ...request, profile: { id: profile.id } } as RequestRuntime;
    const resolved = await resolvePolicy(config, { mode: 'ssr' }, context);
    const result = await loadPrimary(facade, resolved, context, config);
    expect(result.handoff).toMatchObject({
      profileId: profile.id,
      state: { profile, changes: [] },
    });
    expect(result.handoff?.replay).toBeUndefined();
    const error = new ExperienceFetchError('unavailable', {
      spaceId: 'space',
      experienceId: 'home',
    });
    fetchExperience.mockRejectedValueOnce(error);
    const failed = await loadPrimary(facade, resolved, context, config);
    expect(failed).toMatchObject({
      error,
      contentError: 'Experience content unavailable.',
      initialPageOwner: 'server',
      handoff: { profileId: profile.id },
    });
    expect(failed.plan).toBeUndefined();
    expect(failed.notFound).toBeUndefined();
    expect(failed.handoff?.state).toBeUndefined();
    expect(failed.handoff?.replay).toBeUndefined();
  });

  it.each([
    { mode: 'ssr' as const, events: [] },
    { mode: 'hybrid' as const, events: [{ type: 'track' as const, event: 'Explicit' }] },
  ])('preserves explicit events without synthesizing a page ($mode)', async ({ mode, events }) => {
    const descriptor = { experienceId: 'home', personalization: { events } };
    const resolved = await resolvePolicy(config, { mode, experience: descriptor }, context);
    const result = await loadPrimary(request, resolved, context, config);
    const fetch = mode === 'ssr' ? fetchExperience : fetchExperienceForHandoff;
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]![0]).toBe(descriptor);
    expect(result.initialPagePayload).toBeUndefined();
    expect(result.experience.personalization).toEqual({ events: [] });
  });

  it.each(['initialEvents', 'pagePayload'] as const)('rejects competing %s', async (key) => {
    const resolver = vi.fn();
    await expect(
      resolvePolicy(
        config,
        {
          experience: { experienceId: 'home', personalization: { events: [] } },
          [key]: resolver,
        },
        context
      )
    ).rejects.toThrow('conflicts');
    expect(resolver).not.toHaveBeenCalled();
  });

  it('resolves policy in one context and appends one automatic page', async () => {
    const experience = vi.fn(() => ({ experienceId: 'bound' }));
    const defaults = vi.fn(() => ({ metadata: { bound: true }, debug: false }));
    const overrides = vi.fn(() => ({ debug: true }));
    const initialEvents = vi.fn(() => [{ type: 'identify' as const, userId: 'visitor' }]);
    const options = {
      ...config,
      request: { experience, resolveOptions: defaults, initialEvents },
    };
    const resolved = await resolvePolicy(options, { resolveOptions: overrides }, context);
    await loadPrimary(request, resolved, context, options);
    for (const resolver of [experience, defaults, overrides, initialEvents])
      expect(resolver).toHaveBeenCalledExactlyOnceWith(context);
    const [descriptor, resolve] = vi.mocked(request.fetchExperienceForHandoff).mock.calls[0]!;
    expect(resolve).toEqual({ config: config.config, metadata: { bound: true }, debug: true });
    expect(descriptor.personalization?.events).toEqual([
      { type: 'identify', userId: 'visitor' },
      {
        type: 'page',
        properties: expect.objectContaining({
          path: '/page',
          url: context.requestUrl,
          search: '?q=a+b&tag=first&tag=last',
          query: { q: 'a b', tag: ['first', 'last'] },
        }),
      },
    ]);
  });

  it('adds no automatic page or initial events when optimization is disabled', async () => {
    const initialEvents = vi.fn();
    const pagePayload = vi.fn();
    const options = {
      ...config,
      request: { ...config.request!, initialEvents, pagePayload },
    };
    const resolved = await resolvePolicy(options, { mode: 'hybrid' }, context);
    const result = await loadPrimary(
      { ...request, isOptimizationDisabled: true } as RequestRuntime,
      resolved,
      context,
      options
    );
    expect(initialEvents).not.toHaveBeenCalled();
    expect(pagePayload).not.toHaveBeenCalled();
    expect(result.initialPagePayload).toBeUndefined();
    const [descriptor] = vi.mocked(fetchExperienceForHandoff).mock.calls[0]! as unknown as [
      FetchExperienceOptions,
    ];
    expect(descriptor.personalization?.events).toBeUndefined();
  });

  it('carries no identity or state on an SSR hand-off when optimization is disabled', async () => {
    const profile = profileFixture('evaluated');
    fetchExperience.mockResolvedValueOnce({ ...plan, personalization: { profile, changes: [] } });
    const resolved = await resolvePolicy(config, { mode: 'ssr' }, context);
    const result = await loadPrimary(
      { ...request, isOptimizationDisabled: true } as RequestRuntime,
      resolved,
      context,
      config
    );
    expect(result.handoff?.profileId).toBeUndefined();
    expect(result.handoff?.state).toBeUndefined();
  });

  it.each([false, true])('keeps Preview results isolated (failed=%s)', async (failed) => {
    const error = Object.assign(
      new Error('private session details', { cause: new NotFoundError() }),
      {
        name: 'PreviewSessionFetchError',
      }
    );
    if (failed) fetchExperience.mockRejectedValueOnce(error);
    const composeRequest = vi.fn();
    const initialEvents = vi.fn();
    const pagePayload = vi.fn();
    const options = {
      ...config,
      request: { ...config.request!, initialEvents, pagePayload, composeRequest },
    };
    const resolved = await resolvePolicy(options, { mode: 'ssr' }, context);
    const result = await loadPrimary(
      { ...request, isPreview: true } as RequestRuntime,
      resolved,
      context,
      options
    );
    expect(fetchExperience).toHaveBeenCalledExactlyOnceWith(config.request!.experience, {
      config: config.config,
    });
    expect(fetchExperienceForHandoff).not.toHaveBeenCalled();
    expect(initialEvents).not.toHaveBeenCalled();
    expect(pagePayload).not.toHaveBeenCalled();
    expect(result.initialPagePayload).toBeUndefined();
    expect(result.handoff).toBeUndefined();
    expect(result.initialPageOwner).toBeUndefined();
    expect(result.notFound).toBeUndefined();
    expect(composeRequest).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ isPreview: true }),
      result,
      context
    );
    if (failed)
      expect(result).toMatchObject({
        error,
        contentError:
          'Preview Session content unavailable. Retry, or reopen preview if the session has expired.',
      });
  });
});
