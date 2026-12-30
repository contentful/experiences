// Request-bound and explicit families follow Optimization PR #549 (MIT), adapted
// to XDA descriptor evaluation rather than selected-optimization resolution.
import {
  ServerExperienceRenderer,
  type ReferenceWrapperOptions,
  type ScopeResult,
  type ServerExperienceRendererProps,
} from '@contentful/experiences-react/server';
import {
  assertExperienceSelector,
  isNotFoundError,
  type ExperiencesHandoff,
  type FetchExperienceOptions,
  type FetchResolveOptions,
  type PortableRenderPlan,
} from '@contentful/experiences-node';
import { notFound, redirect } from 'next/navigation.js';
import { cookies, headers } from 'next/headers.js';
import { cache, createElement, type ComponentType } from 'react';
import { ServerPreviewRefresh } from './server-preview-refresh.js';
import type {
  BoundRequestRootProps,
  RequestExperienceProps,
} from '../presentation/request-result.js';
import { bindExperiencesRequest, configureServerExperiences } from '../request/server-request.js';
import {
  createRouteKey,
  normalizedRequestUrl,
  isSpeculativeRequest,
  NEXTJS_EXPERIENCES_REQUEST_URL_HEADER,
} from '../request/request-context.js';
import { assertPublicRequestPolicy } from '../cache/cache.js';
import {
  createExperiencesContextHandler,
  type ExperiencesResolverContext,
} from '../request/request-handler.js';
import { toAnonymousIdCookieOptions } from '../request/cookies.js';
import {
  resolveServerValue,
  browserRootConfig,
  serializeRequestResult,
  type ServerConfig,
  type ServerRequestContext,
  type ServerRequestOverrides,
  type ServerRequestResult,
  type SelectedExperience,
} from '../request/server-config.js';
import { loadPrimaryExperience, resolveRequestPolicy } from '../request/request-policy.js';
import { mergePreview } from '../request/preview.js';
import { getRedirectError } from '../presentation/redirect-path.js';
import { AppRouterRequestRoot, AppRouterRequestAnalyticsRoot } from './app-router-client.js';

export { serializeRequestResult } from '../request/server-config.js';
export type { CookieConfig } from '../request/cookies.js';
export type { ServerRequestOverrides, ServerRequestPolicy } from '../request/server-config.js';
export type { PreviewConfig, PreviewContext } from '../request/server-config.js';

export type AppRouterRequestContext = ServerRequestContext;
export type AppRouterServerConfig<E extends FetchExperienceOptions = FetchExperienceOptions> =
  ServerConfig<E>;

export interface AppRouterServerOptions {
  readonly request?: {
    readonly Experience?: ComponentType<RequestExperienceProps>;
    readonly ExperiencesRoot?: ComponentType<BoundRequestRootProps>;
    readonly ExperiencesAnalyticsRoot?: ComponentType<BoundRequestRootProps>;
  };
}

export type BoundServerRequestRootProps = Omit<
  BoundRequestRootProps,
  'sdk' | 'onStatesReady' | 'beforeInitialPage' | 'buildPagePayload' | 'result'
>;

export type AppRouterExperienceResult<E extends FetchExperienceOptions = FetchExperienceOptions> =
  ServerRequestResult<E>;

/**
 * The server renderer runs where the request runs, so its function forms (`scope`, `component`
 * and the `children` render prop) are allowed here.
 */
export type ServerRequestExperienceProps = Omit<
  ServerExperienceRendererProps,
  'experience' | 'config'
>;

/** A wrapper that can cross the RSC boundary: an object whose `as` is an intrinsic element. */
type SerializableWrapper =
  | false
  | (Omit<ReferenceWrapperOptions, 'as'> & {
      as?: Extract<ReferenceWrapperOptions['as'], string>;
    });

/**
 * Props that cross to the injected client module must serialize. Client renderer callbacks
 * belong in that module, and `scope`, `component` and `wrapper.as` take their object forms
 * (no functions, no component types).
 */
export type ServerRequestClientExperienceProps = Omit<
  ServerRequestExperienceProps,
  'renderError' | 'renderUnknown' | 'children' | 'wrapper' | 'scope' | 'component'
> & {
  readonly wrapper?: SerializableWrapper;
  readonly scope?: Omit<ScopeResult, 'wrapper'> & { wrapper?: SerializableWrapper };
  readonly component?: { wrapper?: SerializableWrapper };
};

export type ServerExperienceProps = Omit<ServerExperienceRendererProps, 'experience' | 'config'> &
  (
    | { readonly experience: PortableRenderPlan }
    | (FetchExperienceOptions & {
        readonly experience?: never;
        readonly cache?: Exclude<ExperiencesHandoff['cache'], { scope: 'private-request' }>;
        readonly resolveOptions?: Omit<FetchResolveOptions, 'config'>;
      })
  );

