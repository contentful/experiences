# AI migration prompt

This prompt walks an AI coding assistant (Claude Code, Cursor, Copilot Chat, …) through upgrading an
app to the runtime-backed adapters. Next.js apps move to `@contentful/experiences-nextjs`. Other apps
keep their package and get the smallest change that keeps them working. The prompt applies the
changes in the [migration guide](./migrating-to-runtime-backed-adapters.md), asks you when a change
needs a decision, and ends with a list of things to test by hand.

Review the changes it makes like any other pull request.

To use it, open your assistant at the root of your project and paste everything inside the block
below.

````markdown
You are upgrading this codebase to the latest Contentful Experiences SDK release, which introduced the **runtime-backed adapters**. It applies to apps on `@contentful/experiences-react` 0.16.x, `@contentful/experiences-node` 0.9.x, `@contentful/experiences-web` 0.10.x, `@contentful/experiences-svelte` 0.14.x or `@contentful/experiences-angular` 0.9.x.

- **Next.js apps** move to the new `@contentful/experiences-nextjs` package and its managed setup (Step 3). This is the recommended way to use the SDK with Next.js.
- **Other apps** keep their current package. Make the smallest set of changes that keeps the app working with the same behavior, and do not adopt new optional APIs (managed `Experience`, `ExperiencesRoot`, router bindings) unless I ask.

Work through the steps in order. After each step, tell me what you changed in one or two lines.

## Ground rules

1. Only change code that uses `@contentful/experiences-*` packages, plus the component files registered with the SDK. Also update code comments and project docs (README, `.env.example`) that describe the old API.
2. When a change needs a decision you cannot make from the code (marked **ASK** below), stop and ask me. If I am not available, leave a `// TODO(experiences-migration): <what to decide>` comment and continue. If that leaves a type error, leave it and list it in the final report. Do not stub around it.
3. Never spread every prop onto a DOM element. Registered components receive design and content props in camelCase, and React will warn or render invalid attributes.
4. Do not invent APIs. If a name is not in this prompt and you cannot find it in `node_modules/@contentful/experiences-*`, ask.

## Step 1: Inventory

1. List every `@contentful/experiences-*` package in `package.json` files and its current version.
2. List every file that imports from them, grouped by package.
3. Find the component registry: objects passed as `components` / `experienceTemplates` in the SDK `config`, and calls to `defineComponent` / `defineExperienceTemplate`. List each registered component file.
4. Note the framework (Next.js App Router, Next.js Pages Router, Vite or another SPA, Node server, other) and whether files are server or client components.
5. For Next.js apps, also list:
   - every route that renders an Experience, and how it picks the Experience (route params, a Destination path, query strings);
   - any Live Preview or draft-mode code;
   - any place the app creates its own `ContentfulExperiences` from `@contentful/experiences-web`;
   - any existing `middleware.ts`;
   - the installed `next` and `react` versions.

## Step 2: Dependencies

For a Next.js app, skip this step and follow 3a instead.

