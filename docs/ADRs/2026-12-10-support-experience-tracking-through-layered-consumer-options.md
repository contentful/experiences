# Support experience tracking through a layered set of consumer options

- **Date:** 2026-12-10
- **Status:** Proposed
- **Scope:** Experiences SDK: Web SDK, Node SDK, and the framework adapters

## Summary

The SDK tracks how visitors interact with rendered Experiences and Fragments: views, clicks, and
hovers. The same tracking works with or without personalization. The SDK supports it through a set
of options that mirror the options of the Optimization SDK Suite. Options 1 to 4 form a ladder: the
default needs almost no work from the integrator, and each step hands the integrator more control
over markup and lifecycle in exchange for more application code. Options 5 to 7 cover composition
and use without a framework adapter. This ADR records those options, who each one fits, and why the
SDK keeps all of them.

## Context

### Terms

- **Integrator** - A customer engineer who renders Experiences in an application.
- **Plan** - The render plan for one Experience: a tree of nodes. Each node is an instance of a
  registered component or Experience Template, and slots nest further nodes.
- **Scope** - One reportable occurrence of an Experience or Fragment inside a plan. Each scope has a
  plan-local key and carries the identifiers an event needs, such as the entity ID, entity kind,
  variant, and optimization.
- **Plan attribution** - The record of every scope in a plan, keyed by occurrence key. Each node also
  carries its own attribution: the scopes it belongs to, and the scopes it is the top-level node of.
- **Plan container** - The element that holds one rendered plan. It supplies the lookup from keys to
  scopes.
- **Node root** - The outermost DOM element a node renders. A node renders several roots when it
  renders a fragment.
- **Tracked element** - The DOM element the SDK observes for a scope. Node roots are the tracked
  elements.
- **Tracking attributes** - `data-ctfl-*` attributes on a plan container or node root. The container
  carries the plan's attribution, and a node root carries the keys of the scopes it roots. Other
  attributes override one interaction on one element.
- **Automatic tracking** - The Web SDK finds elements that carry tracking attributes and observes
  them. Views, clicks, and hovers are on by default.
- **Manual tracking** - The application registers an element with `tracking.enableElement()` and
  `clearElement()`, supplying a scope as `data`, or reports an interaction directly with
  `trackView()`, `trackClick()`, or `trackHover()`. Registered elements need no attributes.
- **Structure-sensitive code** - CSS or scripts that depend on the exact DOM around a node, such as
  child selectors, `:nth-child`, `parentElement` traversal, or scripts that walk the DOM.
- **Analytics events** - Events the SDK sends to the Analytics API for interactions.

### How integrators differ

Integrators differ in ways that are independent of each other, so no single position on a scale
fits them all. Some differences affect how much the integrator wants to own. Others are hard
constraints on what the application can accept.

The team:

- **Resources.** Engineers and time available for integration.
- **Experience.** Junior to senior, with or without prior personalization or analytics work.
- **Goals.** Personalization and analytics together, or analytics alone.

The application:

- **Framework and rendering mode.** React or another framework, and client-side, server-side, or
  hybrid rendering.
- **Existing markup.** Green-field applications, or brown-field applications with
  structure-sensitive code.
- **Code ownership.** Whether the team can change that structure-sensitive code, or it belongs to a
  third party or another team.
- **Component conventions.** Whether a design system already owns how its components render and
  forward props.

A small team unfamiliar with personalization wants the least work. A brown-field application with
markup it cannot change needs control over the DOM. A design system needs control over how its
components render. Serving all three with one design would either burden the first or constrain the
others.

### What gets tracked

Tracking attaches to scopes, not to nodes. A scope can span several nodes, and a node can belong to
several scopes.

- **Scope kinds.** Views are reported for Experiences and Fragments. Clicks and hovers are reported
  for Fragments. A click is attributed to the innermost Fragment of the nearest tracked element.
- **Only scope roots carry anything.** A node carries tracking attributes only when it is the
  top-level node of at least one scope. A node in the middle of a scope carries none, and its
  tracking ref does nothing. Components can therefore apply their carriers without conditions.
- **Every node kind is covered the same way.** Registered components, Experience Templates, and
  nodes inside slots are all nodes with attribution. No node gets a wrapper element. The plan
  container supplies the lookup that turns keys into scopes.
- **Many to many.** A Fragment rendered as several root elements is one view, click, and hover
  series. A node root that belongs to both an Experience and a Fragment reports to both, under the
  scope-kind rules above. Two copies of the same plan, rendered in separate containers, are separate
  occurrences.
