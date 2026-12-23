import type {
  FetchExperienceOptions,
  FetchResolveOptions,
  PortableRenderPlan,
  RequestRuntime,
} from '@contentful/experiences-node';
import type { GetServerSidePropsContext } from 'next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PreviewConfig } from '../request/preview.js';
import * as server from '../request/server-request.js';
import { bindPagesRouterServerExperiences } from './pages-router-server.js';

const scope = { spaceId: 'space', environmentId: 'master' };
const plan: PortableRenderPlan = {
  nodes: [],
  debug: false,
  diagnostics: [],
  metadata: { server: new Error('server metadata') },
};

function setup(extraHeaders: Record<string, string | undefined> = {}) {
  const headers = new Map<string, string | number | readonly string[]>([
    ['Set-Cookie', ['application=kept']],
    ['Vary', 'Accept-Encoding'],
  ]);
  const context = {
    req: {
      url: '/_next/data/build/page.json?q=hello%20world',
      headers: {
        host: 'example.com',
        'x-forwarded-host': 'attacker.test',
        'x-forwarded-proto': 'http',
        cookie: 'ctfl-opt-aid=incoming',
        ...extraHeaders,
      },
      cookies: {},
    },
    res: {
      getHeader: (name: string) => headers.get(name),
      setHeader: (name: string, value: string | number | readonly string[]) =>
        headers.set(name, value),
    },
    resolvedUrl: '/internal?q=hello%20world&rewriteOnly=internal',
    locale: 'de-DE',
  } as unknown as GetServerSidePropsContext;
  const request = {
    isPreview: false,
    canPersistProfile: true,
    profile: { id: 'final' },
    fetchExperience: vi.fn(
      async (_options: FetchExperienceOptions, _resolve: FetchResolveOptions) => plan
    ),
    fetchExperienceForHandoff: vi.fn(async () => ({
      plan,
      handoff: { ...scope, cache: { scope: 'private-request' as const }, profileId: 'evaluated' },
    })),
    destroy: vi.fn(),
  };
  vi.spyOn(server, 'configureServerExperiences').mockReturnValue(
    scope as ReturnType<typeof server.configureServerExperiences>
  );
  const bind = vi
    .spyOn(server, 'bindExperiencesRequest')
    .mockReturnValue(request as unknown as RequestRuntime);
  const descriptor = {
    experienceId: 'home',
    personalization: { events: [{ type: 'page' as const }] },
  };
  const options = {
    origin: 'https://example.com',
    consent: { events: true, persistence: true },
    experience: descriptor,
    resolveOptions: { metadata: { host: true }, debug: false },
  };
  const factory = bindPagesRouterServerExperiences({
    ...scope,
    delivery: { accessToken: 'test' },
    config: { components: {} },
    consent: { server: options.consent },
    request: { experience: descriptor },
  });
  return { factory, context, headers, request, bind, options, descriptor };
}

afterEach(() => vi.restoreAllMocks());

