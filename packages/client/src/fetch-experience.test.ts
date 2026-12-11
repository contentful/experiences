import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  ContentfulViewDeliveryClient,
  ContentfulViewDelivery,
} from '@contentful/experience-delivery';
import { ExperienceFetchError } from './errors.js';
import { fetchExperience, type PersonalizationOptions } from './fetch-experience.js';

const {
  mockGet,
  mockGetWithOverrides,
  mockResolveByNodeId,
  mockResolveByNodeIdWithOverrides,
  mockResolveByPath,
  mockResolveByPathWithOverrides,
  mockPreviewDestination,
  mockPayload,
  mockDestinationExperience,
  mockPlan,
  mockSourceMap,
} = vi.hoisted(() => {
  const mockPayload = {
    sys: { id: 'exp-1' },
    nodes: [{ sys: { urn: 'urn:ctfl:component:hero' }, content: {}, design: {}, slots: {} }],
    errors: [],
  };

  const mockDestinationExperience = {
    sys: { id: 'exp-2' },
    nodes: [{ sys: { urn: 'urn:ctfl:component:hero' }, content: {}, design: {}, slots: {} }],
    errors: [],
  };

  const mockPlan = {
    nodes: [],
  };

  const mockSourceMap = {
    version: 1,
    variants: [],
    spaces: ['space-1'],
    environments: ['master'],
    locales: ['en-US'],
    entries: [{ entry: 'ref' }],
    assets: [],
    layers: [],
    dataAssemblies: [],
    nodes: { 'node-1': { field: 'title' } },
  };

  const mockGet = vi.fn().mockResolvedValue(mockPayload);
  const mockGetWithOverrides = vi
    .fn()
    .mockResolvedValue({ ...mockPayload, extensions: { sourceMap: mockSourceMap } });
  const mockResolveByNodeId = vi
    .fn()
    .mockResolvedValue({ experiences: [{ path: '/', experience: mockDestinationExperience }] });
  const mockResolveByNodeIdWithOverrides = vi
    .fn()
    .mockResolvedValue({ experiences: [{ path: '/', experience: mockDestinationExperience }] });
  const mockResolveByPath = vi
    .fn()
    .mockResolvedValue({ experiences: [{ path: '/', experience: mockDestinationExperience }] });
  const mockResolveByPathWithOverrides = vi
    .fn()
    .mockResolvedValue({ experiences: [{ path: '/', experience: mockDestinationExperience }] });

  // `client.destination.preview.*`, kept apart from the unscoped mocks so each
  // test can assert which of the two sub-clients a call reached.
  const mockPreviewDestination = {
    resolveByNodeId: vi
      .fn()
      .mockResolvedValue({ experiences: [{ path: '/', experience: mockDestinationExperience }] }),
    resolveByNodeIdWithOverrides: vi
      .fn()
      .mockResolvedValue({ experiences: [{ path: '/', experience: mockDestinationExperience }] }),
    resolveByPath: vi
      .fn()
      .mockResolvedValue({ experiences: [{ path: '/', experience: mockDestinationExperience }] }),
    resolveByPathWithOverrides: vi
      .fn()
      .mockResolvedValue({ experiences: [{ path: '/', experience: mockDestinationExperience }] }),
  };

  return {
    mockGet,
    mockGetWithOverrides,
    mockResolveByNodeId,
    mockResolveByNodeIdWithOverrides,
    mockResolveByPath,
    mockResolveByPathWithOverrides,
    mockPreviewDestination,
    mockPayload,
    mockDestinationExperience,
    mockPlan,
    mockSourceMap,
  };
});

vi.mock('@contentful/experiences-sdk-core', () => ({
  resolveExperience: vi.fn().mockResolvedValue(mockPlan),
  createDebugLogger: vi.fn(() => ({
    log: vi.fn(),
    lazy: vi.fn(),
    time: (_label: string, fn: () => Promise<unknown>) => fn(),
    enabled: false,
  })),
}));

vi.mock('@contentful/experience-delivery', () => {
  class NotFoundError extends Error {}
  return {
    ContentfulViewDeliveryClient: vi.fn().mockImplementation(() => ({
      experience: {
        get: mockGet,
        getWithOverrides: mockGetWithOverrides,
      },
      destination: {
        resolveByNodeId: mockResolveByNodeId,
        resolveByNodeIdWithOverrides: mockResolveByNodeIdWithOverrides,
        resolveByPath: mockResolveByPath,
        resolveByPathWithOverrides: mockResolveByPathWithOverrides,
        preview: mockPreviewDestination,
      },
    })),
    // Real package exposes `NotFoundError` under the `ContentfulViewDelivery`
    // namespace export, not top-level — mirror that shape here.
    ContentfulViewDelivery: { NotFoundError },
  };
});

const experienceOptions = {
  spaceId: 'space-1',
  environmentId: 'master',
  experienceId: 'exp-1',
};

const resolveOptions = {
  config: { components: {} },
};

const personalization = {
  profileId: 'profile-1',
  events: [
    {
      type: 'page',
      channel: 'server',
      context: { library: { name: 'test', version: '1.0.0' }, campaign: {}, locale: 'en-US' },
      messageId: 'page-message-1',
      timestamp: '2026-10-09T00:00:00.000Z',
      originalTimestamp: '2026-10-09T00:00:00.000Z',
      sentAt: '2026-10-09T00:00:00.000Z',
      properties: { path: '/', query: {}, referrer: '', search: '', url: '/', title: 'Home' },
    },
  ],
} satisfies PersonalizationOptions;