export function bindAppRouterServerExperiences<
  E extends FetchExperienceOptions = FetchExperienceOptions,
>(
  options: AppRouterServerConfig<E>,
  client?: AppRouterServerOptions & {
    readonly request?: NonNullable<AppRouterServerOptions['request']> & {
      readonly Experience?: never;
    };
  }
): ReturnType<typeof createAppRouterServerExperiences<ServerRequestExperienceProps, E>>;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a runtime redeclaration.
export function bindAppRouterServerExperiences<
  E extends FetchExperienceOptions = FetchExperienceOptions,
>(
  options: AppRouterServerConfig<E>,
  client: AppRouterServerOptions
): ReturnType<typeof createAppRouterServerExperiences<ServerRequestClientExperienceProps, E>>;
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation.
export function bindAppRouterServerExperiences(
  options: AppRouterServerConfig,
  client?: AppRouterServerOptions
) {
  return createAppRouterServerExperiences(options, client);
}

function createAppRouterServerExperiences<
  PresentationProps extends Omit<
    ServerRequestExperienceProps,
    'children' | 'wrapper' | 'scope' | 'component'
  >,
  E extends FetchExperienceOptions = FetchExperienceOptions,
>(options: AppRouterServerConfig, client?: AppRouterServerOptions) {
  const {
    config,
    consent,
    cookie,
    browser: _browser,
    request: _policy,
    preview,
    ...nodeConfig
  } = options;
  const sdk = configureServerExperiences({
    ...nodeConfig,
    preview,
  });

  // One React render-local result supplies both the root and presentation.
  const loadExperience = cache(
    async (overrides: ServerRequestOverrides = {}): Promise<AppRouterExperienceResult> => {
      const cookieStore = await cookies();
      const requestHeaders = new globalThis.Headers(await headers());
      const forwarded = requestHeaders.get(NEXTJS_EXPERIENCES_REQUEST_URL_HEADER);
      if (!forwarded)
        throw new Error(
          'Configure the Experiences request handler before using request components. Add a ' +
            'middleware.ts that exports createExperiencesContextHandler() from ' +
            '"@contentful/experiences-nextjs/request-handler", and make sure its matcher ' +
            'includes this route.'
        );
      const requestUrl = normalizedRequestUrl(forwarded).toString();
      const context: AppRouterRequestContext = {
        request: { url: requestUrl, headers: requestHeaders, cookies: cookieStore },
        requestUrl,
        routeKey: createRouteKey(requestUrl),
        headers: requestHeaders,
        cookies: cookieStore,
      };
      const resolved = await resolveRequestPolicy(options, overrides, context);
      if (isSpeculativeRequest(context.headers)) return resolved.result;
      const request = bindExperiencesRequest(sdk, {
        request: context.request,
        cookies: context.cookies,
        consent:
          overrides.consent ??
          (consent?.server === undefined
            ? false
            : await resolveServerValue(consent.server, context)),
        locale: overrides.locale ?? nodeConfig.locale,
        preflight: resolved.mode === 'hybrid',
      });
      try {
        return await loadPrimaryExperience(request, resolved, context, options);
      } finally {
        request.destroy();
      }
    }
  );

  const browserResult = cache((result: AppRouterExperienceResult) =>
    serializeRequestResult(result, { metadataKeys: options.request?.metadataKeys })
  );

  async function loadPresentation() {
    const result = await loadExperience();
    if (result.redirect) {
      const error = getRedirectError(result.redirect.path);
      if (error) return { ...result, contentError: error.message };
      redirect(result.redirect.path);
    }
    if (result.notFound) notFound();
    return result;
  }

  function inheritedRootProps() {
    return {
      spaceId: options.spaceId,
      environmentId: options.environmentId,
      ...(options.locale !== undefined ? { locale: options.locale } : {}),
      ...(consent?.clientDefaults ? { defaults: consent.clientDefaults } : {}),
      ...(cookie ? { cookie } : {}),
    };
  }

  function registeredRootProps(props: BoundRequestRootProps) {
    const browser = options.browser ? browserRootConfig(options) : undefined;
    const preview = mergePreview(
      mergePreview(browser?.preview, props.preview),
      props.result?.preview
    );
    return {
      ...browser,
      ...(browser ? inheritedRootProps() : {}),
      ...props,
      ...(preview ? { preview } : {}),
    };
  }

  function ExperiencesRoot(props: BoundRequestRootProps) {
    if (client?.request?.ExperiencesRoot)
      return createElement(client.request.ExperiencesRoot, {
        ...registeredRootProps(props),
      });
    return createElement(AppRouterRequestRoot, {
      ...props,
      children: client?.request?.Experience ? (
        props.children
      ) : (
        <>
          <ServerPreviewRefresh />
          {props.children}
        </>
      ),
      ...inheritedRootProps(),
      browser: browserRootConfig(options),
    });
  }

  async function RequestExperiencesRoot(props: BoundServerRequestRootProps) {
    const result = await loadPresentation();
    return ExperiencesRoot({ ...props, result: browserResult(result) });
  }

  function ExperiencesAnalyticsRoot(props: BoundRequestRootProps) {
    if (client?.request?.ExperiencesAnalyticsRoot)
      return createElement(client.request.ExperiencesAnalyticsRoot, {
        ...registeredRootProps(props),
      });
    return createElement(AppRouterRequestAnalyticsRoot, {
      ...props,
      ...inheritedRootProps(),
      browser: browserRootConfig(options),
    });
  }

  async function RequestExperiencesAnalyticsRoot(props: BoundServerRequestRootProps) {
    const loaded = await loadPresentation();
    const { plan: _plan, ...result } = browserResult(loaded);
    return ExperiencesAnalyticsRoot({ ...props, result });
  }

  async function RequestExperience(props: PresentationProps) {
    const result = await loadPresentation();
    if (result.plan === undefined && result.contentError === undefined) return null;
    if (client?.request?.Experience)
      return createElement(client.request.Experience, {
        // The client binding's types already exclude what cannot serialize (see
        // ServerRequestClientExperienceProps); the generic cannot prove it here.
        ...(props as Omit<PresentationProps, 'children'>),
        result: browserResult(result),
      } as RequestExperienceProps);
    return result.plan ? (
      <ServerExperienceRenderer
        {...props}
        config={config}
        experience={result.plan}
        experiences={sdk}
      />
    ) : null;
  }

  async function Experience(props: ServerExperienceProps) {
    if (props.experience !== undefined) {
      return (
        <ServerExperienceRenderer
          {...props}
          config={config}
          experience={props.experience}
          experiences={sdk}
        />
      );
    }
    assertExperienceSelector(props);
    const {
      experienceId,
      destinationId,
      nodeId,
      path,
      locale,
      parameters,
      personalization,
      extensions,
      resolveOptions,
      cache: cachePolicy,
      ...presentation
    } = props;
    const descriptor: FetchExperienceOptions =
      experienceId !== undefined
        ? {
            experienceId,
            destinationId,
            nodeId,
            path,
            locale,
            parameters,
            personalization,
            extensions,
          }
        : nodeId !== undefined
          ? { experienceId, destinationId: destinationId!, nodeId, path, locale, personalization }
          : {
              experienceId,
              destinationId: destinationId!,
              nodeId,
              path: path!,
              locale,
              personalization,
            };
    if (cachePolicy)
      assertPublicRequestPolicy({
        cache: cachePolicy,
        fetchOptions: descriptor,
      });
    const request = sdk.forRequest({ consent: false });
    try {
      const plan = await request
        .fetchExperience(descriptor, { ...resolveOptions, config })
        .catch((error: unknown) => {
          if (isNotFoundError(error)) notFound();
          throw error;
        });
      if ('redirect' in plan) {
        if (getRedirectError(plan.redirect.path)) return null;
        redirect(plan.redirect.path);
      }
      return (
        <ServerExperienceRenderer
          {...presentation}
          experience={plan}
          config={config}
          experiences={sdk}
        />
      );
    } finally {
      request.destroy();
    }
  }

  function handlerContext(context: ExperiencesResolverContext): ServerRequestContext {
    const requestUrl = normalizedRequestUrl(
      context.headers.get(NEXTJS_EXPERIENCES_REQUEST_URL_HEADER) ?? context.request.url
    ).toString();
    return {
      request: { url: requestUrl, headers: context.headers, cookies: context.cookies },
      headers: context.headers,
      cookies: context.cookies,
      requestUrl,
      routeKey: createRouteKey(requestUrl),
    };
  }

  return {
    Experience,
    ExperiencesRoot,
    ExperiencesAnalyticsRoot,
    request: {
      loadExperience: loadExperience as {
        (overrides?: undefined): Promise<AppRouterExperienceResult<E>>;
        <O extends ServerRequestOverrides | undefined>(
          overrides: O & NoInfer<ServerRequestOverrides | undefined>
        ): Promise<AppRouterExperienceResult<SelectedExperience<E, O>>>;
      },
      Experience: RequestExperience,
      ExperiencesRoot: RequestExperiencesRoot,
      ExperiencesAnalyticsRoot: RequestExperiencesAnalyticsRoot,
    },
    requestHandler: createExperiencesContextHandler({
      sdk,
      consent:
        consent?.server === undefined
          ? false
          : (context) => resolveServerValue(consent.server!, handlerContext(context)),
      locale: nodeConfig.locale,
      cookieOptions: toAnonymousIdCookieOptions(cookie),
    }),
  };
}