describe('Pages native server response helper', () => {
  it.each([undefined, 'ftp://example.com', 'https://example.com/path'])(
    'rejects a missing or invalid origin before binding (%s)',
    async (origin) => {
      const { factory, context, bind } = setup();
      // @ts-expect-error Also exercise missing-origin validation for untyped callers.
      await expect(factory.request.loadExperience(context, { origin })).rejects.toThrow(
        'explicit HTTP(S) origin'
      );
      expect(bind).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['/_next/data/build/index.json', '/'],
    ['/_next/data/build/index/index/foo.json', '/index/foo'],
    ['/_next/data/build/de-DE/index.json', '/index'],
    ['/de-DE/foo', '/de-DE/foo'],
  ])('normalizes %s to the visible route %s', async (url, routeKey) => {
    const { factory, context, options } = setup();
    context.req.url = url;
    context.locales = ['en-US', 'de-DE'];
    expect((await factory.request.loadExperience(context, options)).routeKey).toBe(routeKey);
  });

  it('wires active managed preview on data requests without serializing the client', async () => {
    const { context, request, bind } = setup({ 'x-nextjs-data': '1' });
    context.req.url = '/_next/data/build/page.json?preview_session_id=session';
    request.isPreview = true;
    const createClient = vi.fn<NonNullable<PreviewConfig['createClient']>>();
    const factory = bindPagesRouterServerExperiences({
      ...scope,
      delivery: { accessToken: 'test' },
      config: { components: {} },
      origin: 'https://example.com',
      preview: { accessToken: 'preview', createClient },
      request: { experience: async () => ({ experienceId: 'home' }) },
    });
    const result = await factory.request.loadExperience(context);
    expect(result.preview).toEqual({});
    expect(createClient).not.toHaveBeenCalled();
    expect(bind.mock.calls.at(-1)![1].request?.url).toContain('preview_session_id=session');
    expect(bind.mock.calls.at(-1)![1]).not.toHaveProperty('preview');
    expect(bind.mock.calls.at(-1)![1]).not.toHaveProperty('isPreview');
    expect(request.fetchExperience).toHaveBeenCalledExactlyOnceWith(
      { experienceId: 'home' },
      { config: { components: {} } }
    );
    expect(request.fetchExperienceForHandoff).not.toHaveBeenCalled();
  });

  it('composes the raw primary on the same facade before final identity persistence', async () => {
    const { factory, context, headers, request, options, descriptor } = setup();
    const compose = vi.fn(async (facade, primary, receivedContext) => {
      expect(facade).toBe(request);
      expect(primary.plan).toBe(plan);
      expect(receivedContext.requestUrl).toBe('https://example.com/page?q=hello+world');
      expect(receivedContext.headers.get('host')).toBe('example.com');
      expect(receivedContext.cookies.get('ctfl-opt-aid')).toEqual({ value: 'incoming' });
      expect(request.destroy).not.toHaveBeenCalled();
      expect(headers.get('Set-Cookie')).toEqual(['application=kept']);
      request.profile = { id: 'after-composition' };
    });
    const data = await factory.request.loadExperience(context, {
      ...options,
      composeRequest: compose,
    });
    expect(compose).toHaveBeenCalledTimes(1);
    expect(server.bindExperiencesRequest).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ preflight: true })
    );
    expect(request.fetchExperienceForHandoff).toHaveBeenCalledExactlyOnceWith(
      descriptor,
      { ...options.resolveOptions, config: { components: {} } },
      { routeKey: '/page?q=hello+world' }
    );
    // The browser plan is the handoff's, never a sibling.
    expect(data).not.toHaveProperty('plan');
    expect(data).toEqual({
      requestId: expect.any(String),
      routeKey: '/page?q=hello+world',
      experience: { experienceId: 'home' },
      handoff: {
        ...scope,
        cache: { scope: 'private-request' },
        profileId: 'evaluated',
        plan: { ...plan, metadata: {} },
      },
    });
    expect(headers.get('Set-Cookie')).toEqual([
      'application=kept',
      'ctfl-opt-aid=after-composition; Max-Age=31536000; Path=/; SameSite=Lax',
    ]);
    expect(headers.get('Cache-Control')).toBe('private, no-store');
    expect(request.destroy).toHaveBeenCalledTimes(1);
  });

  it('returns only routing inputs for marked speculative requests', async () => {
    const { factory, context, bind, options } = setup({ 'next-router-prefetch': '1' });
    expect(await factory.request.loadExperience(context, options)).toEqual({
      requestId: expect.any(String),
      routeKey: '/page?q=hello+world',
      experience: { experienceId: 'home' },
    });
    expect(bind).not.toHaveBeenCalled();
  });

  it('prepares a page and initial events for every native data request', async () => {
    const { factory, context, request, options } = setup({ 'x-nextjs-data': '1' });
    const experience = { experienceId: 'home' };
    const initialEvents = [{ type: 'track' as const, event: 'Action' }];
    const pagePayload = { properties: { title: 'Data navigation' } };
    const data = await factory.request.loadExperience(context, {
      ...options,
      experience,
      initialEvents,
      pagePayload,
    });
    expect(request.fetchExperienceForHandoff).toHaveBeenCalledExactlyOnceWith(
      {
        ...experience,
        personalization: { events: [...initialEvents, { type: 'page', ...pagePayload }] },
      },
      { ...options.resolveOptions, config: { components: {} } },
      { routeKey: '/page?q=hello+world' }
    );
    expect(request.fetchExperience).not.toHaveBeenCalled();
    expect(data).not.toHaveProperty('plan');
    expect(data.handoff?.plan).toEqual({ ...plan, metadata: {} });
    expect(data.initialPagePayload).toEqual(pagePayload);
    expect(data.handoff).toEqual({
      ...scope,
      cache: { scope: 'private-request' },
      profileId: 'evaluated',
      plan: { ...plan, metadata: {} },
    });
    expect(request.destroy).toHaveBeenCalledTimes(1);
  });

  it('uses ordinary preview snapshots without synthesizing handoffs', async () => {
    const { factory, context, request, options, headers, descriptor } = setup({
      'x-nextjs-data': '1',
    });
    request.isPreview = true;
    const preview = await factory.request.loadExperience(context, options);
    expect(preview.plan).toEqual({ ...plan, metadata: {} });
    expect(preview.handoff).toBeUndefined();
    expect(request.fetchExperience).toHaveBeenCalledExactlyOnceWith(descriptor, {
      ...options.resolveOptions,
      config: { components: {} },
    });
    expect(request.fetchExperienceForHandoff).not.toHaveBeenCalled();
    expect(headers.get('Set-Cookie')).toEqual(['application=kept']);
  });

  it('uses the configured locale and resolves server consent with the native context', async () => {
    const { context, bind } = setup();
    const consent = vi.fn(() => ({ events: true, persistence: true }));
    const mode = vi.fn(() => 'ssr' as const);
    const factory = bindPagesRouterServerExperiences({
      ...scope,
      delivery: { accessToken: 'server-secret' },
      config: { components: {} },
      origin: 'https://example.com',
      locale: 'fr-FR',
      consent: { server: consent },
      request: { experience: { experienceId: 'bound' }, mode },
    });
    await factory.request.loadExperience(context);
    expect(consent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        requestUrl: 'https://example.com/page?q=hello+world',
        routeKey: '/page?q=hello+world',
      })
    );
    expect(mode.mock.calls).toEqual(consent.mock.calls);
    expect(bind.mock.calls.at(-1)?.[1]).toMatchObject({
      preflight: false,
      locale: 'fr-FR',
      consent: { events: true, persistence: true },
    });
  });

  it('preserves explicit page-free intent and converts high-level day expiry at the response boundary', async () => {
    const { factory, context, request, options, headers } = setup({ 'x-nextjs-data': '1' });
    const experience = { experienceId: 'home', personalization: { events: [] } };
    await factory.request.loadExperience(context, {
      ...options,
      experience,
      cookie: { expires: 2.5, secure: true, sameSite: 'strict', path: '/page' },
    });
    expect(request.fetchExperienceForHandoff).toHaveBeenCalledExactlyOnceWith(
      experience,
      { ...options.resolveOptions, config: { components: {} } },
      { routeKey: '/page?q=hello+world' }
    );
    expect(headers.get('Set-Cookie')).toEqual([
      'application=kept',
      'ctfl-opt-aid=final; Max-Age=216000; Path=/page; Secure; SameSite=Strict',
    ]);
  });

  it('propagates thrown preparation and compose errors before cookie publication', async () => {
    const { factory, context, request, options, headers } = setup();
    const error = new TypeError('invalid event schema');
    request.fetchExperienceForHandoff.mockRejectedValue(error);
    await expect(factory.request.loadExperience(context, options)).rejects.toBe(error);
    expect(headers.get('Set-Cookie')).toEqual(['application=kept']);
    request.fetchExperienceForHandoff.mockResolvedValue({
      plan,
      handoff: { ...scope, cache: { scope: 'private-request' }, profileId: 'evaluated' },
    });
    const composeError = new Error('compose failed');
    await expect(
      factory.request.loadExperience(context, {
        ...options,
        composeRequest: () => {
          throw composeError;
        },
      })
    ).rejects.toBe(composeError);
    expect(headers.get('Set-Cookie')).toEqual(['application=kept']);
    expect(request.destroy).toHaveBeenCalledTimes(2);
  });

  it('projects native JSON props before mutating the identity response cookie', async () => {
    const { factory, context, request, options, headers } = setup();
    await expect(
      factory.request.loadExperience(context, {
        ...options,
        metadataKeys: ['server'],
      })
    ).rejects.toThrow('Non-JSON class instance');
    expect(headers.get('Set-Cookie')).toEqual(['application=kept']);
    expect(request.destroy).toHaveBeenCalledTimes(1);
  });
});