describe('fetchExperience', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockResolvedValue(mockPayload);
    mockGetWithOverrides.mockResolvedValue({
      ...mockPayload,
      extensions: { sourceMap: mockSourceMap },
    });
  });

  describe('inline credentials', () => {
    it('constructs client without baseUrl when host is not provided', async () => {
      await fetchExperience(experienceOptions, { accessToken: 'token-123' }, resolveOptions);

      expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
        expect.objectContaining({ token: 'token-123', baseUrl: undefined })
      );
    });

    it('constructs client with provided host', async () => {
      await fetchExperience(
        experienceOptions,
        { accessToken: 'token-123', host: 'https://preview.xdn.contentful.com' },
        resolveOptions
      );

      expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
        expect.objectContaining({
          token: 'token-123',
          baseUrl: 'https://preview.xdn.contentful.com',
        })
      );
    });

    it('calls experience.get with spaceId, environmentId, experienceId, locale', async () => {
      await fetchExperience(
        { ...experienceOptions, locale: 'en-US' },
        { accessToken: 'token-123' },
        resolveOptions
      );

      expect(mockGet).toHaveBeenCalledWith('exp-1', { locale: 'en-US' });
    });
  });

  describe('pre-created client', () => {
    it('uses provided client directly without constructing a new one', async () => {
      const client = new ContentfulViewDeliveryClient({
        token: 'token-123',
        spaceId: 'space-1',
        environmentId: 'master',
      });
      vi.mocked(ContentfulViewDeliveryClient).mockClear();

      await fetchExperience(experienceOptions, { client }, resolveOptions);

      expect(ContentfulViewDeliveryClient).not.toHaveBeenCalled();
      expect(mockGet).toHaveBeenCalledWith('exp-1', { locale: undefined });
    });

    it('ignores the preview flag when a pre-made client is provided', async () => {
      const client = new ContentfulViewDeliveryClient({
        token: 'token-123',
        spaceId: 'space-1',
        environmentId: 'master',
      });
      vi.mocked(ContentfulViewDeliveryClient).mockClear();

      await fetchExperience(experienceOptions, { client, preview: true }, resolveOptions);

      expect(ContentfulViewDeliveryClient).not.toHaveBeenCalled();
    });
  });

  describe('preview toggle', () => {
    it('uses accessToken and default host when preview is unset', async () => {
      await fetchExperience(
        experienceOptions,
        { accessToken: 'delivery-token', previewToken: 'preview-token' },
        resolveOptions
      );

      expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
        expect.objectContaining({ token: 'delivery-token', baseUrl: undefined })
      );
    });

    it('uses accessToken and default host when preview is explicitly false', async () => {
      await fetchExperience(
        experienceOptions,
        {
          accessToken: 'delivery-token',
          previewToken: 'preview-token',
          preview: false,
        },
        resolveOptions
      );

      expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
        expect.objectContaining({ token: 'delivery-token', baseUrl: undefined })
      );
    });

    it('uses previewToken and the preview host when preview is true', async () => {
      await fetchExperience(
        experienceOptions,
        {
          accessToken: 'delivery-token',
          previewToken: 'preview-token',
          preview: true,
        },
        resolveOptions
      );

      expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
        expect.objectContaining({
          token: 'preview-token',
          baseUrl: 'https://preview.xdn.contentful.com',
        })
      );
    });

    it('throws when preview is true but previewToken is missing', async () => {
      await expect(
        fetchExperience(
          experienceOptions,
          { accessToken: 'delivery-token', preview: true },
          resolveOptions
        )
      ).rejects.toThrow(
        'fetchExperience() called with preview: true but no previewToken was provided'
      );
    });

    it('uses an explicit custom host with the preview token when preview is true', async () => {
      await fetchExperience(
        experienceOptions,
        {
          accessToken: 'delivery-token',
          previewToken: 'preview-token',
          preview: true,
          host: 'https://preview-staging.example.com',
        },
        resolveOptions
      );

      expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
        expect.objectContaining({
          token: 'preview-token',
          baseUrl: 'https://preview-staging.example.com',
        })
      );
    });

    it('uses an explicit custom host with the delivery token when preview is unset', async () => {
      await fetchExperience(
        experienceOptions,
        {
          accessToken: 'delivery-token',
          host: 'https://delivery-staging.example.com',
        },
        resolveOptions
      );

      expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
        expect.objectContaining({
          token: 'delivery-token',
          baseUrl: 'https://delivery-staging.example.com',
        })
      );
    });
  });

  describe('return value', () => {
    it('passes empty-nodes payloads through to the resolver', async () => {
      const emptyPayload = { ...mockPayload, nodes: [] };
      mockGet.mockResolvedValue(emptyPayload);
      const { resolveExperience } = await import('@contentful/experiences-sdk-core');

      const result = await fetchExperience(
        experienceOptions,
        { accessToken: 'token-123' },
        resolveOptions
      );

      expect(resolveExperience).toHaveBeenCalledWith(
        emptyPayload,
        resolveOptions.config,
        expect.anything()
      );
      expect(result).toEqual(mockPlan);
    });

    it('forwards flattened metadata + debug to resolveExperience', async () => {
      const { resolveExperience } = await import('@contentful/experiences-sdk-core');

      await fetchExperience(
        experienceOptions,
        { accessToken: 'token-123' },
        { config: resolveOptions.config, metadata: { slug: 'home' }, debug: true }
      );

      expect(resolveExperience).toHaveBeenCalledWith(mockPayload, resolveOptions.config, {
        metadata: { slug: 'home' },
        debug: true,
      });
    });

    it('returns resolved PortableRenderPlan on success', async () => {
      const result = await fetchExperience(
        experienceOptions,
        { accessToken: 'token-123' },
        resolveOptions
      );

      expect(result).toEqual(mockPlan);
    });

    it('propagates NotFoundError from the delivery client to the caller undisturbed', async () => {
      // Uses the mocked module's own `ContentfulViewDelivery.NotFoundError`
      // (imported above from '@contentful/experience-delivery', which
      // `vi.mock` redirects to the same class) — not a local look-alike — so
      // the `instanceof` check in `fetch-experience.ts` is exercised against
      // the real reference it checks against, not a class that merely has
      // the same name.
      const notFound = new ContentfulViewDelivery.NotFoundError('experience not found');
      mockGet.mockRejectedValue(notFound);

      const rejection: unknown = await fetchExperience(
        experienceOptions,
        { accessToken: 'token-123' },
        resolveOptions
      ).catch((e) => e);

      expect(rejection).toBe(notFound);
    });

    it('wraps a non-NotFoundError fetch failure in ExperienceFetchError', async () => {
      const networkError = new Error('fetch failed: ECONNRESET');
      mockGet.mockRejectedValue(networkError);

      const rejection: unknown = await fetchExperience(
        experienceOptions,
        { accessToken: 'token-123' },
        resolveOptions
      ).catch((e) => e);

      expect(rejection).toBeInstanceOf(ExperienceFetchError);
      const error = rejection as ExperienceFetchError;
      expect(error.cause).toBe(networkError);
      expect(error.spaceId).toBe('space-1');
      expect(error.environmentId).toBe('master');
      expect(error.experienceId).toBe('exp-1');
      expect(error.message).toContain('ECONNRESET');
    });
  });
});

