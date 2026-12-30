import {
  assertExperienceSelector,
  ContentfulViewDeliveryClient,
  createUserAgentHeaders,
  fetchDestinationSitemap,
  fetchExperiencePayload,
  serializePersonalization,
  PREVIEW_HOST,
  type DestinationRedirectResult,
  type DestinationSitemapResult,
  type FetchDestinationSitemapPaginationOptions,
  type ByIdExperienceOptions,
  type ByDestinationNodeIdExperienceOptions,
  type ByDestinationPathExperienceOptions,
  type PersonalizationOptions as BuiltPersonalizationOptions,
} from '@contentful/experiences-client';
import { resolveExperience as resolveCoreExperience } from '@contentful/experiences-sdk-core';
import type {
  ExperiencePayload,
  ExperienceSourceMap,
  PortableRenderPlan,
  ResolverConfig,
} from '@contentful/experiences-sdk-core';
import EventBuilder from '../events/event-builder.js';
import {
  fetchPreviewSessionPayload,
  type PreviewConfig,
  type PreviewSessionOptions,
} from '../preview/live-preview.js';
import type {
  EventBuilderConfig,
  IdentifyBuilderArgs,
  PageViewBuilderArgs,
  TrackBuilderArgs,
} from '../events/event-builder.js';
import type {
  ExperienceEvent as PersonalizationEvent,
  Json,
} from '@contentful/optimization-api-client/api-schemas';
import { resolveFlagChange } from '../flags/resolve-flag-change.js';
import { createDeliveryClient, type DeliveryClientOptions } from './create-delivery-client.js';
import {
  createOptimizationClient,
  type ApiClient,
  type OptimizationConfig,
} from './create-optimization-client.js';
import { DEFAULT_EVENT_CONTEXT_LIBRARY } from '../sdk-info.js';
import { ExperienceReferenceStore } from '../references/experience-reference-store.js';
import { isOptimizationDisabled } from './kill-switches.js';
import type { ExperienceReferences } from '../references/types.js';

export type ResolveOptions = {
  config: ResolverConfig;
  metadata?: Record<string, unknown>;
  debug?: boolean;
  /**
   * Source map for `resolveExperience`. Wins over the payload's own
   * `extensions.sourceMap`. Not accepted by fetch methods, which use the map
   * from their own response.
   */
  sourceMap?: ExperienceSourceMap;
};

/**
 * Resolve options for the fetch methods. A fetch takes its source map from its
 * own response, so `sourceMap` is not accepted here.
 */
export type FetchResolveOptions = Omit<ResolveOptions, 'sourceMap'>;
/** Metadata/debug may be shared, while registrations remain per resolution. */
export type ResolveDefaults = Pick<ResolveOptions, 'metadata' | 'debug'>;

export type EventBuilderOptions = Omit<EventBuilderConfig, 'channel' | 'library'> & {
  channel: EventBuilderConfig['channel'];
  library?: Partial<EventBuilderConfig['library']>;
};

type FetchEventArguments =
  | ({ type: 'identify' } & IdentifyBuilderArgs)
  | ({ type: 'page' } & PageViewBuilderArgs)
  | ({ type: 'track' } & TrackBuilderArgs);
type BuiltFetchEvent =
  NonNullable<BuiltPersonalizationOptions['events']>[number] | PersonalizationEvent;
type BuiltFetchPersonalization = Omit<BuiltPersonalizationOptions, 'events'> & {
  events?: BuiltFetchEvent[];
};

export type PersonalizationOptions = Omit<BuiltPersonalizationOptions, 'events'> & {
  /** Event builder arguments or already-built XDA events; no page is added implicitly. */
  events?: (FetchEventArguments | BuiltFetchEvent)[];
};

/** Fetch personalization input, validated against XDA after owner interception. */
export type FetchPersonalizationOptions = PersonalizationOptions;

type RuntimeExperienceOptions<T> = Omit<T, 'spaceId' | 'environmentId' | 'personalization'> & {
  personalization?: PersonalizationOptions;
};

