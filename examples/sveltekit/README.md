# SvelteKit example: Contentful Experiences

A SvelteKit 2 + Svelte 5 app demonstrating `@contentful/experiences-svelte` rendering an Experience payload fetched from XDA. Mirrors `examples/nextjs/` 1:1 in registered components, slugs, and visual output; the only thing that changes between the two apps is the framework-specific setup.

## What it shows

- **Server-side fetch and resolve** via `fetchExperience` re-exported from `@contentful/experiences-svelte`, which proves the fetch and resolver pipeline is genuinely framework-agnostic.
- **SSR rendering** with `ServerExperienceRenderer` from `@contentful/experiences-svelte`.
- **Live preview via `preview_session_id`**: the route keeps the server-fetched plan for the first render, then `useLivePreview` applies Preview Session updates in the browser.
- **Styling from design props**: resolved design auto-fills each component's `$props()` by key, and every component here declares the design keys it consumes and styles from them. That is the recommended styling contract.
- **One escape-hatch demo**: `Card.svelte` styles itself from props like the rest, but its nested `CardCta.svelte` — not a registered component, so it has no props of its own — reads the card's design with `getDesignValues()` inside a `$derived`. That's the case props can't cover.
- **Design tokens**: `experience-config.ts` wires a `resolveToken` mapping token ids to CSS values.
- **Component registration**: bare Svelte components for the common case, `defineComponent({ component, ... })` when a component needs `defaults` or `resolveData`.

## Run it

The example is a real integration against Contentful, not a mock. You need a Contentful space with the demo content model + Experience seeded, plus a Content Delivery API token. The [`examples/scripts/bootstrap-example.ts`](../scripts/bootstrap-example.ts) script does the seeding via the management API — see [`examples/scripts/README.md`](../scripts/README.md) for what it provisions.

### 1. Seed the demo Experience (one-time)

```sh
# From the repo root:
npm install
npm run build                          # build the SDK packages

cd examples/scripts
cp .env.example .env                   # fill in SPACE_ID, ENVIRONMENT_ID, CMA_TOKEN
npm run bootstrap                      # seeds the content, a Destination, and its nodes
```

### 2. Run the app

```sh
cd ../sveltekit
cp .env.example .env                   # fill in SPACE_ID, ENVIRONMENT_ID, CDA_TOKEN
npm run dev
```

`DESTINATION_ID` is server-generated. The bootstrap prints it at the end; paste it into `.env`.

