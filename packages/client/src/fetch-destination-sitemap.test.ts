import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  ContentfulViewDeliveryClient,
  ContentfulViewDelivery,
} from '@contentful/experience-delivery';
import { ExperienceFetchError } from './errors.js';
import { fetchDestinationSitemap } from './fetch-destination-sitemap.js';

const { mockSitemap, mockPreviewSitemap, mockSitemapPage } = vi.hoisted(() => {
  const mockSitemapPage = {
    paths: {
      sys: { type: 'Array' as const },
      limit: 100,
      items: [
        {
          sys: { type: 'DestinationExperienceNode' },
          path: '/products',
          experienceUrn:
            'crn:contentful:::experience:spaces/$self/environments/$self/experiences/exp-1',
        },
        {
          sys: { type: 'DestinationExperienceNode' },
          path: '/about',
          experienceUrn:
            'crn:contentful:::experience:spaces/$self/environments/$self/experiences/exp-2',
        },
      ],
      pages: { next: 'next-cursor' },
    },
  };

  const mockSitemap = vi.fn().mockResolvedValue(mockSitemapPage);
  // `client.destination.preview.sitemap`, kept apart from the unscoped mock so
  // each test can assert which of the two sub-clients a call reached.
  const mockPreviewSitemap = vi.fn().mockResolvedValue(mockSitemapPage);

  return { mockSitemap, mockPreviewSitemap, mockSitemapPage };
});

vi.mock('@contentful/experiences-sdk-core', () => ({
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
      destination: {
        sitemap: mockSitemap,
        preview: { sitemap: mockPreviewSitemap },
      },
    })),
    ContentfulViewDelivery: { NotFoundError },
  };
});

const destinationOptions = {
  spaceId: 'space-1',
  destinationId: 'dest-1',
};