export type FetchByIdExperienceOptions = RuntimeExperienceOptions<ByIdExperienceOptions>;

export type FetchByDestinationNodeOptions =
  RuntimeExperienceOptions<ByDestinationNodeIdExperienceOptions> & { extensions?: never };

export type FetchByDestinationPathOptions =
  RuntimeExperienceOptions<ByDestinationPathExperienceOptions> & { extensions?: never };

export type FetchExperienceOptions =
  FetchByIdExperienceOptions | FetchByDestinationNodeOptions | FetchByDestinationPathOptions;

export type FetchDestinationSitemapOptions = { destinationId: string };

/** @internal Leaf owners build admitted intent before interception and XDA validation. */
export type BuiltFetchExperienceOptions = FetchExperienceOptions extends infer T
  ? T extends FetchExperienceOptions
    ? Omit<T, 'personalization'> & { personalization?: BuiltPersonalizationOptions }
    : never
  : never;

/** @internal Use the owner's existing builder; retain caller-built messages unchanged. */
export function buildFetchPersonalization(
  input: PersonalizationOptions | undefined,
  builder: Pick<EventBuilder, 'buildIdentify' | 'buildPageView' | 'buildTrack'>
): BuiltFetchPersonalization | undefined {
  if (input === undefined) return undefined;
  if (input.events === undefined) return { ...input, events: undefined };
  return {
    ...input,
    events: input.events.map((event) => {
      if ('context' in event || 'messageId' in event) return event as BuiltFetchEvent;
      const { type, ...args } = event;
      switch (type) {
        case 'identify':
          return builder.buildIdentify(args as IdentifyBuilderArgs);
        case 'page':
          return builder.buildPageView(args as PageViewBuilderArgs);
        case 'track':
          return builder.buildTrack(args as TrackBuilderArgs);
        default:
          return event as BuiltFetchEvent;
      }
    }),
  };
}

/** Structural contract implemented by the shared runtime. */
export interface ExperienceRuntime {
  readonly spaceId: string;
  readonly environmentId: string;
  readonly locale: string | undefined;
  readonly eventBuilder: EventBuilder;
  destroy(): void;
  resolveExperience(
    payload: ExperiencePayload,
    resolveOptions: ResolveOptions
  ): Promise<PortableRenderPlan>;
  fetchExperience(
    options: FetchByIdExperienceOptions,
    resolveOptions: FetchResolveOptions
  ): Promise<PortableRenderPlan>;
  fetchExperience(
    options: FetchExperienceOptions,
    resolveOptions: FetchResolveOptions
  ): Promise<PortableRenderPlan | DestinationRedirectResult>;
  fetchByDestinationNode(
    options: FetchByDestinationNodeOptions,
    resolveOptions: FetchResolveOptions
  ): Promise<PortableRenderPlan | DestinationRedirectResult>;
  fetchByDestinationPath(
    options: FetchByDestinationPathOptions,
    resolveOptions: FetchResolveOptions
  ): Promise<PortableRenderPlan | DestinationRedirectResult>;
  fetchDestinationSitemap(
    options: FetchDestinationSitemapOptions,
    pagination?: FetchDestinationSitemapPaginationOptions
  ): Promise<DestinationSitemapResult>;
}

export type Config = {
  spaceId: string;
  environmentId: string;
  locale?: string;
  /** Configuration for the runtime-owned Content Delivery API client. */
  delivery: DeliveryClientOptions;
  /** Optional Preview Session integration and its runtime-owned transport. */
  preview?: PreviewConfig;
  /** Overrides for the runtime-owned Personalization and Analytics event transport. */
  optimization?: OptimizationConfig;
  resolveDefaults?: ResolveDefaults;
  eventBuilder: EventBuilderOptions;
  /**
   * Instrumentation kill switch, read once when the runtime is created. When true, reference store
   * writes are inert, lookups return nothing, renderers draw no wrappers, and the SDK stops adding
   * a source map to the experience requests it builds. It also disables optimization. Options the
   * caller passes explicitly (such as `extensions.sourceMap`) still apply.
   */
  disableInstrumentation?: boolean;
  /**
   * Optimization kill switch, read once when the runtime is created. When true, `track*()` calls
   * resolve `{ accepted: false, reason: 'disabled' }` and are reported through `onEventBlocked`,
   * no analytics listeners, queues, observers or profile persistence are set up, and the SDK adds
   * no profile id or automatic page events to its requests. Wrappers, attributes and the reference
   * store keep working. Options the caller passes explicitly still apply.
   */
  disableOptimization?: boolean;
};

