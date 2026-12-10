# Support experience tracking through a layered set of consumer options

- **Date:** 2026-12-10
- **Status:** Proposed
- **Scope:** Experiences SDK: Web SDK, Node SDK, and the framework adapters

## Summary

The SDK tracks how visitors interact with rendered Experiences and Fragments: views, clicks, and
hovers. The same tracking works with or without personalization. The SDK supports it through a set
of options. Options 1 to 4 form a ladder: the default needs almost no work from the integrator, and
each step hands the integrator more control over markup and lifecycle in exchange for more
application code. Options 5 to 7 cover composition and use without a framework adapter. This ADR
records those options, who each one fits, and why the SDK keeps all of them.

## Context

### Terms

- **Integrator** - A customer engineer who renders Experiences in an application.
- **Plan** - The render plan for one Experience. It carries plan attribution when attribution is
  requested.
- **Scope** - One reportable occurrence of an Experience or Fragment inside a plan. Each scope has a
  plan-local key and carries the identifiers an event needs, such as the entity ID, entity kind,
  variant, and optimization.
- **Plan attribution** - The record of every scope in a plan, keyed by occurrence key.
- **Plan container** - The element that holds one rendered plan. It carries plan attribution as
  `data-ctfl-attribution`.
- **Node root** - The outermost DOM element a rendered node produces. A node root carries the keys
  of the scopes it roots as `data-ctfl-scopes`.
- **Tracking attributes** - The `data-ctfl-*` attributes on a plan container or node root.
  `getTrackingAttributes()` builds them from attribution. `data-ctfl-track-views`,
  `data-ctfl-track-hovers`, and `data-ctfl-track-clicks` override one interaction on one element.
- **Automatic tracking** - The Web SDK finds elements that carry tracking attributes and observes
  them. Views, clicks, and hovers are on by default.
- **Manual tracking** - The application registers an element with `tracking.enableElement()` and
  `clearElement()`, supplying a scope as `data`, or reports an interaction directly with
  `trackView()`, `trackClick()`, or `trackHover()`. A registered element needs no `data-ctfl-scopes`
  attribute.
- **Structure-sensitive code** - CSS or scripts that depend on the exact DOM around a node, such as
  child selectors, `:nth-child`, `parentElement` traversal, or scripts that walk the DOM.
- **Analytics events** - Events the SDK sends to the Analytics API for interactions: `trackView`,
  `trackClick`, and `trackHover`.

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

A small team new to personalization wants the least work. A brown-field application with markup it
cannot change needs control over the DOM. A design system needs control over how components render.
Serving all three with one design would either burden the first or constrain the others.

### How tracking is layered

