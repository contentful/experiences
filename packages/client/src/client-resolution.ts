import type { ContentfulViewDeliveryClient } from '@contentful/experience-delivery';
import { createClient } from './create-delivery-client.js';
import { createDebugLogger } from '@contentful/experiences-sdk-core';
import { PREVIEW_HOST } from './hosts.js';

export type ClientOptions =
  | {
      accessToken: string;
      /**
       * Preview access token. Required when calling with `preview: true`.
       */
      previewToken?: string;
      /**
       * Flip between delivery (default) and preview at request time. When
       * `true`, uses `previewToken` and the preview host; when `false` or
       * unset, uses `accessToken` and the delivery host. Destination calls
       * also switch to `client.destination.preview.*`, which reads the
       * `environmentId` of the destination options (default `master`).
       * Destinations have no environment support on delivery, so
       * `environmentId` without `preview: true` throws.
       */
      preview?: boolean;
      /**
       * Custom base URL for the delivery client (staging, proxy, per-region).
       * Wins over the `preview`-derived default host — combine `host` with
       * `preview: true` to point preview mode at a non-prod endpoint.
       * Omit for the standard delivery / preview hosts.
       */
      host?: string;
    }
  | {
      client: ContentfulViewDeliveryClient;
      /**
       * Selects `client.destination.preview.*` for destination fetches and the
       * destination sitemap, which read drafts from the environment the client
       * was constructed with. Build `client` against the preview host with a
       * preview token. By-id fetches ignore this flag: a caller-supplied client
       * owns its own host and token. Destination options must not set
       * `environmentId` with `{ client }`: the client already owns its environment.
       */
      preview?: boolean;
    };

/**
 * Identity the generated delivery client binds at construction time
 * (`@contentful/experience-delivery` 1.0.0-dev.13+ — spaceId/environmentId
 * moved from per-call arguments to client options). Destination options may
 * omit `environmentId`, which then defaults to `master`.
 */
export type DeliveryClientIdentity = {
  spaceId: string;
  environmentId?: string;
};

/**
 * Resolve a `ClientOptions` union into a real delivery client. Shared by
 * `fetchExperience` and `fetchDestinationSitemap` — both accept the same
 * inline-creds-or-pre-made-client shape.
 */
export function resolveDeliveryClient(
  clientOptions: ClientOptions,
  identity: DeliveryClientIdentity,
  log: ReturnType<typeof createDebugLogger>,
  callerName: string
): ContentfulViewDeliveryClient {
  if ('client' in clientOptions) {
    log.log('using caller-supplied delivery client');
    return clientOptions.client;
  }

  const { accessToken, previewToken, preview, host } = clientOptions;
  if (preview && !previewToken) {
    throw new Error(`${callerName}() called with preview: true but no previewToken was provided`);
  }
  const resolvedHost = host ?? (preview ? PREVIEW_HOST : undefined);
  const client = createClient({
    accessToken: preview ? (previewToken as string) : accessToken,
    host: resolvedHost,
    spaceId: identity.spaceId,
    environmentId: identity.environmentId ?? 'master',
  });
  log.log('created delivery client', { preview: Boolean(preview), host: resolvedHost });
  return client;
}

/**
 * Guards the optional `environmentId` on destination options. Destinations
 * have no environment support on delivery (a deliberate API decision), so an
 * environment is only valid on the preview routes, and a caller-supplied
 * client already owns its environment.
 */
export function assertDestinationEnvironment(
  clientOptions: ClientOptions,
  environmentId: string | undefined,
  callerName: string
): void {
  if (environmentId === undefined) return;
  if ('client' in clientOptions) {
    throw new Error(
      `${callerName}() called with environmentId and a pre-made client. ` +
        `Build the client for that environment instead.`
    );
  }
  if (!clientOptions.preview) {
    throw new Error(
      `${callerName}() called with environmentId but not preview: true. ` +
        `Destinations only support environments in preview; delivery always reads master.`
    );
  }
}

/**
 * The destination operations shared by the unscoped and the preview
 * sub-clients of the generated delivery client.
 */
export type DestinationApi = Pick<
  ContentfulViewDeliveryClient['destination'],
  | 'sitemap'
  | 'resolveByNodeId'
  | 'resolveByNodeIdWithOverrides'
  | 'resolveByPath'
  | 'resolveByPathWithOverrides'
>;

/**
 * The single place that picks between `client.destination.*` and
 * `client.destination.preview.*`, so call sites never branch on `preview`.
 *
 * Unscoped `destination.*` has no environment segment, so it always reads
 * `master` and ignores the client's `environmentId`. Only `destination.preview.*`
 * reads the environment the client was constructed with (inline credentials
 * build it from the options' `environmentId`).
 */
export function destinationApi(
  client: ContentfulViewDeliveryClient,
  preview: boolean | undefined
): DestinationApi {
  return preview ? client.destination.preview : client.destination;
}

/**
 * Appended to a failed destination fetch's message when `preview` is set. The
 * preview route is environment-scoped, and the generated client cannot tell
 * whether a caller-supplied client points at the preview host, so a wrong host
 * or token only shows up as a failed request.
 */
export function destinationPreviewHint(preview: boolean | undefined): string {
  return preview
    ? ' With preview: true the request uses the environment-scoped Destination route, so ' +
        'the client must be built for the preview host with a preview token.'
    : '';
}