- **Not tracked.** A node without an ID, a plan fetched without a source map, a text-only root, an
  SVG root, a root rendered into a portal outside the plan container, and an unregistered node whose
  fallback does not apply the same carriers. For these, the integrator registers a real element
  manually (option 4 or 7).

### How tracking is layered

| Layer                              | Role in tracking                                                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `@contentful/experiences-sdk-core` | Resolves plans, derives scope attribution, and builds tracking attributes. It has no dependencies.                                         |
| `@contentful/experiences-runtime`  | Builds events, applies consent, and delivers them. It is shared by the Web and Node SDKs.                                                  |
| `@contentful/experiences-web`      | Detects views, clicks, and hovers in the browser. Provides automatic and manual tracking. Framework-agnostic.                              |
| `@contentful/experiences-node`     | Sends events from the server for one request.                                                                                              |
| Framework adapters                 | Render plans, supply the plan container, and expose tracking attributes and refs to components. They have no tracking engine of their own. |
| `@contentful/experiences-nextjs`   | Glue over the React adapter and the Node SDK. Server-rendered markup carries the same tracking attributes.                                 |

Detection and delivery are separate. Detection decides that an interaction happened. Delivery builds
a valid event, checks consent, and sends it. Every option below changes only how an element becomes
tracked. Delivery is identical for all of them.

### Behavior shared by every option

- **Consent and profile.** Consent gates all tracking: automatic, attribute-driven, manual, and
  direct. Until event consent is granted, only event types in `allowedEventTypes` are sent. Analytics
  events need a profile in SDK state, and an event without one is dropped.
- **Precedence per element.** An explicit `enableElement()` or `disableElement()` override wins, then
  a `data-ctfl-track-*` attribute, then the global automatic setting.
- **Turning tracking off.** `autoTrackEntryInteraction` in the Web SDK switches automatic views,
  hovers, or clicks off globally. The `trackViews`, `trackHovers`, and `trackClicks` props override
  it for the nodes of one renderer or one hook call. Manual registration ignores the global setting;
  opt out per interaction instead.
- **One carrier per element.** Track an element with `trackingRef` or with `trackingAttributes`, not
  both.
- **Analytics without personalization.** A plan without personalization still carries attribution,
  so every option works for it. An application that wants analytics only can use any of them.
- **Attribution must be present.** Every option except direct `track*()` calls needs the plan to
  carry attribution. The Web SDK requests it whenever an automatic interaction type is enabled. A
  plan supplied by the Node SDK or a free fetch function must request it explicitly.
- **Global disable.** While tracking is globally disabled, no tracking events are delivered,
  whichever option carries the element. The application renders the same content and surfaces no
  error. Direct `track*()` calls resolve as not accepted without throwing. Attributes, refs, and
  registrations stay inert, so integrators add no conditionals around them. The disabled state
  outranks per-element overrides, per-kind props, and consent.
- **Session preview.** Session preview suppresses all events.

The full mechanics are in the [Web SDK interaction tracking reference][web-tracking].

## Decision

Support tracking as a set of options that share one foundation, and keep all of them. Integrators
choose among them; maintainers maintain all of them.

Every option follows these principles:

- **One foundation.** Everything builds on the framework-agnostic Web SDK and the shared runtime, so
  any framework can reach full coverage and every option shares one delivery path.
- **Simple by default.** The default option tracks every rendered Experience and Fragment for the
  least work.
- **Control in exchange for ownership.** Each further option gives the integrator more control over
  markup and lifecycle in return for more application code, through the same configuration object,
  components, hooks, and `tracking` methods.
- **Composable at the top.** Advanced integrators can assemble the facilities the SDK uses
  internally (option 6).
- **Consistent with the Optimization SDK Suite.** The options, their order, and the names of props,
  hooks, carriers, and helpers match the Optimization SDK Suite wherever the concept is the same.
  Differences follow from the plan model described above and are called out where they occur.
- **The visitor's experience comes first.** Tracking is secondary to what the visitor sees. A
  tracking failure, missing consent or profile, or unsupported markup must not surface as an error,
  break rendering, or change the content shown. This is a goal across the SDK suite, not only for
  tracking.

## The options

Options 1 to 4 run from least integrator friction to most application ownership. Options 5 and 6
compose the same facilities in components that the default renderer cannot express. Option 7 uses
the Web SDK without a framework adapter. Examples use the React adapter unless an option says
otherwise.