describe('fetchExperience — source map', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockResolvedValue(mockPayload);
    mockGetWithOverrides.mockResolvedValue({
      ...mockPayload,
      extensions: { sourceMap: mockSourceMap },
    });
  });

  it('uses the plain GET and requests no source map by default', async () => {
    await fetchExperience(experienceOptions, { accessToken: 'token-123' }, resolveOptions);

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGetWithOverrides).not.toHaveBeenCalled();
  });

  it.each([{}, { sourceMap: undefined }])(
    'uses the plain GET when no extension value is defined',
    async (extensions) => {
      await fetchExperience(
        { ...experienceOptions, extensions },
        { accessToken: 'token-123' },
        resolveOptions
      );

      expect(mockGet).toHaveBeenCalledTimes(1);
      expect(mockGetWithOverrides).not.toHaveBeenCalled();
    }
  );

  it('routes to getWithOverrides with the sourceMap extension when asked', async () => {
    await fetchExperience(
      { ...experienceOptions, locale: 'en-US', extensions: { sourceMap: {} } },
      { accessToken: 'token-123' },
      resolveOptions
    );

    expect(mockGet).not.toHaveBeenCalled();
    expect(mockGetWithOverrides).toHaveBeenCalledWith('exp-1', {
      locale: 'en-US',
      extensions: { sourceMap: {} },
    });
  });

  it('hands the resolver the response with its source map, for the payload fallback', async () => {
    const { resolveExperience } = await import('@contentful/experiences-sdk-core');

    await fetchExperience(
      { ...experienceOptions, extensions: { sourceMap: {} } },
      { accessToken: 'token-123' },
      resolveOptions
    );

    const [payloadArg, , optionsArg] = vi.mocked(resolveExperience).mock.calls[0]!;
    expect(payloadArg.extensions?.sourceMap).toBe(mockSourceMap);
    expect(optionsArg).not.toHaveProperty('sourceMap');
  });

  it('hands the resolver the experience payload, with the source map routed separately', async () => {
    const { resolveExperience } = await import('@contentful/experiences-sdk-core');

    await fetchExperience(
      { ...experienceOptions, extensions: { sourceMap: {} } },
      { accessToken: 'token-123' },
      resolveOptions
    );

    const [payloadArg] = vi.mocked(resolveExperience).mock.calls[0]!;
    expect(payloadArg.nodes).toEqual(mockPayload.nodes);
  });
});

