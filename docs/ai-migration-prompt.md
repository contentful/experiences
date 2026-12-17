# AI migration prompt

This prompt walks an AI coding assistant (Claude Code, Cursor, Copilot Chat, …) through upgrading an
app from Experiences SDK 0.16.x to the runtime-backed adapters. It applies the changes in the
[migration guide](./migrating-to-runtime-backed-adapters.md), asks you when a change needs a
decision, and ends with a list of things to test by hand.

Review the changes it makes like any other pull request.

To use it, open your assistant at the root of your project and paste everything inside the block
below.

````markdown
You are migrating this codebase from Contentful Experiences SDK **0.16.x** to the latest release, which introduced the **runtime-backed React adapter**. Make the smallest set of changes that keeps the app working with the same behavior. Do not adopt new optional APIs (managed `Experience`, `ExperiencesRoot`, `@contentful/experiences-nextjs`, router bindings) unless I ask.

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

## Step 2: Dependencies

1. Update every `@contentful/experiences-*` dependency to the latest version. Skip this if the existing range already resolves to it.
2. If the code uses any Live Preview API (see Step 5), add `@contentful/experiences-live-preview` as a direct dependency. The React package no longer pulls it in.
3. If the code imports an `@contentful/experiences-*` package that `package.json` does not list, add it.
4. Install.
5. If the app imports `@contentful/experiences-web` directly **and** uses `@contentful/experiences-react`, run `npm ls @contentful/experiences-web` (or your package manager's equivalent) and make sure only one version is installed, the one React depends on. Two copies will throw at runtime, because the Web SDK allows one instance per page.

## Step 3: React client imports moved to `/client`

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

## Step 4: Removed client options for preview content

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

## Step 5: Live Preview

These are no longer exported from `@contentful/experiences-react`: `useLivePreview`, `useLivePreviewExperience`, their `*Options`/`*Result` types, `fetchPreviewSession`, `LivePreviewConnectionError`, `PreviewSessionFetchError`, `PREVIEW_WEBSOCKET_HOST`, `LivePreviewClient`, `LivePreviewResult`, `PreviewSessionOptions`, `PreviewSessionClientOptions`, `PreviewSessionExperienceOptions`, `PreviewSessionResolveOptions`.

### 5a. Imports that moved

**Fix:** import `fetchPreviewSession`, `createLivePreviewClient`, `sendPreviewStatus`, `LivePreviewConnectionError`, `PreviewSessionFetchError`, `PREVIEW_WEBSOCKET_HOST` and the types `PreviewSessionOptions`, `LivePreviewClient`, `LivePreviewResult` from `@contentful/experiences-live-preview`. Signatures are unchanged. In `fetchPreviewSession({ spaceId, environmentId, sessionId }, { previewToken }, resolveOptions)`, both `sessionId` and `previewToken` must be a `string`. If TypeScript reports either as possibly `undefined`, add an explicit check before the call.

Important: `@contentful/experiences-node` and `@contentful/experiences-web` now export a **different** type also called `PreviewSessionOptions` (`{ sessionId, resourceResolution?, sessionHost? }`). Code that used the old shape (`{ spaceId, environmentId, previewToken, sessionId, … }`) must import it from `@contentful/experiences-live-preview`.

### 5b. `useLivePreview` / `useLivePreviewExperience`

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

## Step 6: Renderer output and registered components

These are DOM changes. TypeScript will not catch them.

### 6a. Boundary element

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

### 6b. Forward tracking attributes in registered components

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

## Step 7: Plan and selector changes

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

## Step 8: Node SDK (`@contentful/experiences-node`)

Skip this step if the app does not import it.

### 8a. `forRequest({ isPreview })` was removed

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

### 8b. `request.prepareRequestHandoff()` was removed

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

### 8c. Other Node changes

- **`createRequestHandoffFromData` was removed.** **ASK**. Usually `fetchExperienceForHandoff` replaces it.
- **`InitialPersonalizationEvent` was removed.** Replace it with `NonNullable<PersonalizationOptions['events']>[number]`, with `PersonalizationOptions` imported from `@contentful/experiences-node`. Do not use `PreparedPersonalizationEvent`; it is a different type.
- **`preview: true` was removed from `sdk.fetchExperience` / `request.fetchExperience` / `fetchByDestination*`.** For draft content outside a Live Preview session, use the free `fetchExperience` with `{ accessToken: previewToken, host: PREVIEW_HOST }` (Step 4).
- **`request.profile` may now be only `{ id }`.** Narrow before reading `traits` or `audiences`.
- **By-ID option types are now named.** If TypeScript reports that `FetchExperienceOptions` is a union, annotate by-ID option objects as `FetchByIdExperienceOptions`.
- **Destination requests now send a locale.** They use the request or SDK locale. If Destination pages must stay on the default locale, pass `locale` explicitly.

## Step 9: Web SDK (`@contentful/experiences-web`)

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

## Step 10: Behavior to review (no code change unless needed)

Tell me if any of these apply:

- **Personalization events are now committed by default.** Events passed in `personalization.events` to `fetchExperience` are committed to the visitor profile; before, they were only evaluated. If the app also sends the same event for the same view another way (for example `sdk.page()`, `trackCurrentPage()` or a `request.page()` call), add `preflight: true` to that `personalization` object to keep evaluation-only behavior. A Web SDK instance does not send page events unless the code calls one of those methods. Calls that only run on user action (for example a button) do not count.
- **Bundling.** The React renderers read `process.env.NODE_ENV` and use `Array.prototype.at` and `Object.hasOwn`. This only matters for unbundled browser builds or very old targets.

## Step 11: Verify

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
3. Behavior changes from Steps 6, 8, 9 and 10 that apply to this app and that I should test by hand.
````