describe('fetchDestinationSitemap', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSitemap.mockResolvedValue(mockSitemapPage);
  });

  it('calls client.destination.sitemap with spaceId and destinationId', async () => {
    await fetchDestinationSitemap(destinationOptions, { accessToken: 'token-123' });

    expect(mockSitemap).toHaveBeenCalledWith('dest-1', {
      limit: undefined,
      pageNext: undefined,
      pagePrev: undefined,
    });
  });

  it('passes pagination options through to client.destination.sitemap', async () => {
    await fetchDestinationSitemap(
      destinationOptions,
      { accessToken: 'token-123' },
      {
        limit: 50,
        pageNext: 'cursor-a',
      }
    );

    expect(mockSitemap).toHaveBeenCalledWith('dest-1', {
      limit: 50,
      pageNext: 'cursor-a',
      pagePrev: undefined,
    });
  });

  it('translates experienceUrn to experienceId and passes through path/type/limit/pages', async () => {
    const result = await fetchDestinationSitemap(destinationOptions, { accessToken: 'token-123' });

    expect(result).toEqual({
      items: [
        { path: '/products', experienceId: 'exp-1', type: 'DestinationExperienceNode' },
        { path: '/about', experienceId: 'exp-2', type: 'DestinationExperienceNode' },
      ],
      limit: 100,
      pages: { next: 'next-cursor' },
    });
  });

  it('uses the provided client directly without constructing a new one', async () => {
    const client = new ContentfulViewDeliveryClient({
      token: 'token-123',
      spaceId: 'space-1',
      environmentId: 'master',
    });
    vi.mocked(ContentfulViewDeliveryClient).mockClear();

    await fetchDestinationSitemap(destinationOptions, { client });

    expect(ContentfulViewDeliveryClient).not.toHaveBeenCalled();
    expect(mockSitemap).toHaveBeenCalledWith('dest-1', {
      limit: undefined,
      pageNext: undefined,
      pagePrev: undefined,
    });
  });

  it('uses destination.preview.sitemap, the preview token and the preview host when preview is true', async () => {
    await fetchDestinationSitemap(destinationOptions, {
      accessToken: 'delivery-token',
      previewToken: 'preview-token',
      preview: true,
    });

    expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
      expect.objectContaining({
        token: 'preview-token',
        baseUrl: 'https://preview.xdn.contentful.com',
        spaceId: 'space-1',
      })
    );
    expect(mockPreviewSitemap).toHaveBeenCalledWith('dest-1', {
      limit: undefined,
      pageNext: undefined,
      pagePrev: undefined,
    });
    expect(mockSitemap).not.toHaveBeenCalled();
  });

  it('reads the given environmentId with inline credentials and preview: true', async () => {
    await fetchDestinationSitemap(
      { ...destinationOptions, environmentId: 'staging' },
      { accessToken: 'delivery-token', previewToken: 'preview-token', preview: true }
    );

    expect(ContentfulViewDeliveryClient).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'preview-token', environmentId: 'staging' })
    );
    expect(mockPreviewSitemap).toHaveBeenCalled();
  });

  it('throws when environmentId is set without preview: true', async () => {
    await expect(
      fetchDestinationSitemap(
        { ...destinationOptions, environmentId: 'staging' },
        { accessToken: 'delivery-token', previewToken: 'preview-token' }
      )
    ).rejects.toThrow('environmentId but not preview: true');
    expect(mockSitemap).not.toHaveBeenCalled();
  });

  it('throws when environmentId is combined with a caller-supplied client', async () => {
    const client = new ContentfulViewDeliveryClient({
      token: 'preview-token',
      spaceId: 'space-1',
      environmentId: 'master',
    });

    await expect(
      fetchDestinationSitemap(
        { ...destinationOptions, environmentId: 'staging' },
        { client, preview: true }
      )
    ).rejects.toThrow('environmentId and a pre-made client');
    expect(mockPreviewSitemap).not.toHaveBeenCalled();
  });

  it('uses destination.preview.sitemap for a caller-supplied client when preview is true', async () => {
    const client = new ContentfulViewDeliveryClient({
      token: 'preview-token',
      spaceId: 'space-1',
      environmentId: 'staging',
    });
    vi.mocked(ContentfulViewDeliveryClient).mockClear();

    await fetchDestinationSitemap(
      destinationOptions,
      { client, preview: true },
      { limit: 10, pageNext: 'cursor' }
    );

    expect(mockPreviewSitemap).toHaveBeenCalledWith('dest-1', {
      limit: 10,
      pageNext: 'cursor',
      pagePrev: undefined,
    });
    expect(mockSitemap).not.toHaveBeenCalled();
    expect(ContentfulViewDeliveryClient).not.toHaveBeenCalled();
  });

  it('keeps the unscoped destination.sitemap for a caller-supplied client without preview', async () => {
    const client = new ContentfulViewDeliveryClient({
      token: 'token-123',
      spaceId: 'space-1',
      environmentId: 'master',
    });

    await fetchDestinationSitemap(destinationOptions, { client });

    expect(mockSitemap).toHaveBeenCalledTimes(1);
    expect(mockPreviewSitemap).not.toHaveBeenCalled();
  });

  it('propagates NotFoundError from the delivery client to the caller undisturbed', async () => {
    const notFound = new ContentfulViewDelivery.NotFoundError('destination not found');
    mockSitemap.mockRejectedValue(notFound);

    const rejection: unknown = await fetchDestinationSitemap(destinationOptions, {
      accessToken: 'token-123',
    }).catch((e) => e);

    expect(rejection).toBe(notFound);
  });

  it('wraps a non-NotFoundError fetch failure in ExperienceFetchError', async () => {
    const networkError = new Error('fetch failed: ECONNRESET');
    mockSitemap.mockRejectedValue(networkError);

    const rejection: unknown = await fetchDestinationSitemap(destinationOptions, {
      accessToken: 'token-123',
    }).catch((e) => e);

    expect(rejection).toBeInstanceOf(ExperienceFetchError);
    const error = rejection as ExperienceFetchError;
    expect(error.cause).toBe(networkError);
    expect(error.spaceId).toBe('space-1');
    expect(error.message).toContain('ECONNRESET');
    expect(error.message).not.toContain('preview host');
  });

  it('points at the preview host in the error when a preview sitemap fetch fails', async () => {
    const client = new ContentfulViewDeliveryClient({
      token: 'token-123',
      spaceId: 'space-1',
      environmentId: 'master',
    });
    mockPreviewSitemap.mockRejectedValue(new Error('403 Forbidden'));

    const rejection: unknown = await fetchDestinationSitemap(destinationOptions, {
      client,
      preview: true,
    }).catch((e) => e);

    expect(rejection).toBeInstanceOf(ExperienceFetchError);
    expect((rejection as ExperienceFetchError).message).toContain('403 Forbidden');
    expect((rejection as ExperienceFetchError).message).toContain(
      'built for the preview host with a preview token'
    );
  });
});