describe('fetchExperience — personalization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockResolvedValue(mockPayload);
    mockGetWithOverrides.mockResolvedValue(mockPayload);
  });

  it('rejects invalid personalization with a TypeError before calling Delivery', async () => {
    const rejection: unknown = await fetchExperience(
      {
        ...experienceOptions,
        personalization: { profileId: 123 } as unknown as PersonalizationOptions,
      },
      { accessToken: 'token-123' },
      resolveOptions
    ).catch((error) => error);

    expect(rejection).toBeInstanceOf(TypeError);
    expect(rejection).toMatchObject({
      message: 'Invalid Experience personalization options',
      cause: expect.anything(),
    });
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockGetWithOverrides).not.toHaveBeenCalled();
  });

  it('wraps a personalized Delivery failure in ExperienceFetchError with its cause', async () => {
    const networkError = new Error('fetch failed: ECONNRESET');
    mockGetWithOverrides.mockRejectedValueOnce(networkError);

    const rejection: unknown = await fetchExperience(
      { ...experienceOptions, personalization },
      { accessToken: 'token-123' },
      resolveOptions
    ).catch((error) => error);

    expect(rejection).toBeInstanceOf(ExperienceFetchError);
    expect((rejection as ExperienceFetchError).cause).toBe(networkError);
  });

  it('preserves NotFoundError from a personalized Delivery request', async () => {
    const notFound = new ContentfulViewDelivery.NotFoundError('experience not found');
    mockGetWithOverrides.mockRejectedValueOnce(notFound);

    const rejection: unknown = await fetchExperience(
      { ...experienceOptions, personalization },
      { accessToken: 'token-123' },
      resolveOptions
    ).catch((error) => error);

    expect(rejection).toBe(notFound);
  });

  it('routes personalization through POST and preserves supported event context', async () => {
    // Canonical page-event validation retains consent and page metadata, not screen metadata.
    const page = { path: '/', query: {}, referrer: '', search: '', url: '/' };
    const input = {
      ...personalization,
      events: personalization.events.map((event) => ({
        ...event,
        context: {
          ...event.context,
          gdpr: { isConsentGiven: true },
          screen: { name: 'Home' },
          page: { ...page, title: 'Home' },
        },
      })),
    };
    const expected = {
      ...personalization,
      events: personalization.events.map((event) => ({
        ...event,
        context: {
          ...event.context,
          gdpr: { isConsentGiven: true },
          page: { ...page, title: 'Home' },
        },
      })),
    };
    await fetchExperience(
      { ...experienceOptions, locale: 'en-US', personalization: input },
      { accessToken: 'token-123' },
      resolveOptions
    );

    expect(mockGet).not.toHaveBeenCalled();
    expect(mockGetWithOverrides).toHaveBeenCalledWith('exp-1', {
      locale: 'en-US',
      extensions: { personalization: expected },
    });
  });

  it('forwards personalization and source-map extensions together', async () => {
    await fetchExperience(
      { ...experienceOptions, personalization, extensions: { sourceMap: {} } },
      { accessToken: 'token-123' },
      resolveOptions
    );

    expect(mockGetWithOverrides).toHaveBeenCalledWith('exp-1', {
      locale: undefined,
      extensions: {
        personalization,
        sourceMap: {},
      },
    });
  });
});