Components obtain their carriers from `useExperienceNode()`, which returns `trackingAttributes`,
`trackingRef`, `getTrackingRef(key)`, and the node's `attribution`. It accepts the same
`trackViews`, `trackHovers`, `trackClicks`, and `clickable` overrides as the renderer. Three
conditions decide which option fits. Each option's lists refer back to them.

- **Code ownership.** Structure-sensitive code only justifies leaving the default container when the
  integrator cannot change it, for example because it is third-party or maintained by another team.
  Code the integrator owns is better changed, which keeps option 1.
- **Parent element validity.** A `div` is invalid inside parent elements such as `table`, `tbody`,
  `ul`, `select`, or SVG, and inside phrasing-only parents.
- **Root shape.** Tracking attaches to a node's roots. A component with one HTML root forwards
  attributes and a ref to it. A component with a fragment or several roots applies the same
  attributes to each root, or a keyed ref to each root. A text-only, SVG, or portal root cannot be
  tracked.

### 1. Default wrapper

`ExperienceRenderer` renders one `div` with `display: contents` around each plan. The container
supplies the lookup for keys, so it adds no layout box. The renderer passes each registered
component the attributes and ref its roots need. A component that forwards its rest props and ref to
its outermost element is tracked with no further code. No per-node wrapper is added. `wrapperProps`
customizes the container's attributes without leaving the default element (see option 2).

```tsx
<ExperienceRenderer experience={plan} config={registry} />;

const Card = forwardRef<HTMLElement, CardProps>(function Card({ title, ...rest }, ref) {
  return (
    <article {...rest} ref={ref}>
      <h3>{title}</h3>
    </article>
  );
});
```

Use it when:

- The integrator wants tracking and personalization with no extra decisions. This is the common
  case.
- The code around the Experience can tolerate one extra `div`. Because the container is
  `display: contents`, it does not affect flex or grid layout.
- Components have one HTML root each, and any structure-sensitive code is the integrator's to change
  (see Code ownership).

Avoid it when:

- Structure-sensitive code depends on the exact structure and cannot be changed.
- The parent element rejects a `div`, such as `table` or `select`. Use option 2.
- A component has a fragment or several roots. Use option 3 or 4.

### 2. Configured wrapper

Keep the container but choose its element and display. `as` accepts any HTML element that can have
children, or a component that forwards the container's attributes, children, and ref to its root.
`displayContents={false}` keeps the container's own box and semantics. `clickable` marks the
plan's roots as click targets when they are not semantic. `wrapperProps` passes `className`, `id`,
`style`, `aria-*`, and `data-*` attributes to the container in every render state.

```tsx
<table>
  <ExperienceRenderer
    experience={rowsPlan}
    config={rowRegistry}
    as="tbody"
    displayContents={false}
    wrapperProps={{ className: 'rows' }}
  />
</table>
```

Use it when:

- The parent element requires a specific child element, such as `tbody` in a `table`.
- Structure-sensitive code that cannot be changed keys on the container's element type or position,
  and a container of the right element type satisfies it.
- The integrator needs styling or accessibility hooks on the container, such as `className`, `id`,
  or `aria-*`, through `wrapperProps`. A consumer `style` is merged after `display: contents`, so it
  can override `display`. `data-ctfl-*` attributes are reserved for tracking, and the SDK's values
  override them.
- The integrator still wants the SDK to own tracking with no extra wiring.

Avoid it when:

- No extra element is acceptable, because structure-sensitive code that cannot be changed keys on
  anything the container would alter. Use option 3 or 4.

### 3. No wrapper, tracking attributes on the rendered element

Pass `as={false}`. The integrator places the plan's `trackingAttributes` on an element it already
renders, and components apply their node's `trackingAttributes` to their roots.

```tsx
<ExperienceRenderer experience={plan} config={registry} as={false}>
  {(content, { trackingAttributes }) => <main {...trackingAttributes}>{content}</main>}
</ExperienceRenderer>;

function Hero({ title }: { title: string }) {
  const { trackingAttributes } = useExperienceNode();
  return (
    <section {...trackingAttributes}>
      <h1>{title}</h1>
    </section>
  );
}
```

A component with several roots spreads the same `trackingAttributes` on each root.

Use it when:

- The DOM must not gain an element because structure-sensitive code that cannot be changed depends
  on it, or the parent element rejects any container.
- The elements that should be tracked are ones the components already render.
- Markup produced on the server must carry tracking attributes. Attributes survive in the HTML
  without client React, unlike a ref (see option 4).