it('configures Preview eagerly before native Pages request work', () => {
  const failure = new TypeError('missing Preview transport');
  const consent = vi.fn(() => false);
  const experience = vi.fn(() => ({ experienceId: 'home' }));
  const preview = { accessToken: undefined } as NonNullable<
    Parameters<typeof bindPagesRouterServerExperiences>[0]['preview']
  >;
  const configure = vi.spyOn(server, 'configureServerExperiences').mockImplementationOnce(() => {
    throw failure;
  });
  const bind = vi.spyOn(server, 'bindExperiencesRequest');
  expect(() =>
    bindPagesRouterServerExperiences({
      ...scope,
      delivery: { accessToken: 'delivery' },
      config: { components: {} },
      preview,
      consent: { server: consent },
      request: { experience },
    })
  ).toThrow(failure);
  expect(configure).toHaveBeenCalledWith(expect.objectContaining({ preview }));
  expect(bind).not.toHaveBeenCalled();
  expect(consent).not.toHaveBeenCalled();
  expect(experience).not.toHaveBeenCalled();

  const createClient = vi.fn();
  const validPreview = { accessToken: 'preview', createClient };
  configure.mockReturnValueOnce(scope as ReturnType<typeof server.configureServerExperiences>);
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
    throw new Error('Unexpected request during binding');
  });
  try {
    expect(() =>
      bindPagesRouterServerExperiences({
        ...scope,
        delivery: { accessToken: 'delivery' },
        config: { components: {} },
        preview: validPreview,
        consent: { server: consent },
        request: { experience },
      })
    ).not.toThrow();
    expect(configure).toHaveBeenLastCalledWith(expect.objectContaining({ preview: validPreview }));
    expect(bind).not.toHaveBeenCalled();
    expect(consent).not.toHaveBeenCalled();
    expect(experience).not.toHaveBeenCalled();
    expect(createClient).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});