`/` is also a demo hub ([`DemoHub.svelte`](./src/lib/components/DemoHub.svelte)): it lists every route, has `?personalization` and `?debug` checkboxes, and sits above the home node. Visit `http://localhost:5173/` (the Destination's home node, the `home` Experience) and `http://localhost:5173/demo/landing` (the `landing` Experience). `/welcome` is a redirect node that sends you back to `/`. Pages are served from a **Destination**: the URL path is the Destination path. To fetch one Experience by id instead, use `http://localhost:5173/experiences/landing`; that route also handles preview, which Destinations do not support.

The destination route ([`src/routes/[...path]/+page.server.ts`](./src/routes/[...path]/+page.server.ts)) calls `fetchExperience({ spaceId, destinationId, path }, { accessToken }, ...)`, follows a `DestinationRedirectResult` with `redirect()`, and maps `NotFoundError` to a 404. It is rendered per request, not prerendered: it reads `?personalization` and `?debug`, and SvelteKit rejects `url.searchParams` on prerendered pages.

For a fully static site, drop those query flags and enumerate the paths with `fetchDestinationSitemap`:

```ts
// src/routes/[...path]/+page.server.ts
export const prerender = true;
export const entries: EntryGenerator = async () => {
  const paths: { path: string }[] = [];
  let pageNext: string | undefined;
  do {
    const sitemap = await fetchDestinationSitemap(
      { spaceId, destinationId },
      { accessToken },
      { pageNext }
    );
    for (const item of sitemap.items) paths.push({ path: item.path.replace(/^\/+/, '') });
    pageNext = sitemap.pages.next;
  } while (pageNext);
  return paths;
};
```

Prerendering also needs `$env/static/private`, because `$env/dynamic/private` is unavailable while prerendering.

### Optional: personalization

The bootstrap seeds everything needed: the `Landing (developers)` Optimization
Variant, an EU audience (`demo-audience-developers`), and an Optimization
(`demo-optimization-developers`) that serves the variant to that audience.
Nothing has to be configured in Contentful by hand.

Tick **Personalization** in the top-right corner of any page, or open
`http://localhost:5173/demo/landing?personalization=true`, to see the developer
hero. Without the flag you get the base hero.

With `?personalization=true` the server builds a server-channel page event with
`EventBuilder`, stamps an EU location on it, and sends it in `fetchExperience`'s
first-class `personalization` option. That switches the XDA request to POST, so
Contentful evaluates the visitor against the audience and hydrates the selected
hero before server rendering. Without the flag no event is sent and the request
is unchanged.

This is a simulation, not geo-targeting: XDA takes the visitor's location from
the event (not the request IP) and defaults to San Francisco (US) when none is
sent. The example sends Berlin whenever the box is ticked, so every tester sees
the same result regardless of where they are. A real app would send the
visitor's actual location.

The example intentionally does not implement durable profile storage or consent
policy; production applications must own those concerns.

### Optional: consent

Every page shows a **Consent demo** panel (bottom right), rendered by `src/routes/+layout.svelte`. It creates an `@contentful/experiences-web` runtime in the browser, on mount, and lets you watch consent gating work:

- **Accept all / Reject all / Events only** call `consent(true | false | { events, persistence })`.
- **page** and **track** are Personalization events. With consent undecided, `page` is
  sent (it is in the default `allowedEventTypes`) and `track` resolves
  `{ accepted: false }` and appears under _Blocked events_.
- **view**, **click**, **hover** and **flag view** are Analytics events. They need a
  profile, so send `page` first, and they are gated the same way.
- The panel shows the profile in memory next to the profile in LocalStorage. With
  _Events only_, events are sent but the profile is never written to storage.
- Reload the page: both consent choices are restored, because they are stored in
  LocalStorage the same way the profile is.

The panel reuses `SPACE_ID`, `ENVIRONMENT_ID` and `CDA_TOKEN`. `src/routes/+layout.server.ts` reads them and returns them to the layout. The delivery token
reaches the browser, so use a read-only delivery token. The panel only sends events
and never fetches an Experience.

The interaction buttons send a fixed demo entity. The Web SDK starts interaction
discovery during construction, but this example does not stamp rendered nodes with
attribution, so views, hovers and clicks on the page are not tracked automatically.

### Optional: preview mode

Add `CPA_TOKEN=...` (Content Preview API token from **Settings → API keys** in your space) to `.env`, then visit `http://localhost:5173/experiences/landing?preview=true`. The route reads from `preview.xdn.contentful.com`, which needs a preview token — a CDA token gets rejected there.

The by-id route ([`src/routes/experiences/[id]/+page.server.ts`](./src/routes/experiences/[id]/+page.server.ts)) wires this through `fetchExperience`'s client options — both `accessToken` and `previewToken` are passed up front, and `preview: previewMode` selects which one to use per request.

### Optional: live preview

Set `CPA_TOKEN`, then open `/experiences/landing?preview_session_id=<session-id>`. The route reads the session ID from the URL and passes it, together with `spaceId`, `environmentId`, and `CPA_TOKEN` as `previewToken`, to `useLivePreview`. The server-fetched plan is rendered first; later complete Experience updates replace it in the client renderer.

The Contentful app supplies `preview_session_id`. When it and `CPA_TOKEN` are both available, the route uses `fetchPreviewSession` for the initial plan and starts the browser subscription. `?preview=true` remains an explicit way to use the Preview API without a live session.

The route enables inspection with `inspection: data.livePreview` in `useLivePreview`.
Each registered component marks one root element with
`data-contentful-node-id={contentful?.nodeId}`, where
`const contentful = getContentfulComponent()` reads its runtime node ID.

### Tokens summary

| Token       | API                | Used by                                      | Required?             |
| ----------- | ------------------ | -------------------------------------------- | --------------------- |
| `CMA_TOKEN` | Content Management | The bootstrap script (one-time seed)         | Yes, to run bootstrap |
| `CDA_TOKEN` | Content Delivery   | The example app                              | Yes, to run the app   |
| `CPA_TOKEN` | Content Preview    | The example app when the Preview API is used | Only for preview mode |

## File map

```
examples/sveltekit/
├── src/
│   ├── app.html              # SvelteKit HTML shell
│   ├── routes/
│   │   ├── +layout.svelte    # root layout; shows the demo hub at `/`, plus the consent panel
│   │   ├── [...path]/+page.server.ts   # primary: Destination path load, redirects, 404
│   │   ├── [...path]/+page.svelte      # Destination render
│   │   ├── experiences/[id]/+page.server.ts  # secondary: by Experience id; preview, live preview
│   │   └── experiences/[id]/+page.svelte     # by-id render
│   └── lib/
│       ├── components/       # design-system components; design arrives as props
│       │   ├── Button.svelte
│       │   ├── Card.svelte
│       │   ├── CardCta.svelte  # nested child; the getDesignValues() escape hatch
│       │   ├── DemoHub.svelte  # the route list and options shown at `/`
│       │   ├── Heading.svelte
│       │   ├── HeroPlain.svelte
│       │   ├── Image.svelte
│       │   ├── Page.svelte     # registered as a coded Experience Template
│       │   ├── RichText.svelte
│       │   ├── Section.svelte  # renders its `children` slot
│       │   └── Text.svelte
│       └── experience-config.ts    # integration layer (maps components + experience templates into experienceConfig)
├── svelte.config.js
├── vite.config.ts
└── tsconfig.json
```

## Integration pattern

Identical to the Next.js example:

1. **Design-system components** style themselves from props and use `getContentfulComponent()` to mark their inspection roots.
2. **`experience-config.ts`** is the wiring layer that maps Contentful component-type IDs to your design-system components.
3. **Routes** call `fetchExperience(experienceOptions, clientOptions, resolveOptions)` and pass the result to `<ServerExperienceRenderer>`, wrapped in a try/catch that routes `NotFoundError` to SvelteKit's `error(404, ...)`.

The only Svelte-specific difference is slots: each slot becomes a prop named after the slot holding a `Snippet[]` (render each with `{@render child()}`), where the React adapter hands you a `ReactNode[]` instead. `children` is just the conventional name for the default slot, not a special case. A slot's raw nodes are also still reachable via `getContentfulComponent().slots` and renderable through the exported `<NodesRenderer />`. See [`packages/adapter-svelte/README.md`](../../packages/adapter-svelte/README.md) for the full Svelte API surface.