1. Update every `@contentful/experiences-*` dependency to the latest version. Skip this if the existing range already resolves to it.
2. If the code uses any Live Preview API (see Step 6), add `@contentful/experiences-live-preview` as a direct dependency. The React package no longer pulls it in.
3. If the code imports an `@contentful/experiences-*` package that `package.json` does not list, add it.
4. Install.
5. If the app imports `@contentful/experiences-web` directly **and** uses `@contentful/experiences-react`, run `npm ls @contentful/experiences-web` (or your package manager's equivalent) and make sure only one version is installed, the one React depends on. Two copies will throw at runtime, because the Web SDK allows one instance per page.

## Step 3: Next.js apps: move to `@contentful/experiences-nextjs`

Skip this step if the app is not a Next.js app.

`@contentful/experiences-nextjs` loads the Experience for each request and handles redirects and not-found. It also handles personalization, the page event, consent, the visitor identity cookie and Live Preview. Move the app to its managed setup. The rest of this step replaces the app's own fetch, render, Live Preview and Web SDK code, so do this step first. After it, continue with Step 4. For a Next.js app, Steps 4 to 6 and Step 10 then only apply to code this step did not replace. Step 7 (forwarding tracking attributes in registered components) still applies to every registered component.

### 3a. Requirements and dependencies

1. The package needs `next` 15.5 or a later 15.x release, plus `react` / `react-dom` 19. If the app is on an older version, upgrade it. If that is not possible, or the app is on Next.js 16 or later, **ASK**. In that case, stay on `@contentful/experiences-react`: skip the rest of this step and do Step 2 instead.
2. Add `@contentful/experiences-nextjs`.
3. If the app uses Live Preview (Step 1), add `@contentful/experiences-live-preview`.
4. When this step is done, remove `@contentful/experiences-react` and `@contentful/experiences-web` from `package.json` if nothing imports them any more. The Next.js package depends on them itself.
5. If `next.config` lists `@contentful/experiences-*` packages in `transpilePackages` or `serverExternalPackages`, replace the removed packages with `@contentful/experiences-nextjs` (and `@contentful/experiences-live-preview` if added).
6. Install.

### 3b. Imports

Never import from the package root (`'@contentful/experiences-nextjs'`). It exports nothing.

| Old import                                      | New import                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------- |
| `@contentful/experiences-react`                 | `@contentful/experiences-nextjs/server`                             |
| `@contentful/experiences-react/client`          | `@contentful/experiences-nextjs/client`                             |
| `@contentful/experiences-react/custom-renderer` | `@contentful/experiences-nextjs/custom-renderer`                    |
| `@contentful/experiences-web`                   | Replaced by hooks from `@contentful/experiences-nextjs/client` (3h) |

Names do not change. Choose the entry by where the file runs:

- The registry module, registered components and anything else imported by a `'use client'` module import from `/client`. That includes `defineComponent`, `defineExperienceTemplate`, `toCss`, `useDesignValues` and types such as `Config` and `Components`.
- Server-only files import from `/server`. `/server` loads the Node SDK, so never import it into client code.

### 3c. Registry

The managed setup renders the Experience with your registry in the browser, so the registry module and every registered component must be importable from a `'use client'` module. **ASK** if a registered component is an async server component or imports server-only code.

### 3d. Client binding module

Create `lib/experiences-client.tsx` (adapt the path to the project's layout):

```tsx
'use client';

import { bindAppRouterClientExperiences } from '@contentful/experiences-nextjs/app-router/client';
import { createLivePreviewClient } from '@contentful/experiences-live-preview'; // only with Live Preview

import { experienceConfig } from '@/lib/experience-config'; // the existing registry

const previewToken = process.env.NEXT_PUBLIC_CPA_TOKEN?.trim();

const binding = bindAppRouterClientExperiences({
  config: experienceConfig,
  spaceId: process.env.NEXT_PUBLIC_SPACE_ID!,
  environmentId: process.env.NEXT_PUBLIC_ENVIRONMENT_ID ?? 'master',
  locale: 'en-US',
  delivery: { accessToken: process.env.NEXT_PUBLIC_CDA_TOKEN! },
  // Only with Live Preview:
  preview: previewToken
    ? { accessToken: previewToken, createClient: createLivePreviewClient }
    : undefined,
});

export const { ExperiencesRoot, Experience } = binding.request;
```

These values are shipped to the browser.

- **Client module identity:** when the server binding injects client components (as in 3e), the client module must set `spaceId`, `environmentId` and `delivery` itself. The server binding's `browser` option is only used without injected components, so leave it out.
- **Default:** use a delivery token scoped for public use.
- **No public token:** if the team cannot expose one, use `delivery: { host: '<proxy URL>' }` with a server-side proxy instead. **ASK** if neither is available.
- **Env vars:** add the `NEXT_PUBLIC_*` variables to `.env.example`.
- **Preview token:** `NEXT_PUBLIC_CPA_TOKEN` is a Preview API token in the browser bundle. **ASK** before adding it. The alternative is `preview: { host: '<proxy URL>', createClient: createLivePreviewClient }` with a server-side proxy.
- **Locale:** use the app's existing default locale. If the app relied on the space's default locale, leave `locale` out of both bindings.
- **Env vars in templates:** the templates use `!` on environment variables for brevity. Follow the app's existing env handling instead, if it has one.

### 3e. Server binding module

Create `lib/experiences-server.tsx`. It binds the configuration once for the whole app.

```tsx
import 'server-only';

import { bindAppRouterServerExperiences } from '@contentful/experiences-nextjs/app-router/server';
import { createPrivateFetch } from '@contentful/experiences-nextjs/server';

import {
  ExperiencesRoot as ClientRoot,
  Experience as ClientExperience,
} from '@/lib/experiences-client';
import { experienceConfig } from '@/lib/experience-config';

const previewToken = process.env.CPA_TOKEN?.trim();

export const binding = bindAppRouterServerExperiences(
  {
    spaceId: process.env.SPACE_ID!,
    environmentId: process.env.ENVIRONMENT_ID ?? 'master',
    locale: 'en-US',
    // Keeps personalized responses out of shared caches.
    delivery: { accessToken: process.env.CDA_TOKEN!, fetch: createPrivateFetch() },
    preview: previewToken ? { accessToken: previewToken } : undefined, // only with Live Preview
    config: experienceConfig,
    consent: { server: false }, // replace if the app has a server-side consent policy
    request: {
      // Return the selector for the current request (see below).
      experience: ({ requestUrl }) => {
        const url = new URL(requestUrl);
        return { destinationId: process.env.DESTINATION_ID!, path: url.pathname };
      },
      resolveOptions: { debug: false },
    },
  },
  { request: { ExperiencesRoot: ClientRoot, Experience: ClientExperience } }
);

export const { ExperiencesRoot, Experience } = binding.request;
```

- **`request.experience`** receives `{ requestUrl }` and returns exactly one selector: `{ experienceId }`, `{ destinationId, path }` or `{ destinationId, nodeId }`.
  - **Port the existing logic.** Move each route's selector logic into this one function, using the URL path and query. For example, `/experiences/[id]` becomes an `experienceId` read from the path, and a catch-all route becomes a Destination `path`.
  - **Extra options:** `locale` may be added to any selector. `parameters` and `extensions` are only allowed with `experienceId`.
  - **Several routes:** one function serves every route, so branch on `url.pathname`. For example, return `{ experienceId }` for `/experiences/<id>` and `{ destinationId, path: url.pathname }` for everything else, including `/`.
  - **Query options:** read query-driven options such as `?locale` or `?parameters` from `url.searchParams` inside the same function. Pass to the selector only what the old code passed to the fetch.
- **`resolveOptions`** carries what the old `resolveOptions` passed besides `config`, such as `debug` and `metadata`. It can be an object, or a function of `{ requestUrl }` when the values depend on the request. If you pass `metadata`, also set `request.metadataKeys` to the metadata keys the browser may see.
- **One Experience per request:** the binding loads one primary Experience per request. If a page renders more than one Experience, **ASK**.

### 3f. Middleware

Add `middleware.ts` at the project root, or in `src/` if the app uses it:

```ts
import { createExperiencesContextHandler } from '@contentful/experiences-nextjs/request-handler';

export const middleware = createExperiencesContextHandler();
export const config = {
  runtime: 'nodejs',
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
```

- **Matching routes:** the matcher must match every route that renders the bound components. Otherwise those routes return HTTP 500 ("Configure the Experiences request handler…").
- **Existing middleware:** if the app already has a `middleware.ts`, **ASK** how to combine them.

### 3g. Pages

In every route that rendered an Experience, replace the fetch and renderer code with the bound components:

```tsx
// Before
const plan = await fetchExperience(selector, clientOptions, { config, debug });
return <ServerExperienceRenderer experience={plan} config={config} />;

// After
import { ExperiencesRoot, Experience } from '@/lib/experiences-server';

export const dynamic = 'force-dynamic';

export default function Page() {
  return (
    <ExperiencesRoot>
      <Experience />
    </ExperiencesRoot>
  );
}
```

- **Redirects and not-found:** delete the code that handled not-found (`NotFoundError`, `isNotFoundError`, `notFound()`) and Destination redirects for the Experience. The bound `Experience` calls Next's `notFound()` and `redirect()` itself.
- **Other content errors:** to show them, call `const result = await binding.request.loadExperience()` in the page and render `result.contentError`. The call is memoized, so it does not fetch twice.
- **Static generation:** remove `generateStaticParams` and static caching from these routes, because the managed setup renders per request. Report this in the final report as a behavior change.
- **`<ExperiencesRoot>` placement:** render it in the page, not in a layout that persists across routes.
- **Sitemap code:** remove `fetchDestinationSitemap` calls that only fed `generateStaticParams`.
- **Old preview code:** delete the old preview branches, including `fetchPreviewSession`, `previewToken` / `preview` fetch options, Live Preview client components, and local `useLivePreview` hooks. With `preview` configured in 3d and 3e, the managed setup detects `preview_session_id` in the URL and updates the page live.
- **Draft preview outside Live Preview:** this covers any preview that is not a Live Preview session, for example Next.js `draftMode()` or a `?preview=true` flag that reads the Preview API. The managed setup has no equivalent, so **ASK**. Until it is decided, keep that branch as an explicit `fetchExperience` with the Preview API (Step 5) rendered with `ServerExperienceRenderer` from `/server`, outside `<ExperiencesRoot>`. That branch has no tracking.

### 3h. Code that used the Web SDK directly

Delete any `new ContentfulExperiences(...)` from `@contentful/experiences-web`. The page may only have one Web SDK instance, and `ExperiencesRoot` creates it. Use these hooks from `@contentful/experiences-nextjs/client` in client components rendered inside `<ExperiencesRoot>`:

- `useExperiencesActions()` returns the action methods. The old Web SDK methods map to these names:

  | Old Web SDK method | Action            |
  | ------------------ | ----------------- |
  | `consent()`        | `setConsent()`    |
  | `identify()`       | `identifyUser()`  |
  | `page()`           | `trackPageView()` |
  | `track()`          | `trackEvent()`    |
  | `reset()`          | `resetUser()`     |
  | `flush()`          | `flushEvents()`   |

  `setLocale`, `trackView`, `trackClick`, `trackHover` and `trackFlagView` keep their names.

- To read state, use `useConsentState()`, `usePersistenceConsentState()`, `useProfileState()`, `useEventStreamState()` and `useBlockedEventStreamState()`.
  - The two stream hooks return only the latest event. Keep your own list if the UI shows a history.
  - `BlockedEvent` is no longer importable. Use `ReturnType<typeof useBlockedEventStreamState>` if you need the type.
- **Components in a layout:** a component that used the Web SDK from a layout must move into the pages, inside `<ExperiencesRoot>`, because the root cannot live in a layout. It will then only appear on Experience pages. Report this.

The root sends the initial page event itself. Remove code that sent a page event on load.

### 3i. Personalization events

If the app built page events for `personalization.events` (for example with `EventBuilder.buildPageView`), remove that code. The managed setup builds and sends the page event.

- **Custom page properties:** add them with `request.pagePayload: ({ requestUrl, headers }) => ({ properties: { ... } })` in the server binding. Use `createPageContext` from `/server` to keep the standard properties. `pagePayload` can also set `locale` and `location`.
- **A page event on every request:** the managed setup sends one on every request, even if the old app only sent page events in some cases. Report this as a behavior change. To send none for a route, return `personalization: { events: [] }` in that route's selector.
- **Other events:** for other initial events (`identify`, `track`), **ASK**.

### 3j. Pages Router

For the Pages Router, use the same server and client configuration with these entries instead of 3d, 3e and 3g:

```tsx
// lib/experiences-server.tsx: imported only from getServerSideProps
import { bindPagesRouterServerExperiences } from '@contentful/experiences-nextjs/pages-router/server';
export const experiences = bindPagesRouterServerExperiences({
  /* same options as 3e, plus: */ origin: process.env.APP_ORIGIN!,
});

// lib/experiences-client.tsx
('use client');
import { bindPagesRouterExperiences } from '@contentful/experiences-nextjs/pages-router';
const binding = bindPagesRouterExperiences({/* same options as 3d */});
export const { ExperiencesRoot, Experience } = binding.request;

// pages/_app.tsx
export default function App({ Component, pageProps }: AppProps) {
  return (
    <ExperiencesRoot result={pageProps.result}>
      <Component {...pageProps} />
    </ExperiencesRoot>
  );
}

// a page
export const getServerSideProps: GetServerSideProps<{ result: RequestResult }> = async (
  context
) => {
  const result = await experiences.request.loadExperience(context);
  if (result.notFound) return { notFound: true };
  if (result.redirect) return { redirect: { destination: result.redirect.path, permanent: false } };
  return { props: { result } };
};
export default function Page() {
  return <Experience />;
}
```

- **Types:** `RequestResult` comes from `@contentful/experiences-nextjs/pages-router/server`.
- **Middleware:** the Pages Router does not need the middleware from 3f.

### 3k. Check the result

Before you continue, run the type checker and the build. Then confirm that:

- no file imports `@contentful/experiences-react` or `@contentful/experiences-web`;
- every Experience route renders the bound `ExperiencesRoot` and `Experience`;
- `middleware.ts` matches those routes;
- README and other project docs no longer point to deleted files or the old setup.

## Step 4: React client imports moved to `/client`

The root entry `@contentful/experiences-react` is now the server surface. These names moved to `@contentful/experiences-react/client`:

- `ExperienceRenderer`, `ClientExperienceRenderer`, `ExperienceRendererProps`, `ClientExperienceRendererProps`
- `useExperience`, `useContentfulComponent`, `useContentfulExperienceTemplate`, `useDesignValues`
- `useExperiencePlan`, `ExperiencePlanResolveOptions`, `UseExperiencePlanOptions`, `UseExperiencePlanResult`

**Detect:** imports from exactly `'@contentful/experiences-react'` that include any name above. If TypeScript reports another name missing from the root entry, check whether `/client` exports it; client-only APIs live there.

**Fix:** move those names to an import from `'@contentful/experiences-react/client'`. Keep everything else on the root import. `ServerExperienceRenderer` stays on the root (or `/server`) and is **not** exported from `/client`, so a file that needs both uses two import statements. Shared names (`defineComponent`, `fetchExperience`, `NotFoundError`, `toCss`, `EventBuilder`, `PREVIEW_HOST`, types like `PortableRenderPlan` and `ExperiencePayload`) are available from both entries.

```tsx
// Before
import { useDesignValues, toCss } from '@contentful/experiences-react';
// After
import { useDesignValues, toCss } from '@contentful/experiences-react/client';
```

## Step 5: Removed client options for preview content

`ClientOptions.preview` and `ClientOptions.previewToken` were removed from `fetchExperience` and `fetchDestinationSitemap` (React, Angular, Svelte and `@contentful/experiences-client`).

**Detect:** a second argument to `fetchExperience(` or `fetchDestinationSitemap(` that contains `previewToken` or `preview`.

**Fix:** choose the token and host yourself. This is what the SDK did internally before.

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

`accessToken` must be a `string`. If the preview token can be `undefined` (for example it comes from `process.env`), only take the preview branch when the token is set, and throw a clear error when preview is requested without it. 0.16.x threw in that case too. Do not use a non-null assertion (`!`).

If the old call also set `host`, keep that host for the preview branch. If the old code used `{ client, preview: true }`, or passed `environmentId` in a Destination selector or to `fetchDestinationSitemap`, **ASK**: those options were removed and there is no direct replacement.

## Step 6: Live Preview

These are no longer exported from `@contentful/experiences-react`: `useLivePreview`, `useLivePreviewExperience`, their `*Options`/`*Result` types, `fetchPreviewSession`, `LivePreviewConnectionError`, `PreviewSessionFetchError`, `PREVIEW_WEBSOCKET_HOST`, `LivePreviewClient`, `LivePreviewResult`, `PreviewSessionOptions`, `PreviewSessionClientOptions`, `PreviewSessionExperienceOptions`, `PreviewSessionResolveOptions`.

### 6a. Imports that moved

**Fix:** import `fetchPreviewSession`, `createLivePreviewClient`, `sendPreviewStatus`, `LivePreviewConnectionError`, `PreviewSessionFetchError`, `PREVIEW_WEBSOCKET_HOST` and the types `PreviewSessionOptions`, `LivePreviewClient`, `LivePreviewResult` from `@contentful/experiences-live-preview`. Signatures are unchanged. In `fetchPreviewSession({ spaceId, environmentId, sessionId }, { previewToken }, resolveOptions)`, both `sessionId` and `previewToken` must be a `string`. If TypeScript reports either as possibly `undefined`, add an explicit check before the call.

Important: `@contentful/experiences-node` and `@contentful/experiences-web` now export a **different** type also called `PreviewSessionOptions` (`{ sessionId, resourceResolution?, sessionHost? }`). Code that used the old shape (`{ spaceId, environmentId, previewToken, sessionId, … }`) must import it from `@contentful/experiences-live-preview`.

### 6b. `useLivePreview` / `useLivePreviewExperience`

There is no replacement hook in the adapter. To keep the exact old behavior, add this local hook (for example `lib/use-live-preview.ts`, marked `'use client'`) and point existing call sites at it. Its options and result match the old hooks.

```tsx
'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  createLivePreviewClient,
  sendPreviewStatus,
  type LivePreviewResult,
  type PreviewSessionOptions,
} from '@contentful/experiences-live-preview';
import {
  useExperiencePlan,
  type ExperiencePayload,
  type PortableRenderPlan,
  type UseExperiencePlanOptions,
} from '@contentful/experiences-react/client';

export interface UseLivePreviewExperienceOptions {
  previewSessionOptions?: PreviewSessionOptions;
  initialPayload?: ExperiencePayload;
}

export function useLivePreviewExperience({
  previewSessionOptions: o,
  initialPayload,
}: UseLivePreviewExperienceOptions): LivePreviewResult {
  const client = useMemo(
    () => (o ? createLivePreviewClient(o, initialPayload) : undefined),
    // Recreate only when the session identity changes.
    [
      o?.spaceId,
      o?.environmentId,
      o?.previewToken,
      o?.sessionId,
      o?.resourceResolution,
      o?.sessionHost,
      o?.debug,
    ]
  );
  const empty = useMemo(() => {
    const result: LivePreviewResult = { data: initialPayload, error: undefined };
    return { getResult: () => result, subscribe: () => () => undefined };
  }, [initialPayload]);
  const source = client ?? empty;
  const result = useSyncExternalStore(source.subscribe, source.getResult, source.getResult);
  useEffect(() => {
    if (!client) {
      sendPreviewStatus('static');
      return undefined;
    }
    return client.subscribeStatus(sendPreviewStatus);
  }, [client]);
  return result;
}

export interface UseLivePreviewOptions extends UseLivePreviewExperienceOptions {
  initialPlan?: PortableRenderPlan;
  resolveOptions: UseExperiencePlanOptions['resolveOptions'];
}

export function useLivePreview({
  previewSessionOptions,
  initialPayload,
  initialPlan,
  resolveOptions,
}: UseLivePreviewOptions) {
  const live = useLivePreviewExperience({ previewSessionOptions, initialPayload });
  const plan = useExperiencePlan({ payload: live.data, initialPlan, resolveOptions });
  return { data: plan.data, error: live.error };
}
```

Check the installed type of `UseExperiencePlanOptions` before using it. If `resolveOptions` is not a field on it, type the option with the same type the old call site passed. If the project uses `eslint-plugin-react-hooks`, it may flag the `useMemo` dependency list. The list is intentional, so add `// eslint-disable-next-line react-hooks/exhaustive-deps` above it only when that plugin is configured. `eslint-config-next` includes it. Otherwise the unknown rule breaks the lint step.

Only if I ask for it, replace the hook with the managed path instead (`createExperiences` + `ExperiencesRoot` with `preview={{ accessToken, createClient: createLivePreviewClient }}`). That adds the Web SDK, consent and event tracking to the page.

## Step 7: Renderer output and registered components

These are DOM changes. TypeScript will not catch them.

### 7a. Boundary element

`ServerExperienceRenderer` and `ClientExperienceRenderer` now wrap their output in one element:

```html
<div data-ctfl-attribution="…" style="display: contents">…your components…</div>
```

The element is always present and cannot be removed.

**Detect and fix:**

- **Renderers inside `<table>`, `<tbody>`, `<ul>`, `<ol>`, `<dl>` or `<select>`.** A `div` is invalid there. Pass `as="tbody"` (or `ul`, …) to the renderer.
- **CSS that targets the renderer's direct children or their position.** Look for selectors like `> *`, `:first-child`, `:nth-child`, `+` and `~` aimed at the renderer's parent. Update them for the extra level.
- **DOM snapshot tests.** Update them to include the wrapper.
- **Manual wrappers.** Remove any wrapper you added yourself that spreads `getTrackingAttributes(plan.attribution)` around a renderer. The renderer now does this.

### 7b. Forward tracking attributes in registered components

The renderers now pass `data-ctfl-*` props (for example `data-ctfl-scopes`, `data-ctfl-track-views`) to every registered component. A component must put them on its outermost HTML element, or views and clicks are not attributed. Nothing warns when this is missing.

For each registered component **and Experience Template** from Step 1:

1. Find the outermost HTML element it renders.
   - If it picks between roots (for example `<a>` or `<button>`), forward the props on each one.
   - If one element wraps another (for example `<a><button/></a>`), the outer one is the root.
   - If it returns `null`, leave that branch alone.
2. Forward only the `data-ctfl-*` props to it. If the component destructures its props in the signature, take `props` as a whole and destructure inside the body, as in the example below. The helper is a plain function, so client and server components can both import it. Use this helper once (for example in `lib/tracking-props.ts`) and import it in each component:

```ts
export function trackingProps(props: object): Record<`data-ctfl-${string}`, unknown> {
  return Object.fromEntries(
    Object.entries(props).filter(([key]) => key.startsWith('data-ctfl-'))
  ) as Record<`data-ctfl-${string}`, unknown>;
}
```

```tsx
// Before
export function Card({ title, backgroundColor }: CardProps) {
  return (
    <article style={{ background: backgroundColor }}>
      <h3>{title}</h3>
    </article>
  );
}

// After
export function Card(props: CardProps) {
  const { title, backgroundColor } = props;
  return (
    <article {...trackingProps(props)} style={{ background: backgroundColor }}>
      <h3>{title}</h3>
    </article>
  );
}
```

- **styled-components or other wrappers:** pass the props to the styled element. It forwards `data-*` attributes to the DOM.
- **Fragments, multiple roots, portals, SVG-only output:** **ASK**. The SDK supports a `root: { prop: '<name>' }` registration option for these cases.
- **Manual spreads that are now duplicates:** remove any `{...getTrackingAttributes(useContentfulComponent()?.attribution)}` spread you added yourself.

If the app imports from `@contentful/experiences-react/custom-renderer`, your renderer must now add one container element per plan that spreads `getTrackingAttributes(plan.attribution ?? { scopes: {} })`. **ASK** before changing it.

## Step 8: Plan and selector changes

1. **`plan.personalization.profileId` was replaced.** It is now `plan.personalization.profile`, the full profile object.
   - Replace reads of `.personalization?.profileId` with `.personalization?.profile.id`.
   - Hand-written `ExperiencePayload` objects in tests that set `extensions.personalization.profile` to `{ id }` must now provide a full profile, or use a cast.
2. **Destination selectors are validated before any request.** A selector with `destinationId` plus `path` or `nodeId` throws `TypeError` before any request when:
   - it also has `parameters` or `extensions` (even `{}`);
   - it has `experienceId`;
   - `path` does not start with `/`;
   - a value is an empty string.

   Look for shared default objects spread into Destination calls, and paths built from route params without a leading `/`. Fix the inputs.

3. **Remove `DestinationPreviewNotSupportedError`.** Delete its imports and any `instanceof` branches. It was never thrown in 0.16.x.
4. **`EventBuilder.buildPageView()` returns `context.page` as optional.** Code that destructures `event.context.page` now fails to type-check. If the code built the page object itself, use that object when `context.page` is missing (`event.context.page ?? page`).

## Step 9: Node SDK (`@contentful/experiences-node`)

Skip this step if the app does not import it.

### 9a. `forRequest({ isPreview })` was removed

Preview now requires SDK-level preview config plus a session ID.

```ts
// Before
const sdk = new ContentfulExperiences({ spaceId, environmentId, delivery: { accessToken } });
const request = sdk.forRequest({ isPreview: Boolean(sessionId) });

// After
const sdk = new ContentfulExperiences({
  spaceId,
  environmentId,
  delivery: { accessToken },
  preview: { accessToken: previewToken },
});
const request = sdk.forRequest({ preview: { sessionId: sessionId ?? '' } });
```

- **Without the SDK `preview` config, preview never activates and events are sent from editor previews.** If the code has no preview token available, **ASK**.
- If the server never passed `isPreview` and does not serve pages opened from Live Preview, no change is needed here.
- If `isPreview: true` was used for anything other than a Live Preview session (for example a staging site), **ASK**. That use has no equivalent.

### 9b. `request.prepareRequestHandoff()` was removed

Use `request.fetchExperienceForHandoff()`. It fetches the Experience and builds the handoff in one call, so merge the separate fetch into it.

If the server called `prepareRequestHandoff` but never fetched an Experience (for example a server that only hands identity to the browser), **ASK** which Experience or Destination the request should load. The new call always fetches content, and the Node SDK has no handoff-only method. Leave the old call in place with the TODO.

```ts
// Before
const { handoff } = await request.prepareRequestHandoff({
  routeKey,
  initialEvents: [{ type: 'track', event: 'experience_rendered' }],
  page: { properties: { title } },
});
const plan = await request.fetchExperience({ experienceId }, { config });

// After
const { handoff, plan, redirect, error } = await request.fetchExperienceForHandoff(
  {
    experienceId,
    personalization: {
      events: [
        { type: 'track', event: 'experience_rendered' },
        { type: 'page', properties: { title } },
      ],
    },
  },
  { config },
  { routeKey }
);
if (error) throw error;
```

- **Moved options:** map `initialEvents` to `personalization.events`, then always end the list with one page event: `{ type: 'page', ...page }` if `page` was passed, otherwise `{ type: 'page' }`. The old method always previewed a page; the new one adds none on its own.
- **Errors and redirects:** errors are returned in `error`, not thrown. `handoff` is still returned when `error` is set. If the page renders the Experience, handle `error` the way the old fetch errors were handled. If the server only needs the handoff, log `error` and keep using `handoff` instead of throwing. Handle `redirect` for Destination selectors.
- **Validation:** `routeKey` must start with `/`.
- **Removed result fields:** `result.data` and `result.skipped` are gone. Check `request.isPreview` instead of `skipped === 'preview'`.

### 9c. Other Node changes

- **`createRequestHandoffFromData` was removed.** **ASK**. Usually `fetchExperienceForHandoff` replaces it.
- **`InitialPersonalizationEvent` was removed.** Replace it with `NonNullable<PersonalizationOptions['events']>[number]`, with `PersonalizationOptions` imported from `@contentful/experiences-node`. Do not use `PreparedPersonalizationEvent`; it is a different type.
- **`preview: true` was removed from `sdk.fetchExperience` / `request.fetchExperience` / `fetchByDestination*`.** For draft content outside a Live Preview session, use the free `fetchExperience` with `{ accessToken: previewToken, host: PREVIEW_HOST }` (Step 5).
- **`request.profile` may now be only `{ id }`.** Narrow before reading `traits` or `audiences`.
- **By-ID option types are now named.** If TypeScript reports that `FetchExperienceOptions` is a union, annotate by-ID option objects as `FetchByIdExperienceOptions`.
- **Destination requests now send a locale.** They use the request or SDK locale. If Destination pages must stay on the default locale, pass `locale` explicitly.

## Step 10: Web SDK (`@contentful/experiences-web`)

Skip this step if the app does not import it.

1. **`isPreview` was removed from the constructor config.**
   - **Auto-detection now needs `preview` config.** The SDK only detects `preview_session_id` in the URL when `preview` is set.
   - **Without it, editor previews now send events.** For every `new ContentfulExperiences({...})`, add `preview: { accessToken: <browser preview token> }` if the old code passed `isPreview` or ran inside Live Preview. A token-free proxy also works: `preview: { host: '<your proxy URL>' }`.
   - **ASK** if there is neither a browser-safe preview token nor a proxy. The token is shipped to the browser.
   - Remove the `isPreview` key from the config even when you leave the TODO, so the code compiles. Keep the code that computed it if it is used for anything else, such as a `useEffect` dependency that recreates the instance when the session changes.
   - The `preview` option's shape is `{ accessToken?, host?, sessionHost?, resourceResolution?, createClient? }`. It needs either `accessToken` or `host`, and `createClient` takes `createLivePreviewClient` from `@contentful/experiences-live-preview`. The type is not declared in the Web package's own files, so do not expect to find it there.
2. **`sdk.hydrateHandoffState(handoff, { routeKey })` is no longer public.** Use `sdk.hydrateAndTrackCurrentPage(handoff, { routeKey })` without `buildPayload`. **ASK** if the handoff carries replay events, because those will now be sent.
3. **`hydrateAndTrackCurrentPage` no longer sends a fallback page view on its own.** If old calls relied on that, pass `buildPayload: () => ({})`.
4. **`RuntimeEventMethods` was renamed.** Use `EventMethods`.
5. **Code that branches on an event result's `.accepted` now gets `false` in more cases.**
   - Analytics events without a complete profile return `{ accepted: false }`.
   - Events without consent return `{ accepted: false }` before their arguments are validated.

   Review that code.

## Step 11: Behavior to review (no code change unless needed)

Tell me if any of these apply:

- **Personalization events are now committed by default** (not for Next.js apps moved in Step 3, where the managed setup handles this). Events passed in `personalization.events` to `fetchExperience` are committed to the visitor profile; before, they were only evaluated. If the app also sends the same event for the same view another way (for example `sdk.page()`, `trackCurrentPage()` or a `request.page()` call), add `preflight: true` to that `personalization` object to keep evaluation-only behavior. A Web SDK instance does not send page events unless the code calls one of those methods. Calls that only run on user action (for example a button) do not count.
- **Bundling.** The React renderers read `process.env.NODE_ENV` and use `Array.prototype.at` and `Object.hasOwn`. This only matters for unbundled browser builds or very old targets.

## Step 12: Verify

1. Run the type checker (for example `npx tsc --noEmit`) and the build. Fix every error that comes from `@contentful/experiences-*` changes.
2. Search again and confirm none of these remain:
   - `useLivePreview` or `fetchPreviewSession` imported from `@contentful/experiences-react`
   - `previewToken` or `preview:` in the client options of `fetchExperience` / `fetchDestinationSitemap` (`fetchPreviewSession(…, { previewToken })` is correct and stays)
   - `isPreview` in SDK config or `forRequest`
   - `prepareRequestHandoff`, `createRequestHandoffFromData`, `DestinationPreviewNotSupportedError`, `RuntimeEventMethods`, `InitialPersonalizationEvent`
   - `personalization.profileId` read from a plan
3. Run the tests and update DOM snapshots that changed only because of the boundary element.
4. If you can run the app, open one Experience page and check in the DOM that:
   - the boundary `div` is present;
   - registered components carry `data-ctfl-scopes` when the Experience has tracking data.

## If the app is older than 0.16

This prompt only covers changes from 0.16.x. If the type checker reports a missing `@contentful/experiences-*` export that is not mentioned here (for example `resolveDesignProperties`), it was removed in an earlier release. Do not guess a replacement. Leave a TODO and list it in the report.

## Final report

End with:

1. A list of files changed, one line each.
2. Every **ASK** item and TODO you left, with the file and line.
3. Behavior changes from Steps 3, 7, 9, 10 and 11 that apply to this app and that I should test by hand.
````