| Layer                              | Role in tracking                                                                                                                                         |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@contentful/experiences-sdk-core` | Resolves plans and builds tracking attributes. It has no dependencies.                                                                                   |
| `@contentful/experiences-runtime`  | Builds events, applies consent, and delivers them. It is shared by the Web and Node SDKs.                                                                |
| `@contentful/experiences-web`      | Detects views, clicks, and hovers in the browser. Provides automatic and manual tracking. Framework-agnostic.                                            |
| `@contentful/experiences-node`     | Sends events from the server for one request.                                                                                                            |
| Framework adapters                 | Render plans, supply the plan container and tracking attributes, and expose the Web SDK's `tracking` methods. They have no tracking engine of their own. |
| `@contentful/experiences-nextjs`   | Glue over the React adapter and the Node SDK. Server-rendered markup carries the same tracking attributes.                                               |

Detection and delivery are separate. Detection decides that an interaction happened. Delivery builds
a valid event, checks consent, and sends it. Every option below changes only how an element becomes
tracked. Delivery is identical for all of them.

### Behavior shared by every option

- **Consent and profile.** Consent gates all tracking: automatic, attribute-driven, manual, and
  direct. Until event consent is granted, only event types in `allowedEventTypes` are sent. Analytics
  events need a profile in SDK state, and an event without one is dropped.
- **Precedence per element.** An explicit `enableElement()` or `disableElement()` override wins, then
  a `data-ctfl-track-*` attribute, then the global automatic setting.
- **Turning tracking off.** The Web SDK's `autoTrackEntryInteraction` switches automatic views,
  hovers, or clicks off globally. The per-kind `trackViews`, `trackHovers`, and `trackClicks` props
  on a renderer override it for the nodes it renders. Manual registration ignores the global
  setting; opt out per interaction instead.
- **Manual data wins.** When an element is registered with valid scope `data`, that data takes
  precedence over the element's attributes, so the element is not measured twice.
- **Which scopes report what.** Views are reported for Experiences and Fragments. Clicks and hovers
  are reported for Fragments.
- **Analytics without personalization.** A plan without personalization still carries attribution,
  so every option works for it. An application that wants analytics only can use any of them.
- **Attribution must be present.** Options that read attribution need the plan to carry it. The Web
  SDK requests it whenever an automatic interaction type is enabled. A plan supplied by the Node SDK
  or a free fetch function must request it explicitly.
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
  markup and lifecycle in return for more application code, through the same configuration,
  components, helpers, and `tracking` methods.
- **Composable at the top.** Advanced integrators can assemble the facilities the SDK uses
  internally (options 6 and 7).
- **The visitor's experience comes first.** Tracking is secondary to what the visitor sees. A
  tracking failure, missing consent or profile, or unsupported markup must not surface as an error,
  break rendering, or change the content shown. This is a goal across the SDK suite, not only for
  tracking.

## The options

Options 1 to 4 run from least integrator friction to most application ownership. Options 5 and 6
reach attribution from components and hosts that the default renderer cannot serve. Option 7 uses
the Web SDK without a framework adapter. Examples use the React adapter unless an option says
otherwise.

Three conditions decide which option fits. Each option's lists refer back to them.

- **Code ownership.** Structure-sensitive code only justifies leaving the default container when the
  integrator cannot change it, for example because it is third-party or maintained by another team.
  Code the integrator owns is better changed, which keeps option 1.
- **Parent element validity.** A `div` is invalid inside parent elements such as `table`, `tbody`,
  `ul`, `select`, or SVG, and inside phrasing-only parents.
- **Root shape.** Tracking attaches to a node's outermost DOM elements. A component with one HTML
  root forwards attributes and a ref to it. A component with a fragment, several roots, or no
  forwarding needs more.

### 1. Default plan container

The renderer wraps each plan in one `div` with `display: contents`. The container carries plan
attribution, so it adds no layout box. Each component receives the tracking attributes and a ref for
its node and forwards them to its outermost HTML element. No per-node wrapper is added.

```tsx
<ExperienceRenderer experience={plan} config={registry} />;

// A registered component forwards what it receives to its root.
const Card = forwardRef<HTMLElement, CardProps>(function Card({ title, ...rest }, ref) {
  return (
    <article {...rest} ref={ref}>
      <h3>{title}</h3>
    </article>
  );
});
```

Use it when:

- The integrator wants tracking with no extra decisions. This is the common case.
- The code around the Experience can tolerate one extra `div`. Because the container is
  `display: contents`, it does not affect flex or grid layout.
- Components have one HTML root each, and any structure-sensitive code is the integrator's to change
  (see Code ownership).

Avoid it when:

- Structure-sensitive code depends on the exact structure and cannot be changed.
- The parent element rejects a `div`, such as `table` or `select`. Use option 2.
- A component has a fragment or several roots. Use option 3.

### 2. Configured plan container

Keep one container per plan but choose its element and attributes. `as` accepts an HTML element or a
component that forwards the container's attributes, children, and ref to its actual root. `rootProps`
passes `className`, `id`, `style`, `aria-*`, and `data-*` attributes to the container. A consumer
`style` is merged after `display: contents`, so it can override `display`. The SDK owns the plan
attribution and the children.

```tsx
<table>
  <ExperienceRenderer
    experience={rowsPlan}
    config={rowRegistry}
    as="tbody"
    rootProps={{ style: { display: 'table-row-group' } }}
  />
</table>
```

Use it when:

- The parent element requires a specific child element, such as `tbody` in a `table`.
- Structure-sensitive code that cannot be changed keys on the container's element type or position,
  and a container of the right element type satisfies it.
- The integrator needs styling or accessibility hooks on the container.
- The integrator still wants the SDK to own tracking with no extra wiring.

Avoid it when:

- No extra element is acceptable, because structure-sensitive code that cannot be changed keys on
  anything the container would alter. Every plan renders a container, so use option 6 and place the
  container's attributes on an element the application already renders.

### 3. Named root binding

For a component with a fragment, several roots, or its own ref handling, the component declares a
named root prop. The renderer passes a binding, and the component spreads `getRootProps()` onto every
actual root with a distinct stable key. The binding supplies the tracking attributes and composes the
SDK's ref with the integrator's own.

```tsx
function SplitCard({ experienceRoot }: { experienceRoot: ExperienceRootBinding }) {
  return (
    <>
      <article {...experienceRoot.getRootProps('body', { className: 'card' })}>Body</article>
      <aside {...experienceRoot.getRootProps('aside')}>Related content</aside>
    </>
  );
}