- A component renders several roots. The same attributes apply to each.

Avoid it when:

- Code that cannot be changed enumerates or clones `dataset` or `attributes`, or rewrites an
  element's attributes after render. Other `data-*` names cannot collide with `data-ctfl-*`, but such
  code can still strip or copy the SDK's attributes.
- The element is a component that does not forward rest props, so the attributes are dropped. Use
  option 4 if it forwards a `ref`.
- The element that receives the plan's attributes does not contain every node root of the plan. The
  Web SDK resolves keys through the nearest plan container, so roots outside it are not tracked.
- The application needs a root the attribute route cannot carry, such as a text-only or SVG root.
  Use option 4 on a real wrapping element.

### 4. No wrapper, a ref on the rendered element

With `as={false}` and no container attributes, `trackingRef` registers each root through
`tracking.enableElement()` with the node's scope as `data`. It adds no data attributes and clears the
registration on unmount. `trackViews`, `trackHovers`, and `trackClicks` set to `false` skip one
interaction. `clickable` counts clicks on a non-semantic element. A component with several roots
applies `getTrackingRef(key)` to each root, with a distinct stable key.

```tsx
<ExperienceRenderer experience={plan} config={registry} as={false} clickable />;

function SplitCard() {
  const { getTrackingRef } = useExperienceNode();
  return (
    <>
      <article ref={getTrackingRef('body')}>Body</article>
      <aside ref={getTrackingRef('aside')}>Related content</aside>
    </>
  );
}
```

Use it when:

- Code that cannot be changed enumerates, clones, or strips `data-*` attributes, so the SDK's
  attributes would not survive.
- The markup must stay free of SDK attributes.
- The tracked element is a component that forwards `ref` but not rest props.
- The integrator wants per-element opt-in with the global automatic settings off, or per-element
  options that change after mount. The ref registers through `tracking.enableElement()`, which does
  not depend on the global settings and re-registers when options change.

Avoid it when:

- The markup is rendered on the server and is never hydrated by React. Refs do not run there, so use
  option 3. Tracking starts when the browser SDK runs either way.
- The component cannot forward a `ref` to a DOM element. Use option 3 if it forwards rest props.
- The integrator relies on one global switch to turn tracking off. Ref-registered elements ignore it,
  so opt out per interaction with `trackViews`, `trackHovers`, or `trackClicks`.
- The root is text-only, SVG, or rendered into a portal. Wrap it in a real element.

### 5. Hook in the component that owns the element

`useExperienceNode` returns `trackingAttributes`, `trackingRef`, `getTrackingRef`, and `attribution`
for a component that does not receive the renderer's forwarded props, such as a descendant of a
registered component or a design-system component. It is the same hook that options 3 and 4 use,
called where the element lives.

```tsx
function Badge({ label }: { label: string }) {
  const { trackingRef } = useExperienceNode();
  return <span ref={trackingRef}>{label}</span>;
}
```

The hook returns both carriers. Use `trackingRef` for a single element the component renders and
owns. Use `trackingAttributes` when the element is server-rendered or its component forwards rest
props but not a `ref`, with the same trade-offs as options 3 and 4.

Use it when:

- The tracked element is rendered below the registered component, such as inside a design-system
  component or a deep child.
- The node's attribution is needed outside JSX, for example for a prop, a hook, or an effect.

Avoid it when:

- The same element also receives the renderer's forwarded attributes. Track each element through one
  carrier.
- The integrator wants the renderer to supply the carriers. Option 1 does.
- A component that is not rendered as a node of a plan calls the hook. It has no attribution and its
  carriers are inert.

### 6. Your own `ExperienceRenderer`-style component

For a host with its own container, error, and unknown-node behavior, compose the SDK's building
blocks: `resolveNodeProps`, `ExperienceNode`, and `createExperienceNode` from the adapter's
`custom-renderer` entry, and `resolveExperienceTrackingAttributes` for the container. The component
can attach either carrier, as in options 3 to 5.

```tsx
function ManagedExperience({ plan, config }: ManagedExperienceProps) {
  return (
    <section
      {...resolveExperienceTrackingAttributes(plan.attribution)}
      style={{ display: 'contents' }}
    >
      {plan.nodes.map((node, index) => {
        const resolved = resolveNodeProps(node, config);
        return resolved.status === 'resolved' ? (
          <ExperienceNode key={node.nodeId ?? index} node={resolved} />
        ) : (
          <UnknownNode key={node.nodeId ?? index} id={resolved.id} />
        );
      })}
    </section>
  );
}
```

