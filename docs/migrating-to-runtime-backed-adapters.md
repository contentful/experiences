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

| Your app                                                               | Apply sections |
| ---------------------------------------------------------------------- | -------------- |
| React or Next.js, server rendering only (`fetchExperience` + renderer) | 1              |
| React client-side rendering (Vite, SPA)                                | 1, 2           |
| Uses Live Preview                                                      | 3              |
| Uses `@contentful/experiences-node` or `-web` directly                 | 4              |
| Implements its own Node request, `CoreStates` or `Signals`             | 5              |

Moving to the managed React or Next.js APIs is optional. See [What is new](#6-what-is-new-not-breaking).

## 1. Rendering

### Client APIs moved to `/client`

The root entry of `@contentful/experiences-react` is now the server surface. These names moved to
`@contentful/experiences-react/client`: `ClientExperienceRenderer`, `ExperienceRenderer`,
`useExperience`, `useContentfulExperienceTemplate`, `useDesignValues` and `useExperiencePlan`.
`useContentfulComponent` is replaced by `useExperienceNode` (also from `/client`); its `contentful`
field is the raw payload.

```tsx
// Before
import { useDesignValues, ClientExperienceRenderer } from '@contentful/experiences-react';

// After
import { useDesignValues, ClientExperienceRenderer } from '@contentful/experiences-react/client';
```

`fetchExperience`, `fetchDestinationSitemap`, `ServerExperienceRenderer`, `EventBuilder`,
`DebugExperience` and `MissingComponent` stay on the root entry.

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
CSS selectors and DOM snapshots. Use the `wrapper` prop (`wrapper={{ as: 'tbody' }}`) to pick a different element, or
`wrapper={false}` to draw none. The standard wrapper is on by default.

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

The plan exposes the full XDA profile at `personalization.profile`.

## 2. Client-side rendering

The imports change as in section 1. Nothing else is required. A hand-written fetch effect
around `ClientExperienceRenderer` keeps working. To drop that code, see
[Managed client-side rendering](#managed-client-side-rendering-optional).

## 3. Live Preview

- `useLivePreview`, `useLivePreviewExperience`, `fetchPreviewSession` and the Preview Session
  type re-exports are no longer exported from `@contentful/experiences-react`. Import
  `fetchPreviewSession`, `createLivePreviewClient`, `LivePreviewConnectionError`,
  `PreviewSessionFetchError` and `PREVIEW_WEBSOCKET_HOST` from the optional
  `@contentful/experiences-live-preview` package. Managed loading handles Preview Sessions when
  `preview` is configured.
- The `isPreview` option is removed. Preview mode now comes from the configured `preview`
  integration plus a nonempty `preview_session_id`. In the browser the SDK reads it from the URL.
  `sdk.isPreview` is read-only.
- An undefined Preview override now inherits the configured value instead of clearing it.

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