describe('fetchExperience — destinationId + nodeId', () => {
  const destinationOptions = {
    spaceId: 'space-1',
    destinationId: 'dest-1',
    nodeId: 'node-1',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveByNodeId.mockResolvedValue({
      experiences: [{ path: '/', experience: mockDestinationExperience }],
    });
  });

  it('calls client.destination.resolveByNodeId with spaceId, destinationId, nodeId', async () => {
    await fetchExperience(destinationOptions, { accessToken: 'token-123' }, resolveOptions);

    expect(mockResolveByNodeId).toHaveBeenCalledWith('dest-1', 'node-1');
  });

  it('resolves the first hydrated experience through resolveExperience and returns the plan', async () => {
    const { resolveExperience } = await import('@contentful/experiences-sdk-core');

    const result = await fetchExperience(
      destinationOptions,
      { accessToken: 'token-123' },
      resolveOptions
    );

    expect(resolveExperience).toHaveBeenCalledWith(
      mockDestinationExperience,
      resolveOptions.config,
      expect.anything()
    );
    expect(result).toEqual(mockPlan);
  });

  it('returns a redirect as a discriminated result, not a thrown error', async () => {
    mockResolveByNodeId.mockResolvedValue({ redirect: { path: '/new-path' } });
    const { resolveExperience } = await import('@contentful/experiences-sdk-core');

    const result = await fetchExperience(
      destinationOptions,
      { accessToken: 'token-123' },
      resolveOptions
    );

    expect(result).toEqual({ redirect: { path: '/new-path' } });
    expect(resolveExperience).not.toHaveBeenCalled();
  });

  it('propagates NotFoundError from the delivery client to the caller undisturbed', async () => {
    const notFound = new ContentfulViewDelivery.NotFoundError('destination not found');
    mockResolveByNodeId.mockRejectedValue(notFound);

    const rejection: unknown = await fetchExperience(
      destinationOptions,
      { accessToken: 'token-123' },
      resolveOptions
    ).catch((e) => e);

    expect(rejection).toBe(notFound);
  });

  it('wraps a non-NotFoundError resolution failure in ExperienceFetchError', async () => {
    const networkError = new Error('fetch failed: ECONNRESET');
    mockResolveByNodeId.mockRejectedValue(networkError);

    const rejection: unknown = await fetchExperience(
      destinationOptions,
      { accessToken: 'token-123' },
      resolveOptions
    ).catch((e) => e);

    expect(rejection).toBeInstanceOf(ExperienceFetchError);
    const error = rejection as ExperienceFetchError;
    expect(error.cause).toBe(networkError);
    expect(error.spaceId).toBe('space-1');
    expect(error.environmentId).toBeUndefined();
    expect(error.message).toContain('ECONNRESET');
  });

  it('throws ExperienceFetchError when the response has zero experiences and no redirect', async () => {
    mockResolveByNodeId.mockResolvedValue({ experiences: [] });

    const rejection: unknown = await fetchExperience(
      destinationOptions,
      { accessToken: 'token-123' },
      resolveOptions
    ).catch((e) => e);

    expect(rejection).toBeInstanceOf(ExperienceFetchError);
    expect((rejection as ExperienceFetchError).message).toContain('zero Experiences');
  });

  it('uses destination.preview.resolveByNodeId, the preview token and the preview host when preview is true', async () => {
    await fetchExperience(
      destinationOptions,
      { accessToken: 'delivery-token', previewToken: 'preview-token', preview: true },
      resolveOptions
    );

    expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
      expect.objectContaining({
        token: 'preview-token',
        baseUrl: 'https://preview.xdn.contentful.com',
        spaceId: 'space-1',
      })
    );
    expect(mockPreviewDestination.resolveByNodeId).toHaveBeenCalledWith('dest-1', 'node-1');
    expect(mockResolveByNodeId).not.toHaveBeenCalled();
  });

  it('requires a previewToken for a preview destination fetch with inline credentials', async () => {
    await expect(
      fetchExperience(
        destinationOptions,
        { accessToken: 'delivery-token', preview: true },
        resolveOptions
      )
    ).rejects.toThrow('previewToken');
    expect(mockPreviewDestination.resolveByNodeId).not.toHaveBeenCalled();
  });

  it('reads the given environmentId with inline credentials and preview: true (node id)', async () => {
    await fetchExperience(
      { ...destinationOptions, environmentId: 'staging' },
      { accessToken: 'delivery-token', previewToken: 'preview-token', preview: true },
      resolveOptions
    );

    expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'preview-token', environmentId: 'staging' })
    );
    expect(mockPreviewDestination.resolveByNodeId).toHaveBeenCalled();
  });

  it('defaults to master when preview is true and no environmentId is given (node id)', async () => {
    await fetchExperience(
      destinationOptions,
      { accessToken: 'delivery-token', previewToken: 'preview-token', preview: true },
      resolveOptions
    );

    expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
      expect.objectContaining({ environmentId: 'master' })
    );
  });

  it('throws when environmentId is set without preview: true (node id)', async () => {
    await expect(
      fetchExperience(
        { ...destinationOptions, environmentId: 'staging' },
        { accessToken: 'delivery-token', previewToken: 'preview-token' },
        resolveOptions
      )
    ).rejects.toThrow('environmentId but not preview: true');
    expect(mockResolveByNodeId).not.toHaveBeenCalled();
  });

  it('throws when environmentId is combined with a caller-supplied client (node id)', async () => {
    const client = new ContentfulViewDeliveryClient({
      token: 'preview-token',
      spaceId: 'space-1',
      environmentId: 'master',
    });

    await expect(
      fetchExperience(
        { ...destinationOptions, environmentId: 'staging' },
        { client, preview: true },
        resolveOptions
      )
    ).rejects.toThrow('environmentId and a pre-made client');
    expect(mockPreviewDestination.resolveByNodeId).not.toHaveBeenCalled();
  });

  it('uses destination.preview.resolveByNodeId for a caller-supplied client when preview is true', async () => {
    const client = new ContentfulViewDeliveryClient({
      token: 'preview-token',
      spaceId: 'space-1',
      environmentId: 'staging',
    });
    vi.mocked(ContentfulViewDeliveryClient).mockClear();

    await fetchExperience(destinationOptions, { client, preview: true }, resolveOptions);

    expect(mockPreviewDestination.resolveByNodeId).toHaveBeenCalledWith('dest-1', 'node-1');
    expect(mockResolveByNodeId).not.toHaveBeenCalled();
    expect(ContentfulViewDeliveryClient).not.toHaveBeenCalled();
  });

  it('keeps the unscoped destination.resolveByNodeId for a caller-supplied client without preview', async () => {
    const client = new ContentfulViewDeliveryClient({
      token: 'token-123',
      spaceId: 'space-1',
      environmentId: 'master',
    });

    await fetchExperience(destinationOptions, { client }, resolveOptions);

    expect(mockResolveByNodeId).toHaveBeenCalledWith('dest-1', 'node-1');
    expect(mockPreviewDestination.resolveByNodeId).not.toHaveBeenCalled();
  });

  it('keeps the unscoped destination.resolveByNodeId when preview is false', async () => {
    await fetchExperience(
      destinationOptions,
      { accessToken: 'delivery-token', previewToken: 'preview-token', preview: false },
      resolveOptions
    );

    expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'delivery-token', baseUrl: undefined })
    );
    expect(mockResolveByNodeId).toHaveBeenCalledWith('dest-1', 'node-1');
    expect(mockPreviewDestination.resolveByNodeId).not.toHaveBeenCalled();
  });

  it('points at the preview host in the error when a preview node fetch fails', async () => {
    const client = new ContentfulViewDeliveryClient({
      token: 'token-123',
      spaceId: 'space-1',
      environmentId: 'master',
    });
    mockPreviewDestination.resolveByNodeId.mockRejectedValueOnce(new Error('403 Forbidden'));

    const rejection: unknown = await fetchExperience(
      destinationOptions,
      { client, preview: true },
      resolveOptions
    ).catch((e) => e);

    expect(rejection).toBeInstanceOf(ExperienceFetchError);
    expect((rejection as ExperienceFetchError).message).toContain('403 Forbidden');
    expect((rejection as ExperienceFetchError).message).toContain(
      'built for the preview host with a preview token'
    );
  });

  it('does not mention the preview host in a delivery node fetch error', async () => {
    mockResolveByNodeId.mockRejectedValueOnce(new Error('503 Service Unavailable'));

    const rejection: unknown = await fetchExperience(
      destinationOptions,
      { accessToken: 'delivery-token' },
      resolveOptions
    ).catch((e) => e);

    expect(rejection).toBeInstanceOf(ExperienceFetchError);
    expect((rejection as ExperienceFetchError).message).not.toContain('preview host');
  });

  it('rejects extensions on destination-shaped options at compile time', () => {
    // @ts-expect-error — extensions is not a member of ByDestinationNodeIdExperienceOptions,
    // and TS cannot fall back to ByIdExperienceOptions here because destinationOptions'
    // required destinationId/nodeId aren't part of that member either — a real compile error.
    void fetchExperience(
      { ...destinationOptions, extensions: { sourceMap: {} } },
      { accessToken: 'token-123' },
      resolveOptions
    );
  });

  it('rejects mixing experienceId with destinationId at compile time', () => {
    // @ts-expect-error — experienceId and destinationId/nodeId belong to different
    // members of the ExperienceOptions union; no combination of extra keys satisfies both.
    void fetchExperience(
      { ...destinationOptions, experienceId: 'exp-1' },
      { accessToken: 'token-123' },
      resolveOptions
    );
  });
});