Use it when:

- The integrator is building a shared component whose container, error state, or unknown-node state
  `ExperienceRenderer` cannot express, such as a design system's own layout or placeholder.
- Neither a configured wrapper nor a hook inside one component fits, because the component also owns
  the plan's rendering.

Avoid it when:

- The integrator wants `ExperienceRenderer`'s diagnostics, error boundary, and fallbacks. Each would
  be reimplemented.
- A configured wrapper or option 5 would do. The component then follows changes in the SDK's
  exported helpers at the integrator's cost.

### 7. Web SDK directly

Use `@contentful/experiences-web` without a framework adapter, from any framework or plain
JavaScript. Two routes exist, and an application can use both.

**Attributes.** Put tracking attributes on a plan container and its node roots; automatic tracking
finds them, including elements added or removed later. `resolveExperienceTrackingAttributes()` from
`@contentful/experiences-web/tracking-attributes` builds the attribute set from plan or node
attribution.

```ts
// Plan attribution goes on the container; node attribution goes on each node root.
function stamp(element: HTMLElement, attributes: TrackingAttributes) {
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined) element.setAttribute(name, value);
  }
}

stamp(containerElement, resolveExperienceTrackingAttributes(plan.attribution));
stamp(rootElement, resolveExperienceTrackingAttributes(node.attribution));
```

**Manual.** Register an element, or report an interaction without any element.

```ts
// Element-based: no attributes needed. `data` is a scope from `plan.attribution.scopes`.
experiences.tracking.enableElement('views', element, { data: scope });
experiences.tracking.clearElement('views', element);

// Element-free: the application supplies the identifiers and durations.
await experiences.trackView({
  entityId: scope.entityId,
  entityKind: scope.entityKind,
  viewId: crypto.randomUUID(),
  viewDurationMs: 0,
});
await experiences.trackClick({ entityId: scope.entityId, entityKind: scope.entityKind });
```

Use it when:

- The application does not use a framework adapter, or the integrator is building one.
- No DOM element represents the interaction, such as a conversion that happens elsewhere.
- The integrator wants full control of when, and for which element, an interaction is reported.

Avoid it when:

- The integrator calls `trackView()` or `trackClick()` directly and expects the SDK to supply a view
  ID, a duration, or deduplication. The integrator supplies `viewId` and `viewDurationMs` and decides
  when to report.
- Clicks must count on a non-semantic element. Direct `trackClick()` has no click-path rules, but
  element-based click detection needs a clickable path, or the `data-ctfl-clickable` attribute.
- The integrator registers elements that stay in the document after tracking should stop. Call
  `clearElement()` for those. The SDK drops overrides for elements removed from the document.
- The integrator needs plan attribution but did not request it. Request `sourceMap` with the fetch.

## Server-rendered markup in Next.js

Server rendering is not an additional option. It applies options 1 to 3 on the server: the server
writes the same tracking attributes, and the browser's automatic tracking observes the markup after
the Web SDK starts. Browser tracking needs no separate analytics runtime.

- The server `ExperienceRenderer` renders the container, or no container with `as={false}` and
  `trackingAttributes` in the render context, as in options 1 to 3. The server `trackingRef` does
  nothing because refs do not run on the server.
- The server `ExperienceRenderer` matches the client component: it defaults to `display: contents`,
  honors `displayContents`, and accepts `wrapperProps`. Direct props take precedence over
  `wrapperProps`.
- For markup the integrator renders directly, `resolveExperienceTrackingAttributes()` from
  `@contentful/experiences-nextjs/tracking-attributes` builds the attributes from plan or node
  attribution.
- Client Components import the same `ExperienceRenderer`, `useExperienceNode`, and helpers from the
  package's `/client` entry.

## Why the breadth is justified

The table maps integrator situations to the options that serve them. No single option appears in
every row, which is the reason the SDK keeps more than one.