const splitCard = defineComponent({ component: SplitCard, root: { prop: 'experienceRoot' } });
```

Use it when:

- A component renders a fragment or several roots, and each root should be tracked.
- The integrator needs to compose the SDK's ref with its own object or callback refs.
- A component's root is a specialized HTML element, such as a table row.

Avoid it when:

- A component has one HTML root and forwards attributes and a ref. Option 1 needs no declaration.
- The root is text-only, an SVG element, or a portal outside the plan container. These are not
  tracked. A portal needs its own plan container.
- The binding is created on the server and passed across a server-to-client boundary. Create the
  binding in a client module.

### 4. Registering node roots manually

`onNodeRoot` receives each node's actual root element together with the scope the Web SDK should
measure. The integrator registers the element through `tracking.enableElement()` and returns cleanup.
Setting `trackViews={false}` leaves views to the registration.

```tsx
const registerView = useCallback<OnExperienceNodeRoot>(
  ({ element, data }) => {
    if (!data) return;
    experiences.tracking.enableElement('views', element, { data });
    return () => experiences.tracking.clearElement('views', element);
  },
  [experiences]
);

<ExperienceRenderer
  experience={plan}
  config={registry}
  trackViews={false}
  onNodeRoot={registerView}
/>;
```

Use it when:

- The integrator wants per-element opt-in with the global automatic settings off.
- The integrator needs per-element observer options, such as a view `root` or `rootMargin`, or wants
  to restart a measurement by clearing and registering again.
- Code that cannot be changed enumerates, clones, or strips `data-*` attributes, so a registration
  must not depend on them for the node root.

Avoid it when:

- The integrator wants the SDK to select scopes and measure without extra code. Options 1 to 3 do.
- The callback changes identity on every render. Each change runs cleanup and registers again, which
  can restart manual measurements. Memoize it.
- The integrator relies on one global switch to turn tracking off. Registered elements ignore the
  automatic setting, so opt out through `disableElement()` or by not registering.
- The markup is rendered on the server and is never hydrated by client code. Callbacks and refs do
  not run there, so use option 1, 2, or 3.

### 5. Attribution from component context

A component that does not receive the renderer's forwarded props, such as a deep child inside a
design-system component, reads its node's attribution from context and builds the attributes itself.

```tsx
function Hero({ title }: { title: string }) {
  const contentful = useContentfulComponent();
  return <section {...getTrackingAttributes(contentful?.attribution)}>{title}</section>;
}
```

`getTrackingAttributes()` returns an empty object when the node roots no scope, so the component
needs no condition around it.

Use it when:

- The element that should be tracked is rendered below the component the renderer passes props to.
- The integrator needs attribution data outside JSX, for example for a prop or an effect.

Avoid it when:

- The same component also forwards the renderer's attributes to the same element. Track each element
  through one carrier.
- The element is a component that does not forward rest props, so the attributes are dropped. Use
  option 4 if it forwards a `ref`.
- The integrator needs per-element observer options or restartable measurements. Use option 4.

### 6. Your own renderer

For a host that renders a plan itself, such as a design system with its own error and unknown-node
behavior, compose the SDK's building blocks from the adapter's `custom-renderer` entry:
`resolveNodeProps`, `ExperienceNode`, and `createExperienceNode`, together with the types for root
bindings and node-root callbacks. The host renders the plan container itself and spreads
`getTrackingAttributes(plan.attribution)` onto it.

```tsx
function ManagedExperience({ plan, config }: ManagedExperienceProps) {
  return (
    <section {...getTrackingAttributes(plan.attribution)} style={{ display: 'contents' }}>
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

- The integrator builds a shared component that owns the container, the error state, or the
  unknown-component state in ways `ExperienceRenderer` cannot express.
- Neither a configured container nor a root binding fits, because the host also owns the plan's
  rendering.

Avoid it when:

- The integrator wants the renderer's diagnostics, error boundary, and fallbacks. Each would be
  reimplemented.
- A configured container or option 5 would do. The host then follows changes in the SDK's exported
  helpers at the integrator's cost.

### 7. Web SDK directly

Use `@contentful/experiences-web` without a framework adapter, from any framework or plain
JavaScript. Two routes exist, and an application can use both.

**Attributes.** Put tracking attributes on a plan container and its node roots; automatic tracking
finds them, including elements added or removed later. `getTrackingAttributes()`, also exported from
`@contentful/experiences-web/tracking-attributes`, builds them from attribution.

```ts
// Plan attribution goes on the container; node attribution goes on each node root.
function stamp(element: HTMLElement, attributes: TrackingAttributes) {
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined) element.setAttribute(name, value);
  }
}

stamp(containerElement, getTrackingAttributes(plan.attribution));
stamp(rootElement, getTrackingAttributes(node.attribution));
```

**Manual.** Register an element, or report an interaction without any element.

```ts
// Element-based: no data-ctfl-scopes needed. `data` is a scope from `plan.attribution.scopes`.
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
  `clearElement()` for those.
- The integrator needs plan attribution but did not request it. Request `sourceMap` with the fetch.

## Server-rendered markup

Server rendering is not an additional option. It applies options 1 to 3 on the server: the server
writes the same tracking attributes, and the browser's automatic tracking observes the markup after
the Web SDK starts.

- The server renderer renders the same plan container and accepts `as` and `rootProps`. Server root
  props exclude refs, because refs do not run on the server.
- Tracking attributes written on the server work without client React. Registration through
  `onNodeRoot` or a ref needs client code.
- For markup the integrator renders directly, `getTrackingAttributes()` builds the attributes from
  plan or node attribution. It is exported from the server entries of the React and Next.js adapters.
- For opaque server content that renders several attributed roots, `ManualViewTracking` marks the
  region so that each real root is measured as its own view. Explicit element overrides still win.
- Client Components import the same renderer, hooks, and helpers from the adapter's client entry.
- Tracking starts when the browser SDK runs. It does not wait for profile handoff hydration.

## Why the breadth is justified

The table maps integrator situations to the options that serve them. No single option appears in
every row, which is the reason the SDK keeps more than one.

| Integrator situation                                                   | Options that fit | What decides it                                                                                                            |
| ---------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Small team, little personalization experience, wants analytics quickly | 1                | Nothing about the parent element or surrounding code needs a decision.                                                     |
| Green-field app, no markup constraints                                 | 1, 2             | Whether the parent element accepts a `div`.                                                                                |
| Brown-field app with structure-sensitive code the team can change      | 1, 2             | Update the code; the container is then harmless.                                                                           |
| Brown-field app with structure-sensitive code the team cannot change   | 2, 6             | Whether a container of the right element type is enough.                                                                   |
| Tables, lists, and selects as parent elements                          | 2                | Whether the parent element accepts the container element.                                                                  |
| Components with fragments, several roots, or their own refs            | 3                | Whether each actual root must be tracked.                                                                                  |
| Code that strips, clones, or enumerates `data-*` attributes            | 4, 6, 7          | Attributes must not be the only carrier.                                                                                   |
| Design system that owns how its components render                      | 5, 6             | Whether the tracked element is the one the renderer passes props to.                                                       |
| Server-rendered or static markup                                       | 1, 2, 3, 5       | Attributes survive without client code; refs and callbacks need it. See [Server-rendered markup](#server-rendered-markup). |
| Analytics only, no personalization                                     | Any              | A plan without personalization still carries attribution.                                                                  |
| Framework without an adapter, or a custom adapter                      | 7                | No adapter layer is available.                                                                                             |
| Interactions with no rendered Experience, such as conversions          | 7                | No element exists to observe.                                                                                              |

## Consequences

- Most integrators use option 1 and never meet the others. Defaults stay simple.
- Every option reaches the same delivery path, so consent, profile, and queue behavior are the same
  everywhere. A change to delivery applies to all options.
- The global disable is enforced at the shared delivery path, not in each option, so every option
  inherits it.
- The adapters expose several surfaces (container props, root bindings, node-root callbacks, context
  accessors, exported helpers) that must stay consistent with the Web SDK's attributes and `tracking`
  methods. The Next.js adapter mirrors them.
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

- Directives, actions, and template refs bind to the integrator's own element, so options 3 to 5 are
  the natural default and the container options (1 and 2) are less relevant.
- Cleanup follows each framework's destroy hook. Call `clearElement()` there so elements that stay
  in the document stop tracking.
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
<!-- Attribute route: <article {...getTrackingAttributes(attribution)}> -->
```

[web-tracking]: ../../packages/web/README.md#interaction-tracking