describe('fetchExperience — destinationId + path', () => {
  const destinationOptions = {
    spaceId: 'space-1',
    destinationId: 'dest-1',
    path: '/products',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveByPath.mockResolvedValue({
      experiences: [{ path: '/products', experience: mockDestinationExperience }],
    });
  });

  it('calls client.destination.resolveByPath with spaceId, destinationId, { path }', async () => {
    await fetchExperience(destinationOptions, { accessToken: 'token-123' }, resolveOptions);

    expect(mockResolveByPath).toHaveBeenCalledWith('dest-1', { path: '/products' });
  });

  it('resolves the first hydrated experience through resolveExperience and returns the plan', async () => {
    const { resolveExperience } = await import('@contentful/experiences-sdk-core');

    const result = await fetchExperience(
      destinationOptions,
      { accessToken: 'token-123' },
      resolveOptions
    );

    expect(resolveExperience).toHaveBeenCalledWith(
      mockDestinationExperience,
      resolveOptions.config,
      expect.anything()
    );
    expect(result).toEqual(mockPlan);
  });

  it('returns a redirect as a discriminated result, not a thrown error', async () => {
    mockResolveByPath.mockResolvedValue({ redirect: { path: '/canonical-path' } });
    const { resolveExperience } = await import('@contentful/experiences-sdk-core');

    const result = await fetchExperience(
      destinationOptions,
      { accessToken: 'token-123' },
      resolveOptions
    );

    expect(result).toEqual({ redirect: { path: '/canonical-path' } });
    expect(resolveExperience).not.toHaveBeenCalled();
  });

  it('propagates NotFoundError from the delivery client to the caller undisturbed', async () => {
    const notFound = new ContentfulViewDelivery.NotFoundError('destination not found');
    mockResolveByPath.mockRejectedValue(notFound);

    const rejection: unknown = await fetchExperience(
      destinationOptions,
      { accessToken: 'token-123' },
      resolveOptions
    ).catch((e) => e);

    expect(rejection).toBe(notFound);
  });

  it('wraps a non-NotFoundError resolution failure in ExperienceFetchError', async () => {
    const networkError = new Error('fetch failed: ECONNRESET');
    mockResolveByPath.mockRejectedValue(networkError);

    const rejection: unknown = await fetchExperience(
      destinationOptions,
      { accessToken: 'token-123' },
      resolveOptions
    ).catch((e) => e);

    expect(rejection).toBeInstanceOf(ExperienceFetchError);
    const error = rejection as ExperienceFetchError;
    expect(error.cause).toBe(networkError);
    expect(error.spaceId).toBe('space-1');
    expect(error.environmentId).toBeUndefined();
    expect(error.message).toContain('ECONNRESET');
  });

  it('throws ExperienceFetchError when the response has zero experiences and no redirect', async () => {
    mockResolveByPath.mockResolvedValue({ experiences: [] });

    const rejection: unknown = await fetchExperience(
      destinationOptions,
      { accessToken: 'token-123' },
      resolveOptions
    ).catch((e) => e);

    expect(rejection).toBeInstanceOf(ExperienceFetchError);
    expect((rejection as ExperienceFetchError).message).toContain('zero Experiences');
  });

  it('uses destination.preview.resolveByPath, the preview token and the preview host when preview is true', async () => {
    await fetchExperience(
      destinationOptions,
      { accessToken: 'delivery-token', previewToken: 'preview-token', preview: true },
      resolveOptions
    );

    expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
      expect.objectContaining({
        token: 'preview-token',
        baseUrl: 'https://preview.xdn.contentful.com',
        spaceId: 'space-1',
      })
    );
    expect(mockPreviewDestination.resolveByPath).toHaveBeenCalledWith('dest-1', {
      path: '/products',
    });
    expect(mockResolveByPath).not.toHaveBeenCalled();
  });

  it('reads the given environmentId with inline credentials and preview: true (path)', async () => {
    await fetchExperience(
      { ...destinationOptions, environmentId: 'staging' },
      { accessToken: 'delivery-token', previewToken: 'preview-token', preview: true },
      resolveOptions
    );

    expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'preview-token', environmentId: 'staging' })
    );
    expect(mockPreviewDestination.resolveByPath).toHaveBeenCalled();
  });

  it('defaults to master when preview is true and no environmentId is given (path)', async () => {
    await fetchExperience(
      destinationOptions,
      { accessToken: 'delivery-token', previewToken: 'preview-token', preview: true },
      resolveOptions
    );

    expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
      expect.objectContaining({ environmentId: 'master' })
    );
  });

  it('throws when environmentId is set without preview: true (path)', async () => {
    await expect(
      fetchExperience(
        { ...destinationOptions, environmentId: 'staging' },
        { accessToken: 'delivery-token', previewToken: 'preview-token' },
        resolveOptions
      )
    ).rejects.toThrow('environmentId but not preview: true');
    expect(mockResolveByPath).not.toHaveBeenCalled();
  });

  it('throws when environmentId is combined with a caller-supplied client (path)', async () => {
    const client = new ContentfulViewDeliveryClient({
      token: 'preview-token',
      spaceId: 'space-1',
      environmentId: 'master',
    });

    await expect(
      fetchExperience(
        { ...destinationOptions, environmentId: 'staging' },
        { client, preview: true },
        resolveOptions
      )
    ).rejects.toThrow('environmentId and a pre-made client');
    expect(mockPreviewDestination.resolveByPath).not.toHaveBeenCalled();
  });

  it('uses destination.preview.resolveByPath for a caller-supplied client when preview is true', async () => {
    const client = new ContentfulViewDeliveryClient({
      token: 'preview-token',
      spaceId: 'space-1',
      environmentId: 'staging',
    });

    await fetchExperience(destinationOptions, { client, preview: true }, resolveOptions);

    expect(mockPreviewDestination.resolveByPath).toHaveBeenCalledWith('dest-1', {
      path: '/products',
    });
    expect(mockResolveByPath).not.toHaveBeenCalled();
  });

  it('keeps the unscoped destination.resolveByPath for a caller-supplied client without preview', async () => {
    const client = new ContentfulViewDeliveryClient({
      token: 'token-123',
      spaceId: 'space-1',
      environmentId: 'master',
    });

    await fetchExperience(destinationOptions, { client }, resolveOptions);

    expect(mockResolveByPath).toHaveBeenCalledWith('dest-1', { path: '/products' });
    expect(mockPreviewDestination.resolveByPath).not.toHaveBeenCalled();
  });

  it('points at the preview host in the error when a preview path fetch fails', async () => {
    const client = new ContentfulViewDeliveryClient({
      token: 'token-123',
      spaceId: 'space-1',
      environmentId: 'master',
    });
    mockPreviewDestination.resolveByPath.mockRejectedValueOnce(new Error('403 Forbidden'));

    const rejection: unknown = await fetchExperience(
      destinationOptions,
      { client, preview: true },
      resolveOptions
    ).catch((e) => e);

    expect(rejection).toBeInstanceOf(ExperienceFetchError);
    expect((rejection as ExperienceFetchError).message).toContain(
      'built for the preview host with a preview token'
    );
  });

  it('rejects extensions on destination-shaped options at compile time', () => {
    // @ts-expect-error — extensions is not a member of ByDestinationPathExperienceOptions,
    // and TS cannot fall back to ByIdExperienceOptions here because destinationOptions'
    // required destinationId/path aren't part of that member either — a real compile error.
    void fetchExperience(
      { ...destinationOptions, extensions: { sourceMap: {} } },
      { accessToken: 'token-123' },
      resolveOptions
    );
  });

  it('rejects mixing experienceId with destinationId at compile time', () => {
    // @ts-expect-error — experienceId and destinationId/path belong to different
    // members of the ExperienceOptions union; no combination of extra keys satisfies both.
    void fetchExperience(
      { ...destinationOptions, experienceId: 'exp-1' },
      { accessToken: 'token-123' },
      resolveOptions
    );
  });
});

