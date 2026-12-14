## 0.13.17 (2026-12-14)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.13.16 (2026-11-20)

### 🩹 Fixes

- **core:** resolve nonadjacent source-map defining layers [EXA-2809] ([#338](https://github.com/contentful/experiences/pull/338))

## 0.13.15 (2026-11-12)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.13.14 (2026-11-11)

### 🚀 Features

- **runtime:** add custom flags to Experiences ([#306](https://github.com/contentful/experiences/pull/306))

## 0.13.13 (2026-11-06)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.13.12 (2026-11-04)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.13.11 (2026-11-04)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.13.10 (2026-11-03)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.13.9 (2026-10-30)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.13.8 (2026-10-30)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.13.7 (2026-10-29)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.13.6 (2026-10-27)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.13.5 (2026-10-26)

### 🚀 Features

- improve Node/Web handoffs, event APIs, and diagnostics ([#264](https://github.com/contentful/experiences/pull/264))
- **web:** automate interaction tracking setup ([#255](https://github.com/contentful/experiences/pull/255))

## 0.13.4 (2026-10-24)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.13.3 (2026-10-23)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.13.2 (2026-10-23)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.13.1 (2026-10-22)

### 🚀 Features

- ⚠️  **web:** add interceptors and diagnostic streams [NT-4155] ([#251](https://github.com/contentful/experiences/pull/251))

### ⚠️  Breaking Changes

- **web:** add interceptors and diagnostic streams [NT-4155]  ([#251](https://github.com/contentful/experiences/pull/251))

## 0.13.0 (2026-10-22)

### 🚀 Features

- ⚠️  [EXA-2582] rename Fragment entity kind to ExperienceFragment ([#253](https://github.com/contentful/experiences/pull/253))

### ⚠️  Breaking Changes

- [EXA-2582] rename Fragment entity kind to ExperienceFragment  ([#253](https://github.com/contentful/experiences/pull/253))

## 0.12.6 (2026-10-21)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.12.5 (2026-10-18)

### 🚀 Features

- attribute Fragments to root Experience variants [EXA-2560] ([#237](https://github.com/contentful/experiences/pull/237))

## 0.12.4 (2026-10-16)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.12.3 (2026-10-14)

### 🚀 Features

- ⚠️  **web:** [NT-4312] track by scope occurrence instead of node id ([#225](https://github.com/contentful/experiences/pull/225))
- **core:** [NT-4312] resolve reportable scopes and bound entries from the source map ([#223](https://github.com/contentful/experiences/pull/223))

### ⚠️  Breaking Changes

- **web:** [NT-4312] track by scope occurrence instead of node id  ([#225](https://github.com/contentful/experiences/pull/225))
  `data-ctfl-node-id` is replaced by `data-ctfl-scopes`, a
  space-separated list of scope occurrence keys, and `resolveAttribution` now
  takes a key rather than a node id. `getTrackingAttributes` takes a node's
  `attribution` instead of its `nodeId`.
  A node id cannot say that one element sits in several scopes, or that several
  root elements make up one Fragment occurrence. Keys resolve through
  `plan.attribution.scopes`.
  `getTrackingAttributes` and the attribute names are pure string functions, so
  they move into core, and React, Svelte and Angular re-export them: components
  stamp the attribute from `attribution` without installing `web`. The
  `tracking-attributes` subpath re-exports them from core.
  The detectors group elements by key and hand each group to one observer, so an
  occurrence is one view or hover series: it is in view while any element has a
  visible pixel, hovered until the last element is left, and its final event keeps
  the attribution that qualified it. Clicks go to the innermost Fragment
  occurrence of the nearest tracked ancestor, read from the attribute so the order
  survives `refresh()`. Experiences remain view-only.
  This diverges from the Optimization SDK, which tracks per element; the ticket's
  grouping requirement forces it. The interaction-tracking ADR is removed.
  Refs: NT-4312

## 0.12.2 (2026-10-12)

### 🚀 Features

- [NT-4312] keep a raw payload's source map and let callers override it ([#222](https://github.com/contentful/experiences/pull/222))

## 0.12.1 (2026-10-09)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.12.0 (2026-10-08)

### 🚀 Features

- ⚠️  remove sdk viewport surface [SPA-5275] ([#220](https://github.com/contentful/experiences/pull/220))

### ⚠️  Breaking Changes

- remove sdk viewport surface [SPA-5275]  ([#220](https://github.com/contentful/experiences/pull/220))
  The SDK no longer exposes viewport definitions, viewport-aware design-value resolution, or active-viewport hooks. Use CSS media queries or application-owned matchMedia integration for responsive behavior. Delivered design property values are now flat and require no migration."
  M	AGENTS.md
  M	ARCHITECTURE.md
  M	CONTRIBUTING.md
  M	README.md
  M	catalog-info.yaml
  M	examples/angular/README.md
  M	examples/angular/src/app/components/heading.component.ts
  D	examples/angular/src/app/lib/detect-viewport.ts
  M	examples/angular/src/app/lib/experience-config.ts
  M	examples/angular/src/app/lib/experience-route-data.ts
  M	examples/angular/src/app/pages/experience-page.component.ts
  M	examples/angular/src/server.ts
  M	examples/nextjs/README.md
  M	examples/nextjs/app/[slug]/page.tsx
  M	examples/nextjs/components/Heading.tsx
  M	examples/nextjs/components/LivePreviewExperience.tsx
  M	examples/nextjs/components/Section.tsx
  D	examples/nextjs/lib/detect-viewport.ts
  M	examples/nextjs/lib/experience-config.tsx
  M	examples/scripts/bootstrap-example.ts
  M	examples/scripts/fixture/experience.ts
  M	examples/scripts/fixture/types.ts
  M	examples/sveltekit/README.md
  M	examples/sveltekit/src/lib/components/Heading.svelte
  D	examples/sveltekit/src/lib/detect-viewport.ts
  M	examples/sveltekit/src/lib/experience-config.ts
  M	examples/sveltekit/src/routes/[slug]/+page.server.ts
  M	examples/sveltekit/src/routes/[slug]/+page.svelte
  M	examples/sveltekit/vite.config.ts
  M	package-lock.json
  M	packages/adapter-angular/README.md
  M	packages/adapter-angular/src/client-experience-renderer.component.ts
  M	packages/adapter-angular/src/context.ts
  M	packages/adapter-angular/src/debug-experience.test.ts
  M	packages/adapter-angular/src/debug-panel-coverage.ssr.test.ts
  M	packages/adapter-angular/src/debug-panel-coverage.test.ts
  M	packages/adapter-angular/src/dom-parity.test.ts
  M	packages/adapter-angular/src/experience-defaults.ts
  M	packages/adapter-angular/src/experience-scope.ts
  M	packages/adapter-angular/src/index.ts
  D	packages/adapter-angular/src/inject-active-viewport.ts
  M	packages/adapter-angular/src/inject-design-values.ts
  M	packages/adapter-angular/src/inject-experience-plan.ts
  M	packages/adapter-angular/src/live-preview-experience.ssr.test.ts
  M	packages/adapter-angular/src/live-preview-experience.test.ts
  M	packages/adapter-angular/src/node-render-engine.test.ts
  M	packages/adapter-angular/src/node-render-engine.ts
  M	packages/adapter-angular/src/node-scopes.ts
  M	packages/adapter-angular/src/nodes-renderer.ssr.test.ts
  M	packages/adapter-angular/src/server-experience-renderer.component.ts
  M	packages/adapter-angular/src/server-renderer.test.ts
  M	packages/adapter-angular/src/test-fixtures/render-harness.ts
  M	packages/adapter-angular/src/types.ts
  M	packages/adapter-react/README.md
  M	packages/adapter-react/src/client-renderer.tsx
  M	packages/adapter-react/src/context.tsx
  M	packages/adapter-react/src/debug-experience.test.tsx
  M	packages/adapter-react/src/debug-experience.tsx
  M	packages/adapter-react/src/debug-panel-coverage.test.tsx
  M	packages/adapter-react/src/index.ts
  M	packages/adapter-react/src/nodes-renderer.ssr.test.tsx
  M	packages/adapter-react/src/nodes-renderer.test.tsx
  M	packages/adapter-react/src/nodes-renderer.tsx
  M	packages/adapter-react/src/server-renderer.test.tsx
  M	packages/adapter-react/src/server-renderer.tsx
  M	packages/adapter-react/src/types.ts
  D	packages/adapter-react/src/use-active-viewport.ts
  M	packages/adapter-react/src/use-design-values.tsx
  M	packages/adapter-react/src/use-experience-plan.test.tsx
  M	packages/adapter-react/src/use-experience-plan.ts
  M	packages/adapter-react/src/use-live-preview-experience.test.tsx
  M	packages/adapter-react/src/use-live-preview.test.tsx
  M	packages/adapter-svelte/README.md
  M	packages/adapter-svelte/src/ClientExperienceRenderer.svelte
  M	packages/adapter-svelte/src/DebugExperience.svelte
  M	packages/adapter-svelte/src/DebugExperience.test.ts
  M	packages/adapter-svelte/src/NodeRenderer.svelte
  M	packages/adapter-svelte/src/NodeRenderer.test.ts
  M	packages/adapter-svelte/src/NodesRenderer.svelte
  M	packages/adapter-svelte/src/ServerExperienceRenderer.svelte
  M	packages/adapter-svelte/src/component-props.ts
  M	packages/adapter-svelte/src/context.ts
  M	packages/adapter-svelte/src/debug-panel-coverage.ssr.test.ts
  M	packages/adapter-svelte/src/debug-panel-coverage.test.ts
  M	packages/adapter-svelte/src/get-design-values.ts
  M	packages/adapter-svelte/src/index.ts
  M	packages/adapter-svelte/src/nodes-renderer.ssr.test.ts
  M	packages/adapter-svelte/src/server-renderer.test.ts
  M	packages/adapter-svelte/src/types.ts
  D	packages/adapter-svelte/src/use-active-viewport.svelte.ts
  M	packages/adapter-svelte/src/use-experience-plan.test.ts
  M	packages/adapter-svelte/src/use-live-preview-experience.test.ts
  M	packages/adapter-svelte/src/use-live-preview.test.ts
  M	packages/client/src/contentful-experiences.test.ts
  M	packages/client/src/contentful-experiences.ts
  M	packages/client/src/fetch-experience.test.ts
  M	packages/client/src/fetch-experience.ts
  M	packages/core/README.md
  A	packages/core/src/design-properties.test.ts
  A	packages/core/src/design-properties.ts
  M	packages/core/src/index.ts
  M	packages/core/src/resolve-experience.test.ts
  M	packages/core/src/resolve-experience.ts
  M	packages/core/src/types.ts
  D	packages/core/src/viewport.test.ts
  D	packages/core/src/viewport.ts
  M	packages/design/README.md
  M	packages/design/package.json
  M	packages/design/src/index.ts
  D	packages/design/src/media-query-matchers.ts
  D	packages/design/src/select-resolved-design.ts
  D	packages/design/src/viewport.test.ts
  D	packages/design/src/viewport.ts
  M	packages/live-preview/README.md
  M	packages/live-preview/src/experience-payload.ts
  M	packages/live-preview/src/fetch-preview-session.test.ts
  M	packages/live-preview/src/fetch-preview-session.ts
  M	packages/live-preview/src/live-preview-client.test.ts
  M	packages/node/README.md
  M	packages/node/src/contentful-experiences.test.ts
  M	packages/node/src/contentful-experiences.ts
  M	packages/web/README.md
  M	packages/web/src/contentful-experiences.test.ts

## 0.11.0 (2026-10-06)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.10.1 (2026-10-01)

### 🚀 Features

- persist web personalization profile ID ([#213](https://github.com/contentful/experiences/pull/213))

## 0.10.0 (2026-09-30)

### 🚀 Features

- ⚠️  add XDA personalization extensions ([#211](https://github.com/contentful/experiences/pull/211))

### ⚠️  Breaking Changes

- add XDA personalization extensions  ([#211](https://github.com/contentful/experiences/pull/211))

## 0.9.2 (2026-09-29)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.9.1 (2026-09-29)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.9.0 (2026-09-28)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.8.7 (2026-09-28)

### 🚀 Features

- add shared Experiences client runtime ([#206](https://github.com/contentful/experiences/pull/206))
- add ExO event builder ([caf2772](https://github.com/contentful/experiences/commit/caf2772))

### 🩹 Fixes

- allow unattributed ExO events ([eea817a](https://github.com/contentful/experiences/commit/eea817a))

## 0.8.6 (2026-09-22)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.8.5 (2026-09-22)

### 🩹 Fixes

- **live-preview:** accept payloads without viewports [SPA-5272] ([6db6fa7](https://github.com/contentful/experiences/commit/6db6fa7))

## 0.8.4 (2026-09-21)

### 🚀 Features

- deprecate the SDK viewport surface, guard absent viewports [SPA-5272] ([4a74473](https://github.com/contentful/experiences/commit/4a74473))

### 🩹 Fixes

- reword deprecation notices, drop internal ticket link [SPA-5272] ([8361460](https://github.com/contentful/experiences/commit/8361460))

## 0.8.3 (2026-09-11)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.8.2 (2026-09-10)

### 🚀 Features

- **live-preview:** add live preview client [SPA-5151] ([#157](https://github.com/contentful/experiences/pull/157))

## 0.8.1 (2026-09-02)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.8.0 (2026-08-28)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.7.11 (2026-08-28)

### 🚀 Features

- error handling and sensible fallbacks for non-happy-path rendering [AIS-364] ([#156](https://github.com/contentful/experiences/pull/156))

## 0.7.10 (2026-08-27)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.7.9 (2026-08-26)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.7.8 (2026-08-24)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.7.7 (2026-08-21)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.7.6 (2026-08-20)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.7.5 (2026-08-12)

### 🩹 Fixes

- **core,adapters:** render Experience Templates as ordinary nodes [AIS-413] ([#133](https://github.com/contentful/experiences/pull/133))

## 0.7.4 (2026-08-11)

### 🚀 Features

- stop sending the alpha-feature header manually ([#131](https://github.com/contentful/experiences/pull/131))

## 0.7.3 (2026-08-11)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.7.2 (2026-08-10)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.7.1 (2026-08-07)

### 🚀 Features

- server-side design pre-resolution against a fallback viewport [AIS-386] ([#119](https://github.com/contentful/experiences/pull/119))

## 0.7.0 (2026-08-07)

### 🩹 Fixes

- ⚠️  bump @contentful/experience-delivery to 1.0.0-dev.6 + migrate to renamed API [AIS-339] ([#120](https://github.com/contentful/experiences/pull/120))

### ⚠️  Breaking Changes

- bump @contentful/experience-delivery to 1.0.0-dev.6 + migrate to renamed API [AIS-339]  ([#120](https://github.com/contentful/experiences/pull/120))
  the public API uses the component / experienceTemplate vocabulary.
  - `registration.componentTypeId` -> `registration.componentId`
  - `plan.template` -> `plan.experienceTemplate`
  - `PortableTemplate` -> `PortableExperienceTemplate` (`templateId` ->
    `experienceTemplateId`)
  - `Config.templates` -> `Config.experienceTemplates`; `Templates` ->
    `ExperienceTemplates`
  - `defineTemplate` -> `defineExperienceTemplate`; `TemplateConfig` ->
    `ExperienceTemplateConfig`; `TemplateRegistration` ->
    `ExperienceTemplateRegistration`; `normalizeTemplateRegistration` ->
    `normalizeExperienceTemplateRegistration`
  - `useContentfulTemplate()` / `getContentfulTemplate()` ->
    `useContentfulExperienceTemplate()` / `getContentfulExperienceTemplate()`;
    `ContentfulTemplate` -> `ContentfulExperienceTemplate`
  - `MissingComponentProps.componentTypeId` -> `componentId`
  - Core payload types: `ComponentTypeNode`/`ComponentTypeRef` ->
    `ComponentNode`/`ComponentRef`; `TemplateNode`/`TemplateRef` ->
    `ExperienceTemplateNode`/`ExperienceTemplateRef`
  `packages/core` stays zero-dep, so its payload types are hand-mirrored from the
  delivery package rather than imported; each carries a doc comment naming its
  upstream counterpart, and `client:typecheck` catches drift when the delivery SDK
  regenerates. Documented in AGENTS.md.
  `examples/scripts/` is intentionally unchanged: it targets the management SDK
  (`contentful-management`), which has its own entity-type surface, and adopting it
  would require changing that dependency. The seed script therefore still
  provisions the shapes that SDK produces.
  Verified: build, typecheck, and 157 tests pass across all five packages.
  Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
  * docs: describe current state only in comments and docs
  Drop ticket ids, tracker links, and before/after narrative from doc comments and
  prose so they explain what the code does now rather than how it got here.
  - `alpha-feature.ts`: state what the header selects and why it is required,
    without the two-shapes-in-transition framing or the removal timeline.
  - `core/src/types.ts`: keep each type's upstream counterpart in
    `@contentful/experience-delivery` (load-bearing for maintenance) but drop the
    "formerly known as" and old-link-type asides.
  - README: replace the rename migration table with a description of the
    alpha-feature header and when a caller needs to send it.
  - AGENTS.md: reframe the rationale entries that opened on prior designs to state
    the current design and its reason.
  - Drop stale option-shape asides ("was nested under ...") and a test name that
    described superseded behaviour.
  Generated CHANGELOG.md files are untouched — they are release history.
  Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
  * feat!: migrate bootstrap fixture script to component/experienceTemplate entities
  contentful-management@12.14.0 exposes the renamed ExO entities (Component,
  ExperienceTemplate) alongside the deprecated ComponentType/Template ones. Adopt
  the renamed shapes throughout examples/scripts so a freshly bootstrapped demo
  Experience uses the same entity vocabulary the delivery-consuming packages now
  read.
  - Bump contentful-management to ^12.14.0 (existing dependency, version only —
    no new packages).
  - fixture/component-types.ts -> fixture/components.ts: ComponentTypeFixture ->
    ComponentFixture.
  - fixture/templates.ts -> fixture/experience-templates.ts:
    TemplateFixture -> ExperienceTemplateFixture, TemplateTreeNode ->
    ExperienceTemplateTreeNode.
  - fixture/types.ts, fixture/experience.ts: ExperienceFixture.templateId ->
    experienceTemplateId; node nodeType 'InlineFragment' ->
    'InlineExperienceFragment' with componentTypeId -> componentId, matching
    contentful-management's InlineExperienceFragmentNode.
  - fixture/data-assemblies.ts: dataAssemblyComponentTypeLinks ->
    dataAssemblyComponentLinks (componentTypeId -> componentId).
  - bootstrap-example.ts: cma.componentType -> cma.component,
    cma.template -> cma.experienceTemplate; sys.type 'ComponentType' ->
    'Component', 'Template' -> 'ExperienceTemplate'; resource-link types
    Contentful:ComponentType -> Contentful:Component and Contentful:Template ->
    Contentful:ExperienceTemplate; URN segments components/ and
    experienceTemplates/; seedComponentType -> seedComponent, seedTemplate ->
    seedExperienceTemplate, linkDataAssembliesToComponentTypes ->
    linkDataAssembliesToComponents.
  The metadata.annotations.Template composed/coded-implementation marker is
  unrelated to this rename (identical shape in 12.10.0 and 12.14.0) and is left
  untouched.
  Verified: examples/scripts typechecks clean; the main workspace's build,
  typecheck, and 157 tests are unaffected.
  Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>

## 0.6.1 (2026-08-06)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.6.0 (2026-08-05)

### 🚀 Features

- ⚠️  replace isPreview with top-level debug mode [AIS-243] ([#98](https://github.com/contentful/experiences/pull/98))

### ⚠️  Breaking Changes

- replace isPreview with top-level debug mode [AIS-243]  ([#98](https://github.com/contentful/experiences/pull/98))
  `isPreview` is removed from the render context and the nested
  `context` option is gone. Pass `metadata` and `debug` as top-level options on
  `fetchExperience`/`resolveExperience` and as props on the renderers.
  Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>
  * refactor: derive metadata once in sveltekit apps
  Extract a single `metadata` object in the loaders and thread it through
  both fetchExperience and the renderer, instead of duplicating the
  `{ slug }` literal in +page.svelte. Addresses PR review feedback.
  Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>
  * refactor: mount DebugExperience above the tree and aggregate resolveData timing
  Move the auto-mounted <DebugExperience> panel above the rendered tree in
  both React and Svelte renderers (client + server) so the debug dump is
  visible without scrolling past the experience. Update the doc comments
  and README to match.
  Replace per-node resolveData timing lines with a single aggregate span
  over the whole fan-out — keeps the timing signal without emitting a log
  line per node, which gets noisy on large trees.
  Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>

## 0.5.6 (2026-08-04)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.5.5 (2026-08-03)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.5.4 (2026-07-24)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.5.3 (2026-07-21)

### 🩹 Fixes

- render missing-component fallback as element in RSC [AIS-316] ([#79](https://github.com/contentful/experiences/pull/79))

## 0.5.2 (2026-07-20)

### 🩹 Fixes

- rename experiences-core to experiences-sdk-core [AIS-305] ([#76](https://github.com/contentful/experiences/pull/76))

## 0.5.1 (2026-07-17)

### 🚀 Features

- design-token resolution via resolveToken + useDesignValues [AIS-149] ([#53](https://github.com/contentful/experiences/pull/53))

## 0.5.0 (2026-07-17)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.4.0 (2026-07-08)

### 🚀 Features

- idiomatic adapters — bare components + context hooks ([0365bfb](https://github.com/contentful/experiences/commit/0365bfb))

## 0.3.0 (2026-06-24)

### 🚀 Features

- more-robust examples + simple/advanced README split + contentful prop ([#18](https://github.com/contentful/experiences/pull/18))

## 0.2.0 (2026-06-24)

This was a version bump only for core to align it with other projects, there were no code changes.

## 0.1.0 (2026-06-23)

### 🚀 Features

- initial Experiences SDK monorepo with React adapter [] ([#16](https://github.com/contentful/experiences/pull/16))