| Integrator situation                                                   | Options that fit | What decides it                                                                                                                    |
| ---------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Small team, little personalization experience, wants analytics quickly | 1                | Nothing about the parent element or surrounding code needs a decision.                                                             |
| Green-field app, no markup constraints                                 | 1, 2             | Whether the parent element accepts a `div`.                                                                                        |
| Brown-field app with structure-sensitive code the team can change      | 1, 2             | Update the code; the container is then harmless.                                                                                   |
| Brown-field app with structure-sensitive code the team cannot change   | 2, 3, 4          | Whether a container of the right element type is enough.                                                                           |
| Tables, lists, and selects as parent elements                          | 2, 3, 4          | Whether the parent element accepts the container element.                                                                          |
| Components with a fragment or several roots                            | 3, 4             | The same attributes apply to each root; refs need a key per root.                                                                  |
| Code that strips, clones, or enumerates `data-*` attributes            | 4, 5, 6\*, 7     | Attributes must not be the only carrier.                                                                                           |
| Design system with its own container, error, and unknown-node states   | 5, 6             | Whether the tracked element is the one the renderer passes props to.                                                               |
| Server-rendered or static markup                                       | 1, 2, 3          | Attributes survive without client React; refs need it. See [Server-rendered markup in Next.js](#server-rendered-markup-in-nextjs). |
| Analytics only, no personalization                                     | Any              | A plan without personalization still carries attribution.                                                                          |
| Text-only, SVG, or portal roots                                        | 4, 7             | A real element must be registered.                                                                                                 |
| Framework without an adapter, or a custom adapter                      | 7                | No adapter layer is available.                                                                                                     |
| Interactions with no rendered Experience, such as conversions          | 7                | No element exists to observe.                                                                                                      |

\* Option 6 can use either `trackingRef` or `trackingAttributes`. In this row it must use the ref.

## Consequences

- Most integrators use option 1 and never meet the others. Defaults stay simple.
- Every option reaches the same delivery path, so consent, profile, and queue behavior are the same
  everywhere. A change to delivery applies to all options.
- The global disable is enforced at the shared delivery path, not in each option, so every option
  inherits it.
- Matching the Optimization SDK Suite's names and option ladder lets integrators and documentation
  carry over between the suites. Where the plan model forces a difference, the difference is limited
  to the unit of tracking (scopes), the per-plan container, and the keyed ref for several roots.
- The adapters expose several surfaces (renderer props, render context, hook results, exported
  helpers) that must stay consistent with the Web SDK's attributes and `tracking` methods. The
  Next.js adapter mirrors them.
- Keeping every option has a cost. Maintainers carry a larger test and reference-implementation
  matrix, and each public change to the Web SDK's attributes or `tracking` methods must be mirrored
  across the adapter and direct-use surfaces. Drift between them is the main risk.
- Reference implementations cover common and some uncommon cases. They cannot cover every
  combination, so the guides explain each option and its constraints.
- Integrators who choose options 3 to 7 accept ownership of markup, cleanup, and constraints
  described above in exchange for control.

## Appendix: illustrative adapters for other frameworks

These sketches show what the same options look like on top of the Web SDK in Angular and Svelte, so
readers can anticipate the differences from React. They are illustrative only and are not tested.

Expected differences from React:

- Directives, actions, and template refs bind to the integrator's own element, so options 3 and 4 are
  the natural default and the container options (1 and 2) are less relevant.
- Cleanup follows each framework's destroy hook. Call `clearElement()` there so elements that stay in
  the document stop tracking.
- Component conventions for forwarding attributes and refs follow each framework's own model.
- Server rendering and hydration follow each framework's own model; attributes written on the server
  work the same way as in Next.js.

### Angular

```ts
@Directive({ selector: '[ctflTrack]', standalone: true })
export class CtflTrackDirective {
  readonly ctflTrack = input.required<ScopeAttribution>();
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly tracking = inject(ExperiencesService).tracking;

  constructor() {
    effect((onCleanup) => {
      const data = this.ctflTrack();
      this.tracking.enableElement('views', this.element, { data });
      onCleanup(() => this.tracking.clearElement('views', this.element));
    });
  }
}
```

```html
<article [ctflTrack]="scope()">…</article>
<!-- Attribute route: [attr.data-ctfl-scopes]="attributes()['data-ctfl-scopes']" -->
```

### Svelte

```ts
export function track(node: HTMLElement, data: ScopeAttribution) {
  experiences.tracking.enableElement('views', node, { data });
  return {
    update: (next: ScopeAttribution) =>
      experiences.tracking.enableElement('views', node, { data: next }),
    destroy: () => experiences.tracking.clearElement('views', node),
  };
}
```

```svelte
<article use:track={scope}>…</article>
<!-- Attribute route: <article {...resolveExperienceTrackingAttributes(attribution)}> -->
```

[web-tracking]: ../../packages/web/README.md#interaction-tracking