describe('fetchExperience — destination personalization', () => {
  const nodeOptions = { spaceId: 'space-1', destinationId: 'dest-1', nodeId: 'node-1' };
  const pathOptions = { spaceId: 'space-1', destinationId: 'dest-1', path: '/products' };
  const destinationResponse = {
    experiences: [{ path: '/', experience: mockDestinationExperience }],
  };
  // The Destinations API takes the by-id shape: `query` stays a Record.
  const pageEvent = {
    type: 'page',
    channel: 'server',
    context: { library: { name: 'test', version: '1.0.0' }, campaign: {}, locale: 'en-US' },
    messageId: 'page-message-1',
    timestamp: '2026-10-09T00:00:00.000Z',
    originalTimestamp: '2026-10-09T00:00:00.000Z',
    sentAt: '2026-10-09T00:00:00.000Z',
    properties: {
      path: '/',
      query: { utm: ['a', 'b'], q: 'x y' },
      referrer: '',
      search: '',
      url: '/',
      title: 'Home',
    },
  } as const satisfies NonNullable<PersonalizationOptions['events']>[number];
  const destinationPersonalization: PersonalizationOptions = {
    profileId: 'profile-1',
    events: [pageEvent],
  };
  const expectedExtensions = { personalization: destinationPersonalization };

  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveByNodeId.mockResolvedValue(destinationResponse);
    mockResolveByNodeIdWithOverrides.mockResolvedValue(destinationResponse);
    mockResolveByPath.mockResolvedValue(destinationResponse);
    mockResolveByPathWithOverrides.mockResolvedValue(destinationResponse);
  });

  it('keeps the cacheable GET for node id when personalization is not set', async () => {
    await fetchExperience(nodeOptions, { accessToken: 'token-123' }, resolveOptions);

    expect(mockResolveByNodeId).toHaveBeenCalledWith('dest-1', 'node-1');
    expect(mockResolveByNodeIdWithOverrides).not.toHaveBeenCalled();
  });

  it('routes node id to resolveByNodeIdWithOverrides with the personalization extension', async () => {
    await fetchExperience(
      { ...nodeOptions, personalization: destinationPersonalization },
      { accessToken: 'token-123' },
      resolveOptions
    );

    expect(mockResolveByNodeId).not.toHaveBeenCalled();
    expect(mockResolveByNodeIdWithOverrides).toHaveBeenCalledWith('dest-1', 'node-1', {
      extensions: expectedExtensions,
    });
  });

  it('sends only path when personalization is not set on a path fetch', async () => {
    await fetchExperience(pathOptions, { accessToken: 'token-123' }, resolveOptions);

    expect(mockResolveByPath).toHaveBeenCalledWith('dest-1', { path: '/products' });
    expect(mockResolveByPathWithOverrides).not.toHaveBeenCalled();
  });

  it('passes the personalization extension to resolveByPathWithOverrides', async () => {
    await fetchExperience(
      { ...pathOptions, personalization: destinationPersonalization },
      { accessToken: 'token-123' },
      resolveOptions
    );

    expect(mockResolveByPath).not.toHaveBeenCalled();
    expect(mockResolveByPathWithOverrides).toHaveBeenCalledWith('dest-1', {
      path: '/products',
      extensions: expectedExtensions,
    });
  });

  it('forwards a profile id on its own, with no events', async () => {
    await fetchExperience(
      { ...pathOptions, personalization: { profileId: 'profile-1' } },
      { accessToken: 'token-123' },
      resolveOptions
    );

    expect(mockResolveByPath).not.toHaveBeenCalled();
    expect(mockResolveByPathWithOverrides).toHaveBeenCalledWith('dest-1', {
      path: '/products',
      extensions: { personalization: { profileId: 'profile-1' } },
    });
  });

  it('rejects invalid personalization with a TypeError before calling Delivery', async () => {
    const rejection: unknown = await fetchExperience(
      {
        ...pathOptions,
        personalization: { profileId: 123 } as unknown as PersonalizationOptions,
      },
      { accessToken: 'token-123' },
      resolveOptions
    ).catch((error) => error);

    expect(rejection).toBeInstanceOf(TypeError);
    expect(mockResolveByPath).not.toHaveBeenCalled();
    expect(mockResolveByPathWithOverrides).not.toHaveBeenCalled();
  });

  it('returns a redirect unchanged for a personalized request', async () => {
    mockResolveByPathWithOverrides.mockResolvedValue({ redirect: { path: '/new-path' } });

    const result = await fetchExperience(
      { ...pathOptions, personalization: { profileId: 'profile-1' } },
      { accessToken: 'token-123' },
      resolveOptions
    );

    expect(result).toEqual({ redirect: { path: '/new-path' } });
  });

  it('uses destination.preview.resolveByPathWithOverrides for a personalized preview fetch', async () => {
    await fetchExperience(
      { ...pathOptions, personalization: { profileId: 'profile-1' } },
      { accessToken: 'token-123', previewToken: 'preview-1', preview: true },
      resolveOptions
    );

    expect(mockPreviewDestination.resolveByPathWithOverrides).toHaveBeenCalledWith('dest-1', {
      path: '/products',
      extensions: { personalization: { profileId: 'profile-1' } },
    });
    expect(mockPreviewDestination.resolveByPath).not.toHaveBeenCalled();
    expect(mockResolveByPath).not.toHaveBeenCalled();
    expect(mockResolveByPathWithOverrides).not.toHaveBeenCalled();
  });

  it('uses destination.preview.resolveByNodeIdWithOverrides for a personalized preview fetch by node id', async () => {
    await fetchExperience(
      { ...nodeOptions, personalization: { profileId: 'profile-1' } },
      { accessToken: 'token-123', previewToken: 'preview-1', preview: true },
      resolveOptions
    );

    expect(mockPreviewDestination.resolveByNodeIdWithOverrides).toHaveBeenCalledWith(
      'dest-1',
      'node-1',
      { extensions: { personalization: { profileId: 'profile-1' } } }
    );
    expect(mockPreviewDestination.resolveByNodeId).not.toHaveBeenCalled();
    expect(mockResolveByNodeIdWithOverrides).not.toHaveBeenCalled();
  });
});