export class ContentfulExperiences<TConfig extends Config = Config> implements ExperienceRuntime {
  readonly config: TConfig;
  readonly api: ApiClient;
  readonly spaceId: string;
  readonly environmentId: string;
  readonly eventBuilder: EventBuilder;
  /**
   * The runtime's reference store: every write path (adapter render, `setPlan`, hand-off, DOM
   * blob, `register`) feeds it. Created and disposed with the runtime. Plans resolved by
   * `resolveExperience` are not written automatically. On a server, one runtime serves every
   * request: write per-request plans only through `forOccurrence` and release them when the
   * request ends, or the store grows for the life of the process.
   */
  readonly references: ExperienceReferences;

  /** Instrumentation kill switch, resolved once at construction. */
  readonly instrumentationDisabled: boolean;
  /** Optimization kill switch (either switch disables it), resolved once at construction. */
  readonly optimizationDisabled: boolean;

  readonly #locale: string | undefined;
  readonly #deliveryClient: ContentfulViewDeliveryClient;
  readonly #previewClient: ContentfulViewDeliveryClient | undefined;
  readonly #resolveDefaults: ResolveDefaults;
  #destroyed = false;

  constructor(config: TConfig) {
    this.config = config;
    this.instrumentationDisabled = config.disableInstrumentation === true;
    this.optimizationDisabled = isOptimizationDisabled(config);
    this.spaceId = config.spaceId;
    this.environmentId = config.environmentId;
    this.#locale = config.locale;
    const library = { ...DEFAULT_EVENT_CONTEXT_LIBRARY, ...config.eventBuilder.library };
    const userAgentHeaders = createUserAgentHeaders(library, config.eventBuilder.app);
    const identity = { spaceId: config.spaceId, environmentId: config.environmentId };
    this.#deliveryClient = createDeliveryClient(config.delivery, identity, {
      defaultHeaders: userAgentHeaders,
    });
    if (config.preview !== undefined) {
      const {
        sessionHost: _sessionHost,
        resourceResolution: _resourceResolution,
        createClient: _createClient,
        ...transport
      } = config.preview;
      this.#previewClient = createDeliveryClient(transport, identity, {
        defaultHost: PREVIEW_HOST,
        defaultHeaders: userAgentHeaders,
        configuration: 'preview',
      });
    }
    this.api = createOptimizationClient({
      spaceId: config.spaceId,
      environmentId: config.environmentId,
      locale: config.locale,
      ...config.optimization,
    });
    this.#resolveDefaults = config.resolveDefaults ?? {};
    this.references = new ExperienceReferenceStore({
      disabled: config.disableInstrumentation,
    });

    this.eventBuilder = new EventBuilder({
      ...config.eventBuilder,
      library,
      getLocale: config.eventBuilder.getLocale ?? (() => this.locale),
    });
  }

  /** Mark this runtime unusable. Leaf runtimes release their owned resources first. */
  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.references.dispose();
  }

  get locale(): string | undefined {
    return this.#locale;
  }

  /** Pure lookup in caller-owned changes; no state is retained or exposure emitted. */
  getFlag(name: string, changes?: readonly unknown[]): Json | undefined {
    return resolveFlagChange(name, changes)?.value;
  }

  resolveExperience(
    payload: ExperiencePayload,
    resolveOptions: ResolveOptions
  ): Promise<PortableRenderPlan> {
    return resolveCoreExperience(payload, requireResolverConfig(resolveOptions), {
      ...this.#mergeFetchResolveOptions(resolveOptions),
      sourceMap: resolveOptions.sourceMap,
    });
  }

  fetchExperience(
    options: FetchByIdExperienceOptions,
    resolveOptions: FetchResolveOptions
  ): Promise<PortableRenderPlan>;
  fetchExperience(
    options: FetchExperienceOptions,
    resolveOptions: FetchResolveOptions
  ): Promise<PortableRenderPlan | DestinationRedirectResult>;
  fetchExperience(
    options: FetchExperienceOptions,
    resolveOptions: FetchResolveOptions
  ): Promise<PortableRenderPlan | DestinationRedirectResult> {
    const payload = this.fetchExperiencePayload(options, resolveOptions);
    const { config } = resolveOptions;
    const merged = this.#mergeFetchResolveOptions(resolveOptions);
    return payload.then<PortableRenderPlan | DestinationRedirectResult>((value) =>
      'redirect' in value ? value : resolveCoreExperience(value, config, merged)
    );
  }

  /** Fetch the current session payload through the runtime-owned Preview transport. */
  protected fetchPreviewSessionPayload(session: PreviewSessionOptions): Promise<ExperiencePayload> {
    if (this.#previewClient === undefined) {
      throw new Error('Preview Session requires preview client configuration');
    }
    return fetchPreviewSessionPayload(
      {
        spaceId: this.spaceId,
        environmentId: this.environmentId,
        ...session,
      },
      this.#previewClient
    );
  }

  /** Fetch a payload for a leaf operation that must retain identity before resolution. */
  protected fetchExperiencePayload(
    options: FetchExperienceOptions,
    resolveOptions: FetchResolveOptions
  ): Promise<ExperiencePayload | DestinationRedirectResult> {
    try {
      assertExperienceSelector(options);
    } catch (error) {
      return Promise.reject(error);
    }
    requireResolverConfig(resolveOptions);
    const personalization = buildFetchPersonalization(options.personalization, this.eventBuilder);
    const common = {
      spaceId: this.spaceId,
      locale: options.locale ?? this.locale,
      personalization:
        personalization === undefined ? undefined : serializePersonalization(personalization),
    };
    const request =
      options.experienceId !== undefined
        ? { ...options, ...common, environmentId: this.environmentId }
        : { ...options, ...common };
    return fetchExperiencePayload(
      request,
      this.#deliveryClient,
      resolveOptions.debug ?? this.#resolveDefaults.debug
    );
  }

  fetchByDestinationNode(
    options: FetchByDestinationNodeOptions,
    resolveOptions: FetchResolveOptions
  ): Promise<PortableRenderPlan | DestinationRedirectResult> {
    return this.fetchExperience(options, resolveOptions);
  }

  fetchByDestinationPath(
    options: FetchByDestinationPathOptions,
    resolveOptions: FetchResolveOptions
  ): Promise<PortableRenderPlan | DestinationRedirectResult> {
    return this.fetchExperience(options, resolveOptions);
  }

  /** Fetch one page of published Destination paths using the configured Delivery client. */
  fetchDestinationSitemap(
    options: FetchDestinationSitemapOptions,
    pagination: FetchDestinationSitemapPaginationOptions = {}
  ): Promise<DestinationSitemapResult> {
    return fetchDestinationSitemap(
      { spaceId: this.spaceId, destinationId: options.destinationId },
      { client: this.#deliveryClient },
      pagination
    );
  }

  #mergeFetchResolveOptions(options: FetchResolveOptions): ResolveDefaults {
    return {
      metadata: { ...this.#resolveDefaults.metadata, ...options.metadata },
      debug: options.debug ?? this.#resolveDefaults.debug,
    };
  }
}

function requireResolverConfig(options: ResolveOptions | undefined): ResolverConfig {
  if (options?.config === undefined) {
    throw new TypeError('A resolver config is required in resolveOptions.config');
  }
  return options.config;
}
