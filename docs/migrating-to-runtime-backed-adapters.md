<!--
Maintainers: this guide lists the changes verified against the BREAKING CHANGE notes and the public
exports of the release that introduced the runtime-backed adapters. The release notes also mention
"standardized public API names"; add any further renames to the relevant section before releasing.
-->

# Migrating to the runtime-backed React and Next.js adapters

The React adapter now runs on the Experiences runtimes (`@contentful/experiences-web` and
`@contentful/experiences-node`), and there is a new `@contentful/experiences-nextjs` adapter. The
runtimes own consent, visitor identity, event delivery and interaction tracking, so the adapters no
longer leave those concerns to your application.

The SDK is pre-1.0, so breaking changes ship in minor versions. Find your use case below and apply
only the sections listed for it.

| Your app                                                    | Apply sections |
| ----------------------------------------------------------- | -------------- |
| Next.js (App Router or Pages Router)                        | 1, 7           |
| React, server rendering only (`fetchExperience` + renderer) | 1              |
| React client-side rendering (Vite, SPA)                     | 1, 2           |
| Uses Live Preview                                           | 3              |
| Uses `@contentful/experiences-node` or `-web` directly      | 4              |
| Implements its own Node request, `CoreStates` or `Signals`  | 5              |

Next.js apps should move to the new `@contentful/experiences-nextjs` package. See
[Moving a Next.js app](#7-moving-a-nextjs-app-to-contentfulexperiences-nextjs). For other React
apps, the managed APIs are optional. See [What is new](#6-what-is-new-not-breaking).

To let an AI coding assistant apply these changes for you, use the [AI migration prompt](./ai-migration-prompt.md).

## 1. Rendering

### Client APIs moved to `/client`

The root entry of `@contentful/experiences-react` is now the server surface. These names moved to
`@contentful/experiences-react/client`: `ClientExperienceRenderer`, `ExperienceRenderer`,
`useExperience`, `useContentfulComponent`, `useContentfulExperienceTemplate`, `useDesignValues` and
`useExperiencePlan`.

```tsx
// Before
import { useDesignValues, ClientExperienceRenderer } from '@contentful/experiences-react';

// After
import { useDesignValues, ClientExperienceRenderer } from '@contentful/experiences-react/client';
```

The matching types moved with them: `ExperienceRendererProps`, `ClientExperienceRendererProps`,
`ExperiencePlanResolveOptions`, `UseExperiencePlanOptions` and `UseExperiencePlanResult`.

`fetchExperience`, `fetchDestinationSitemap`, `ServerExperienceRenderer`, `EventBuilder`,
`DebugExperience` and `MissingComponent` stay on the root entry. `ServerExperienceRenderer` is not
exported from `/client`.

### Preview client options

`ClientOptions.preview` and `ClientOptions.previewToken` are removed from `fetchExperience` and
`fetchDestinationSitemap`. Choose the token and host yourself:

```ts
// Before
fetchExperience(selector, { accessToken, previewToken, preview: isPreview }, resolveOptions);

// After
import { PREVIEW_HOST } from '@contentful/experiences-react';
fetchExperience(
  selector,
  isPreview ? { accessToken: previewToken, host: PREVIEW_HOST } : { accessToken },
  resolveOptions
);
```

### Renderers add a boundary element

Both renderers now wrap their output in one element and inject tracking attributes into your
registered components. This happens even when you do not use personalization.

```html
<!-- Before: your components only -->
<section class="card">…</section>

<!-- After -->
<div data-ctfl-attribution="…" style="display: contents">
  <section class="card">…</section>
</div>
```

Forward the injected attributes to the outermost HTML element of every registered component.
Without them, views and clicks are not attributed.

```tsx
import type { HTMLAttributes } from 'react';

// Before
function Card({ title }: { title?: string }) {
  return (
    <article>
      <h3>{title}</h3>
    </article>
  );
}

// After
function Card({ title, ...rootProps }: { title?: string } & HTMLAttributes<HTMLElement>) {
  return (
    <article {...rootProps}>
      <h3>{title}</h3>
    </article>
  );
}
```

The boundary is a real DOM element even with `display: contents`. Check direct-child and positional
CSS selectors and DOM snapshots. Use the `as` and `rootProps` props to pick a different element,
for example `as="tbody"` inside a table. The element cannot be removed.

### Destination selectors

A Destination selector (`destinationId` with `path` or `nodeId`) now throws a `TypeError` before
any request when it defines `parameters` or `extensions`, including empty objects. Remove them
from shared defaults. Pass them only with `experienceId`.

### Redirects

- SDK-owned Next.js navigation accepts only root-relative paths. External URLs, protocol-relative
  URLs, backslashes and tab or newline characters become managed content errors instead of
  navigating.
- An exception thrown synchronously inside `onRedirect` becomes a managed error.
- The explicit server `Experience` can return `null` when a redirect target is rejected.

### Plans

`plan.personalization.profileId` is replaced by `plan.personalization.profile`, the full XDA
profile. Read the ID from `plan.personalization?.profile.id`. Hand-written payloads in tests that
set `extensions.personalization.profile` to `{ id }` must provide a full profile.

### Personalization events are committed

Events passed in `personalization.events` to `fetchExperience` now send `preflight: false`, so they
are committed to the visitor profile. Before, XDA's default only evaluated them. Pass
`preflight: true` in that `personalization` object to keep evaluation-only behavior.

### Event builder types

`EventBuilder.buildPageView()` returns `context.page` as optional. Code that destructures
`event.context.page` must handle `undefined`.

## 2. Client-side rendering

The imports change as in section 1. Nothing else is required. A hand-written fetch effect
around `ClientExperienceRenderer` keeps working. To drop that code, see
[Managed client-side rendering](#managed-client-side-rendering-optional).

## 3. Live Preview

- `useLivePreview`, `useLivePreviewExperience`, `fetchPreviewSession` and the Preview Session
  type re-exports are no longer exported from `@contentful/experiences-react`. Import
  `fetchPreviewSession`, `createLivePreviewClient`, `LivePreviewConnectionError`,
  `PreviewSessionFetchError` and `PREVIEW_WEBSOCKET_HOST` from the optional
  `@contentful/experiences-live-preview` package, and add it to your dependencies. The React
  package no longer depends on it. Managed loading handles Preview Sessions when `preview` is
  configured.
- The old hooks have no direct replacement. The [AI migration prompt](./ai-migration-prompt.md)
  includes a local `useLivePreview` hook with the same options and result.
- `@contentful/experiences-node` and `@contentful/experiences-web` export a different type named
  `PreviewSessionOptions` (`{ sessionId, resourceResolution?, sessionHost? }`). Import the old
  shape from `@contentful/experiences-live-preview`.
- The `isPreview` option is removed. Preview mode now comes from the configured `preview`
  integration plus a nonempty `preview_session_id`. In the browser the SDK reads it from the URL.
  `sdk.isPreview` is read-only.
- An undefined Preview override now inherits the configured value instead of clearing it.
- The Web SDK detects `preview_session_id` only when `preview` is configured. Without it, pages
  opened from Live Preview send events. Add `preview: { accessToken }` with a browser-safe preview
  token, or `preview: { host }` for a proxy.
- `preview: true` is removed from the Node and Web `fetchExperience` and `fetchByDestination*`
  options. For draft reads outside a Preview Session, call the free `fetchExperience` with
  `{ accessToken: previewToken, host: PREVIEW_HOST }`.

```ts
// Before (Node)
const request = sdk.forRequest({ isPreview: Boolean(sessionId) });

// After (Node)
const request = sdk.forRequest({ preview: { sessionId: sessionId ?? '' } });
```

## 4. Node and Web runtimes

### Server-to-browser handoff

`prepareRequestHandoff()` is replaced by `request.fetchExperienceForHandoff()`. It fetches the
Experience, evaluates the initial events without committing them, and returns the handoff and the
plan together. `createRequestHandoffFromData`, `PrepareRequestHandoffOptions`,
`PrepareRequestHandoffResult` and `InitialPersonalizationEvent` are removed from the Node package.

- `prepareRequestHandoff` always previewed a page. The new method adds none, so end
  `personalization.events` with a `{ type: 'page' }` event.
- Errors are returned in `error`, not thrown. `handoff` is still returned when `error` is set.
- `routeKey` must start with `/`.
- Replace `InitialPersonalizationEvent` with `NonNullable<PersonalizationOptions['events']>[number]`.
  `PreparedPersonalizationEvent` is a different type.
- Web `hydrateHandoffState` is no longer public. Use `hydrateAndTrackCurrentPage(handoff, { routeKey })`.
  It no longer sends a fallback page view on its own, so pass `buildPayload: () => ({})` to keep
  the old behavior.

```ts
// Before
const { handoff } = await request.prepareRequestHandoff({
  routeKey,
  initialEvents: [{ type: 'track', event: 'experience_rendered' }],
  page: { properties: { title: 'Chairs' } },
});

// After
const { handoff, plan, error } = await request.fetchExperienceForHandoff(
  { experienceId, personalization: { events } },
  { config: experienceConfig },
  { routeKey }
);
```

### Events

- Use Node request methods (for example `request.page()`) or Web instance methods. The Runtime
  event factory overload, `EventBindings`, `EventDispatch`, `DirectEventBindings`, the
  `requireProfile` option and Web's `eventEmissionActive` hook are removed. The Web type
  `RuntimeEventMethods` is now `EventMethods`.
- An event the visitor has not consented to returns before its context is built or validated.
- Web Analytics events without a complete profile return `{ accepted: false }`.
- `DestinationPreviewNotSupportedError` is removed.
- `buildPreparedEvents` and `BuildPreparedEventsOptions` are removed from the runtime package.
- Destination fetches on the Node and Web SDKs now send the request or SDK locale. Pass `locale`
  explicitly if Destination pages must stay on the default locale.
- When the offline Personalization queue is full, it now evicts the oldest queued event. Before,
  it refused the new call.

## 5. Custom implementations

Custom `ExperiencesNodeRequest`, `CoreStates` and `Signals` implementations must supply the new
`destroy` and preview members.

## 6. What is new (not breaking)

- `@contentful/experiences-nextjs`: App Router and Pages Router bindings, a request handler
  (middleware), and handoff between server and browser. See the
  [Next.js adapter README](../packages/adapter-nextjs/README.md).
- Managed React: `createExperiences`, `ExperiencesRoot`, `Experience` and state and action hooks.
  See the [React adapter README](../packages/adapter-react/README.md).
- Optional React Router and TanStack Router bindings. `react-router-dom` is an optional peer
  dependency.

### Managed client-side rendering (optional)

```tsx
// Before: a fetch effect, loading and error state, redirect handling, and no tracking
useEffect(() => {
  fetchExperience({ spaceId, destinationId, path }, { accessToken }, { config }).then(/* … */);
}, [path]);

// After
const { ExperiencesRoot, Experience } = createExperiences({ config: experienceConfig });

<ExperiencesRoot spaceId={spaceId} delivery={{ accessToken }} routeKey={path}>
  <Experience destinationId={destinationId} path={path} loadingFallback={<p>Loading…</p>} />
</ExperiencesRoot>;
```

## 7. Moving a Next.js app to `@contentful/experiences-nextjs`

`@contentful/experiences-nextjs` is the recommended way to use the SDK with Next.js. It loads one
Experience per request and handles redirects, not-found, the page event, consent, the visitor
identity cookie and Live Preview. `@contentful/experiences-react` remains the package for React apps
that do not use Next.js.

### Requirements

- `next` 15.5 or a later 15.x release, `react` and `react-dom` 19.
- `@contentful/experiences-live-preview` if you use Live Preview.
- Remove `@contentful/experiences-react` and `@contentful/experiences-web` from your dependencies
  once nothing imports them. The Next.js package depends on them.

### Imports

| Before                                          | After                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------- |
| `@contentful/experiences-react`                 | `@contentful/experiences-nextjs/server`                             |
| `@contentful/experiences-react/client`          | `@contentful/experiences-nextjs/client`                             |
| `@contentful/experiences-react/custom-renderer` | `@contentful/experiences-nextjs/custom-renderer`                    |
| `@contentful/experiences-web`                   | State and action hooks from `@contentful/experiences-nextjs/client` |

The package root exports nothing. Always import a subpath. The registry module and registered
components import from `/client`, because the managed setup also renders them in the browser.
`/server` loads the Node SDK, so import it only from server-only files.

### Steps

1. **Bind the configuration once.**
   - Create a client module with `bindAppRouterClientExperiences` and a server module with
     `bindAppRouterServerExperiences`.
   - Pass the client module's `ExperiencesRoot` and `Experience` to the server binding.
   - Move each route's selector logic into the server binding's `request.experience` function,
     which receives the request URL.

   See the [App Router setup](../packages/adapter-nextjs/README.md#app-router) and
   [`examples/nextjs`](../examples/nextjs).

2. **Add `middleware.ts`** with `createExperiencesContextHandler()`. Its matcher must cover every
   route that renders the bound components. The Pages Router does not need it.
3. **Replace each route's fetch and renderer code** with `<ExperiencesRoot><Experience /></ExperiencesRoot>`
   and `export const dynamic = 'force-dynamic'`.
   - The bound `Experience` handles not-found and Destination redirects, so remove that code.
   - Remove `generateStaticParams` and static caching from these routes.
4. **Live Preview:** configure `preview` in both bindings, with `createLivePreviewClient` in the
   client module, and delete `fetchPreviewSession` branches and Live Preview client components.
   Preview activates when the URL has a `preview_session_id`. A draft preview outside Live Preview
   (for example `draftMode()` with a Preview API token) has no managed equivalent. Keep it as an
   explicit `fetchExperience` with `{ accessToken: previewToken, host: PREVIEW_HOST }`.
5. **Web SDK:** delete any `new ContentfulExperiences()` from `@contentful/experiences-web`.
   - `ExperiencesRoot` creates the only Web SDK instance on the page.
   - Use `useExperiencesActions`, `useConsentState`, `useProfileState` and the other state hooks
     inside the root instead.
   - The root sends the initial page event, so remove code that sent one on load.
6. **Personalization events:** remove page events the app built for `personalization.events`.
   Customize the SDK-built page with `request.pagePayload`. The managed setup sends a page event on
   every request. Return `personalization: { events: [] }` in a route's selector to send none.
7. **Browser credentials:** the client module needs browser-visible credentials
   (`NEXT_PUBLIC_*`). Use a delivery token scoped for public use, or a proxy `host`.

For the Pages Router, use `bindPagesRouterServerExperiences` in `getServerSideProps` and
`bindPagesRouterExperiences` in a client module, and render `ExperiencesRoot` in `_app`. See the
[Pages Router setup](../packages/adapter-nextjs/README.md#pages-router).

Section 1 still applies: registered components must forward the injected tracking attributes.
