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

The same mechanism serves interoperability. Every element the SDK renders for a plan, whether it
stands for the Experience, a Fragment, a slot, or a component, is exposed through a registry, so
adjacent packages can attach behavior to it. Analytics is the first consumer of that registry and
reports only on Experiences and Fragments. This ADR concentrates on analytics.

## Context

### Terms

- **Integrator** - A customer engineer who renders Experiences in an application.
- **Plan** - The render plan for one Experience: a tree of nodes. Each node is an instance of a
  registered component or Experience Template, and slots nest further nodes.
- **Reference** - Anything in a plan that an element can stand for: the Experience, a Fragment, an
  inline Fragment, a slot, or a `component`. Each reference has a plan-local key derived from the
  plan's structure, so every layer derives the same key for the same reference.
- **`component`** - In configuration and in references, a Component node or an Experience Template
  node, the two kinds registered through `Config`. Elsewhere in this ADR, "component" means a
  framework component.
- **Scope** - A reference that analytics reports on: one reportable occurrence of an Experience or
  Fragment inside a plan. Each scope carries the identifiers an event needs, such as the entity ID,
  entity kind, variant, and optimization.
- **Plan attribution** - The record of every reference in a plan, keyed by reference key. Each node
  also carries its own attribution: the scopes it belongs to, the scopes it is the top-level node
  of, its own reference, and the reference of the slot it sits in directly.
- **Plan occurrence** - One rendered instance of a plan on a page. Two copies of the same plan are
  separate occurrences.
- **Registry** - The SDK's record of which elements stand for which references. Analytics and
  adjacent packages both read it.
- **Plan wrapper** - The element the renderer renders around one plan by default. It is the
  Experience's tracked element, and it carries the plan's attribution.
- **Attribution element** - The element that carries the plan's attribution, which supplies the
  lookup from keys to scopes. It is the plan wrapper by default. With `wrapper={false}` it is an
  element the integrator supplies with the plan's `trackingAttributes`.
- **Reference run** - The consecutive sibling nodes that make up one reference: a Fragment, an
  inline Fragment, a slot, or a composed template or component. The top-level nodes of a reference
  always form one run.
- **Scope wrapper** - The element the renderer renders around the reference run of a Fragment. It
  carries the Fragment's tracking attributes, so components forward nothing.
- **Reference wrapper** - The element the renderer renders around a reference: the plan wrapper, a
  scope wrapper, or the wrapper of a slot or a `component`. Each reference has its own wrapper, except
  that the plan wrapper is also the Experience's wrapper, because the Experience's top-level node is
  always an Experience and no separate node stands for the plan.
- **Node root** - The outermost DOM element a node renders. A node renders several roots when it
  renders a fragment.
- **Tracked element** - The DOM element the SDK observes for a scope: the plan wrapper (or the
  integrator's attribution element) for the Experience, the scope wrapper for a Fragment, or a node
  root when the renderer does not wrap the scope.
- **Tracking attributes** - `data-ctfl-*` attributes on the attribution element and on each tracked or
  referenced element. The attribution element carries the plan's attribution and the Experience's scope, and
  any other element carries the references it represents. Other attributes override one
  interaction on one element.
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

### What gets referenced and what gets tracked

Every element of a plan can be referenced, and analytics tracks a subset. The registry covers a
reference of every kind: the Experience, Fragments, inline Fragments, slots, and each `component`.
Adjacent packages can attach behavior to any of them. Analytics reads the same registry and reports
only on scopes, which are Experiences and Fragments.

Tracking attaches to scopes, not to nodes. A scope can span several nodes, and a node can belong to
several scopes.

- **Scope kinds.** Views are reported for Experiences and Fragments. Clicks and hovers are reported
  for Fragments. A click is attributed to the innermost Fragment of the nearest tracked element.
- **A scope is tracked through one element.** By default the plan wrapper is the Experience's
  tracked element, and the renderer wraps each Fragment's reference run in a scope wrapper, which is the
  Fragment's tracked element. Nodes inside the run carry nothing. When the renderer does not wrap a
  scope, each top-level node of its run is a tracked element, and all of them report the same scope
  as one view, click, and hover series. A node nested inside a top-level node, for example in one of
  its slots, is not top-level for that scope, so for that scope its attributes are empty and its
  tracking ref does nothing. A node can still be top-level for another scope and carry that scope's
  attributes. Components apply their carriers unconditionally, and the SDK decides which ones take
  effect.
- **Every node kind is covered the same way.** Registered components, Experience Templates, and
  nodes inside slots are all nodes with attribution. The attribution element supplies the lookup
  that turns keys into references.
- **Slots and components are wrapped too.** By default the renderer wraps each slot and each
  `component` the way it wraps a Fragment, and analytics ignores those wrappers. A slot is always
  one run. A Fragment inside it gets its own wrapper. Each of these references maps to a real node
  or run, so each has its own wrapper. Only the plan and the Experience share one, the plan wrapper.
- **Many to many.** A Fragment rendered as several root elements is one wrapper, and one view,
  click, and hover series. Each Fragment gets its own wrapper, so a Fragment nested inside
  another, or covering the same run, gets its own wrapper inside the outer one. By default the plan wrapper
  surrounds them all, so an Experience has one wrapper. Reports follow the scope-kind rules above.
  Two copies of the same plan, each with its own plan wrapper or attribution element, are separate
  occurrences.
- **Not tracked automatically.** A node without an ID, a plan fetched without a source map, a root
  rendered into a portal outside the plan wrapper or attribution element, and an unregistered node
  whose fallback does not apply the same carriers. For a portal root, the integrator registers the portaled element with
  `trackingRef` (option 4) or manually (option 7).

### How tracking is layered

| Layer                              | Role in tracking                                                                                                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@contentful/experiences-sdk-core` | Resolves plans, derives reference keys and attribution, and groups reference runs. It has no dependencies.                                                                            |
| `@contentful/experiences-runtime`  | Holds the registry and the attribution state, builds tracking attributes and events, applies consent, and delivers them. Shared by the Web and Node SDKs, and independent of the DOM. |
| `@contentful/experiences-web`      | Finds referenced elements in the browser, and detects views, clicks, and hovers for scopes. Provides automatic and manual tracking. Framework-agnostic.                               |
| `@contentful/experiences-node`     | Sends events from the server for one request, and hands the plan's attribution to the browser.                                                                                        |
| Framework adapters                 | Render plans, supply the reference wrappers, and expose tracking attributes and refs to components. They have no tracking engine of their own.                                        |
| `@contentful/experiences-nextjs`   | Glue over the React adapter and the Node SDK. Server-rendered markup carries the same attributes.                                                                                     |

Detection and delivery are separate. Detection decides that an interaction happened. Delivery builds
a valid event, checks consent, and sends it. Every option below changes only how an element becomes
referenced. Delivery is identical for all of them.

```mermaid
flowchart LR
  core["sdk-core<br/>plans, references, keys, run grouping"]
  app["Application code"]
  subgraph carriers["How an element is referenced (options 1 to 7)"]
    adapters["Framework adapters and Next.js<br/>wrappers, attributes, refs"]
    manual["Attributes, refs, and manual calls<br/>written by the application"]
  end
  subgraph runtime["experiences-runtime"]
    registry["registry and attribution<br/>elements, references, plan data"]
    events["builds events, applies consent"]
  end
  web["experiences-web<br/>detects views, clicks, hovers"]
  other["Adjacent packages<br/>attach behavior to referenced elements"]
  node["experiences-node<br/>server-side events, hand-off"]
  api[("Analytics API")]

  core --> adapters
  core --> web
  adapters -->|"attributes and refs"| registry
  manual -->|"attributes, refs, register"| registry
  app --> adapters
  app --> manual
  app --> node
  node -->|"attribution hand-off"| registry
  registry -->|"Experiences and Fragments"| web
  registry --> other
  web -->|"interaction"| events
  node --> events
  events -->|"consent and profile allow it"| api
```

The following sequence shows one view from detection to delivery. Only the first step differs between
options.

```mermaid
sequenceDiagram
  participant V as Visitor
  participant E as Tracked element
  participant W as Web SDK
  participant R as Runtime
  participant A as Analytics API

  Note over E,W: Attributes, a ref, or enableElement() make the element tracked
  W->>E: observe
  V->>E: element becomes visible
  W->>W: resolve the element's scope
  W->>R: view interaction with the scope
  R->>R: check consent and allowedEventTypes, require a profile
  alt allowed and a profile exists
    R->>A: send the analytics event
  else not allowed or no profile
    R--xR: drop the event
  end
```

### How references are carried

A reference reaches the SDK by one of two paths, and both lead to the same internal state.

| Path              | How the element is linked to its reference                                                                 | Where the plan occurrence comes from                        |
| ----------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| DOM attributes    | The element carries tracking attributes with its reference keys, and the SDK finds it by scanning the DOM. | The nearest container element that carries the attribution. |
| Element reference | A ref, or a manual registration, links the element to its reference without any attribute.                 | The render root the adapter supplies for that plan.         |

- **One attribute carries every reference.** An element's attribute lists reference keys of any
  kind, and the attribute does not say which kind. The scanner for analytics resolves each key
  against the plan's attribution and tracks only the references whose recorded kind is an
  Experience or a Fragment. Other consumers read the same keys and filter by kind in the same way.
- **Keys are deterministic.** A reference's key derives from the plan's structure alone, so the
  server, the browser, and a hand-off all compute the same key. One Experience has exactly one key.
  A plan's identity is its resolved Experience and its variant selections.
- **The registry and the attribution are separate.** The registry knows which element stands for
  which key. The attribution holds the data for each reference. Either can arrive first, and a
  reference resolves once both are present. Attribution can arrive from the adapter that rendered
  the plan, from a Node SDK hand-off, from the container's attribution attribute, or from a call by
  the application. All of them write the same state, through a validating setter.
- **A plan occurrence is derived, not owned.** Each layer derives it from what it has: the nearest
  container on the DOM path, the render root on the reference path. An advanced integrator can
  supply one. When none can be derived, elements with the same plan identity and key form one
  occurrence.
- **Failure is quiet.** A missing key, a missing record, or an unknown plan is logged once at debug
  or warn level, and the element is skipped. It never throws and never changes what renders.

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
- **One carrier per reference.** Reference an element with the renderer's wrappers, with
  `trackingAttributes`, or with `trackingRef`, never with more than one. For a reference the
  renderer wraps, `trackingAttributes` is empty and `trackingRef` does nothing.
- **References resolve against the plan's attribution.** A referenced element's keys
  resolve against the nearest ancestor that is the attribution element. By default that is the plan
  wrapper. With `wrapper={false}`, it is the element the integrator puts the plan's
  `trackingAttributes` on. The renderer's `wrapper`, `scope`, and `component` settings are
  independent, so the Fragment wrappers work either way. Refs and manual registration pass their
  reference as data and need no attribution element. In development, the SDK warns once when a
  referenced element's keys have no attribution element above it.
- **Analytics without personalization.** A plan without personalization still carries attribution,
  so every option works for it. An application that wants analytics only can use any of them.
- **Attribution must be present.** Every option except direct `track*()` calls needs the plan to
  carry attribution. The Web SDK requests it whenever an automatic interaction type is enabled. When
  a plan is fetched with the Node SDK or the standalone `fetchExperience` function, the caller must
  request the source map in that fetch with `extensions: { sourceMap: {} }`.
- **Kill switches.** Two switches act on the mechanisms in this ADR, which does not define them.
  Turning off optimization stops personalization and analytics delivery only. Wrappers, attributes,
  refs, the registry, and its subscriptions keep working, and the markup is unchanged. Turning off
  instrumentation makes attributes, refs, and registration inert and stops the renderer from
  rendering wrappers, and it also stops optimization. Both switches are top-level configuration
  options, set when the SDK is configured, so the SDK does not need to react to a change at
  runtime. In both states the application renders the
  same content and surfaces no error. Direct `track*()` calls resolve as not accepted without
  throwing, so integrators add no conditionals around any carrier. A disabled state outranks
  per-element overrides, per-kind props, and consent.
  A switch gates only what the SDK adds: it stops adding a source map, a profile id, and automatic
  page events to its requests, while options the caller passes explicitly still apply. The client
  picks the simple GET transport because those options are absent, not because a switch is set.
  Blocked calls resolve `{ accepted: false, reason: 'disabled' }` and are reported to
  `onEventBlocked`.
- **Session preview.** Session preview suppresses all events.
- **Same markup everywhere.** The markup is a deterministic function of the plan, the configuration,
  and the props. Changing a prop, a setting, or a kill switch may change the markup, and the same
  inputs always produce the same markup. It never depends on the environment, such as Preview or
  production, or on hidden state.
- **Failures are quiet.** A reference that cannot be resolved is skipped with a debug or warn log.
  It never throws and never changes what renders.

The full mechanics are in the [Web SDK interaction tracking reference][web-tracking].

## Decision

Support tracking as a set of options that share one foundation, and keep all of them. Integrators
choose among them; maintainers maintain all of them.

Every option follows these principles:

- **One foundation.** Everything builds on the framework-agnostic Web SDK and the shared runtime, so
  any framework can reach full coverage and every option shares one delivery path.
- **Simple by default.** The default option wraps every reference and tracks every rendered
  Experience and Fragment for the least work. Components forward nothing, and the integrator opts
  out per kind of reference.
- **Same markup everywhere.** Configuration and props always produce predictable, deterministic
  markup, and the environment never changes it.
- **Control in exchange for ownership.** Each further option gives the integrator more control over
  markup and lifecycle in return for more application code, through the same configuration object,
  components, hooks, and `tracking` methods.
- **Composable at the top.** Advanced integrators can assemble the facilities the SDK uses
  internally (option 6).
- **Consistent with the Optimization SDK Suite.** The options and their order match the Optimization
  SDK Suite, and so do the names of hooks, carriers, and helpers wherever the concept is the same.
  Differences follow from the plan model described above and are called out where they occur. The
  `wrapper` prop is the exception: it is shaped for this SDK, and the Optimization SDK is expected
  to adopt the same pattern. `scope` has no counterpart there, because the Optimization SDK has no
  scopes.
- **The visitor's experience comes first.** Tracking is secondary to what the visitor sees. A
  tracking failure, missing consent or profile, or unsupported markup must not surface as an error,
  break rendering, or change the content shown. This is a goal across the SDK suite, not only for
  tracking.

## The options

Options 1 to 4 run from least integrator friction to most application ownership. Options 5 and 6
compose the same facilities in components that the default renderer cannot express. Option 7 uses
the Web SDK without a framework adapter. Examples use the React adapter unless an option says
otherwise.

Every example is illustrative and renders the plan described in
[The example plan](#the-example-plan), so the options can be compared. Attribute names in the markup are illustrative. From option 2 on,
the markup of every example shows each wrapper its configuration produces, including the wrappers of
slots and `component`s.

Components obtain their carriers from `useExperienceNode()`, which returns `trackingAttributes`,
`trackingRef`, `getTrackingRef(key)`, and the node's `attribution`. A node's carriers hold the
references it is responsible for when the renderer does not wrap them: its own `component`
reference, the scopes it is the top-level node of, and the slot it sits in directly. An unwrapped
slot has no element of its own, so each of its direct children carries the slot's key, and all of
them resolve to the same slot reference. A reference the renderer wraps is absent from the carriers.
Analytics ignores slot and `component` references, and adjacent packages read all of them. The hook accepts the same `trackViews`, `trackHovers`, `trackClicks`, and
`clickable` overrides as the renderer.

`getTrackingRef(key)` takes a root key, not a scope key. The integrator chooses it, and it need not
relate to anything in the plan. It only tells the roots of one component apart, so it must differ
between those roots and stay the same for the same root on every render. Different components and
component instances can reuse the same keys.

Four questions about the integrator's code decide which option fits. Each option's lists refer back
to them.

- **Does the application contain structure-sensitive code?** This is code that depends on the exact
  elements around an entry, such as CSS child selectors or scripts that walk the DOM. If it does
  and the integrator owns it, change it and keep option 1; the default wrapper is then harmless. If
  it is third-party or another team's, look at options 2 to 4: option 2 works when a wrapper of the
  right element satisfies that code, and options 3 to 5 add no element. Content editors place
  Fragments in slots, so the developer who owns that code does not choose where scope wrappers
  appear.
- **Does the parent element accept a `div`?** A `div` is invalid inside `table`, `tbody`, `ul`,
  `select`, SVG, and phrasing-only parents. In `table`, `tbody`, `tr`, and `p`, the browser's parser
  also moves a server-rendered `div` out of place, so hydration fails and React re-renders the root
  on the client. `ul` and `select` keep the `div` in place but invalid. If the parent rejects a
  `div`, use option 2 or options 3 to 5. Under a `table` slot, a row component needs both the slot
  wrapper and its own component wrapper changed or off.
- **Does a component depend on its exact slot children?** A slot wrapper, or a scope wrapper
  around a run of slot children, groups them into one child. A component that maps, filters, or counts its slot children, such as a
  carousel that treats each child as a slide, sees the run as one child. Declare the slot ungrouped
  once in the component's registration, instead of deciding at each use, and the Fragments in it use
  options 3 to 5.
- **How many roots does the component render?** This matters only without a wrapper, where
  references attach to a node's roots. A component with one HTML root forwards attributes and a ref
  to it. A component with a fragment or several roots applies the same attributes to each root, or a
  keyed ref to each root. A text-only root can carry neither. A portal root takes a ref but no
  attributes.

In short:

```mermaid
flowchart LR
  q1{"Unchangeable structure-sensitive code?"}
  q1 -->|"yes"| o234["Option 2, 3, or 4"]
  q1 -->|"no"| q2{"Parent accepts a div?"}
  q2 -->|"no"| o234
  q2 -->|"yes"| q3{"Component needs its exact slot children?"}
  q3 -->|"yes"| o2s["Ungroup the slot (option 2), or option 3 or 4"]
  q3 -->|"no"| o1["Option 1"]
```

### The example plan

The option examples below are illustrative and all render one plan so the options can be compared.
The Experience's top-level node is a `page` template. Its `content` slot holds a `Hero` and a
Fragment `promo`, which contains a `Banner`. The `Banner`'s `actions` slot holds a Fragment `cta`,
which contains a `Button`, so `cta` nests inside `promo`. In the markup, keys are shown as the kind of
reference they stand for plus a counter: `experience`, `fragment-1` (`promo`), `fragment-2` (`cta`),
`template-1` (`page`), `component-1` to `component-3` (`Hero`, `Banner`, `Button`), and `slot-1`
and `slot-2` (`page`'s `content` and `Banner`'s `actions`). Real keys are opaque, and the
`data-ctfl-attribution` value is abbreviated.

```mermaid
flowchart TD
  subgraph s0["experience: the Experience, tracked by the plan wrapper"]
    page["page template"]
    hero["Hero"]
    subgraph s1["fragment-1: Fragment promo"]
      banner["Banner"]
      subgraph s2["fragment-2: Fragment cta"]
        button["Button"]
      end
    end
    page -->|"content slot"| hero
    page -->|"content slot"| banner
    banner -->|"actions slot"| button
  end
```

A node belongs to every scope that encloses it, and it is top-level only for the scope it starts.
`Button` belongs to `experience`, `fragment-1`, and `fragment-2`, and is the top-level node only of
`fragment-2`. `Banner` is top-level for `fragment-1`.

### 1. Default wrapper

`ExperienceRenderer` renders one `div` with `display: contents` around each reference: the plan,
each Fragment's reference run, each slot, and each `component`. The plan wrapper tracks the Experience
and supplies the lookup for keys. Each scope wrapper carries its Fragment's tracking attributes, so
components forward nothing and need no changes. A Fragment of several nodes, a text-only root, and a
component that drops its rest props are all tracked like any other. Each reference has its own
wrapper, except that the plan wrapper is also the Experience's wrapper. Wrappers are
`display: contents`, so they add no layout box.

```tsx
/* Application code */
import type { Config } from '@contentful/experiences-react';
import { ExperienceRenderer } from '@contentful/experiences-react/client';

function Page({ content }: PageProps) {
  return <main className="page">{content}</main>;
}

function Banner({ title, actions }: BannerProps) {
  return (
    <aside className="banner">
      <h2>{title}</h2>
      {actions}
    </aside>
  );
}

// Hero and Button are ordinary components too. None of them forwards anything.
const config: Config = {
  experienceTemplates: { page: Page },
  components: { Hero, Banner, Button },
};

<ExperienceRenderer experience={plan} config={config} />;
```

```html
<!-- Rendered output -->
<!-- Attribute names are illustrative. One attribute carries the keys of every kind of reference,
     shown as the kind and a counter. Real keys are opaque. -->
<div style="display: contents" data-ctfl-attribution="{…}" data-ctfl-refs="experience">
  <div style="display: contents" data-ctfl-refs="template-1">
    <main class="page">
      <div style="display: contents" data-ctfl-refs="slot-1">
        <div style="display: contents" data-ctfl-refs="component-1">
          <section class="hero">…</section>
        </div>
        <div style="display: contents" data-ctfl-refs="fragment-1">
          <div style="display: contents" data-ctfl-refs="component-2">
            <aside class="banner">
              <h2>…</h2>
              <div style="display: contents" data-ctfl-refs="slot-2">
                <div style="display: contents" data-ctfl-refs="fragment-2">
                  <div style="display: contents" data-ctfl-refs="component-3">
                    <button class="cta">…</button>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </main>
  </div>
</div>
```

Use it when:

- The integrator wants tracking and personalization with no extra decisions. This is the common
  case.
- The code around the Experience can tolerate extra `div` elements. Because wrappers are
  `display: contents`, they do not affect flex or grid layout.
- Components render roots of any shape, and any structure-sensitive code is the integrator's to
  change (see "Does the application contain structure-sensitive code?").
- The wrapper has no role of its own. In Chromium's accessibility tree it does not appear, and the
  tree is identical with and without wrappers. WebKit and Firefox accessibility trees are not
  verified.

Avoid it when:

- Structure-sensitive code depends on the exact structure and cannot be changed. Use option 3 or 4.
- The parent element rejects a `div`, such as `table`, `ul`, `select`, or SVG. In `table`, `tbody`,
  `tr`, and `p`, server-rendered markup also fails hydration. Use option 2.
- A component maps, filters, or counts the children of a slot. Declare the slot ungrouped
  (option 2), or use option 3 or 4.
- The extra elements themselves are unwanted. The default adds one element per reference, so a plan
  with many components adds many. Turn kinds off (option 2), or use option 3 or 4.

### 2. Configured wrapper

Keep the wrappers and configure them. Three settings are independent, and the value of one never
changes what another does. `wrapper` configures the plan wrapper, and so the Experience. `scope`
configures Fragments, inline Fragments, and slots. `component` configures `Component` nodes and
Experience Template nodes, the two kinds registered through `Config`. Here `component` does not mean
a framework component.

| Prop or field                                           | Effect                                                                                                                                                                                                                                                            |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wrapper`                                               | Configures the plan wrapper. An object with the fields below, or `false` for no plan wrapper.                                                                                                                                                                     |
| `wrapper.as`                                            | The wrapper element: any HTML element that can have children, or a component that forwards the wrapper's attributes, children, and ref to its root. A component also receives `reference`, the reference the wrapper represents.                                  |
| `wrapper.displayContents`                               | `false` gives the wrapper its own box and semantics. Pair it with semantic elements such as `ul`, `li`, `table`, or `button`, because `display: contents` has caused accessibility-tree bugs on them, mostly in Safari. The SDK does not change it based on `as`. |
| `wrapper` pass-through                                  | `className`, `id`, `style`, `aria-*`, and `data-*` attributes placed directly on the object. They reach the wrapper in every render state.                                                                                                                        |
| `scope`                                                 | Configures Fragments, inline Fragments, and slots. An object, or a function of `{ reference, parent, slot }` that returns one. `reference.kind` is `'ExperienceFragment'`, `'InlineExperienceFragment'`, or `'Slot'`.                                             |
| `scope.wrapper`                                         | The reference's wrapper, with the same shape as `wrapper`. `false` leaves it unwrapped, which is the no-wrapper mode of options 3 to 5.                                                                                                                           |
| `component`                                             | Configures `component` references. An object, or a function of `{ registration, parent, slot }` that returns `{ wrapper? }`. It has no tracking fields, because analytics does not report on components.                                                          |
| Registration `wrapper`                                  | A field on a component's registration, with the same shape as `wrapper`. It is the default for every instance of that one component.                                                                                                                              |
| `clickable`, `trackViews`, `trackHovers`, `trackClicks` | Renderer props that set tracking for the Experience and default it for every Fragment. A `scope` result can set the same fields to override them for one Fragment; they do not apply to slots or inline Fragments. `false` skips one interaction.                 |

Because the settings are independent, each combination means what its settings say. The table leaves
`component` at its default, which wraps every component:

| `wrapper` | `scope.wrapper` | Result                                                                                                             |
| --------- | --------------- | ------------------------------------------------------------------------------------------------------------------ |
| default   | default         | The renderer wraps the Experience and every Fragment (options 1 and 2).                                            |
| `false`   | default         | The integrator's element carries the Experience and its attribution. The renderer still wraps Fragments.           |
| default   | `false`         | The plan wrapper tracks the Experience. Fragments use node `trackingAttributes` or `trackingRef`.                  |
| `false`   | `false`         | The integrator carries the Experience and Fragments. Options 3, 4 and 6 also set `component={{ wrapper: false }}`. |

A component can also set `slots: { <name>: { scope: { wrapper: false } } }` in its registration, so
that slot's own wrapper and the wrappers of the Fragments in it are off. A registration can set
`wrapper` for every instance of that component. For a `component` reference, the first setting that
applies wins, and it replaces the lower ones whole, with no field-level merge: the result of a
`component` function, then the `component` object, then the registration's `wrapper`, then the
default. The `scope` function runs once per reference. It receives metadata, not content: a scope's
`entityKind`, `entityId`, `entityKindId`, or `variantId`, the parent registration, and the slot
name, all on the `reference` it receives. Decisions that depend on a node's content belong in the
component, which reads its scopes from `useExperienceNode()`.

A configuration object applies to every reference of its kinds, so here it wraps the two slots as
well as the two Fragments. The component wrappers keep their default.

```tsx
/* Application code */
import type { Config } from '@contentful/experiences-react';
import { ExperienceRenderer } from '@contentful/experiences-react/client';

function Page({ content }: PageProps) {
  return <main className="page">{content}</main>;
}

function Banner({ title, actions }: BannerProps) {
  return (
    <aside className="banner">
      <h2>{title}</h2>
      {actions}
    </aside>
  );
}

const config: Config = {
  experienceTemplates: { page: Page },
  components: { Hero, Banner, Button },
};

<ExperienceRenderer
  experience={plan}
  config={config}
  wrapper={{ className: 'experience' }}
  scope={{ wrapper: { as: 'section', displayContents: false, className: 'fragment' } }}
/>;
```

```html
<!-- Rendered output -->
<div
  class="experience"
  style="display: contents"
  data-ctfl-attribution="{…}"
  data-ctfl-refs="experience"
>
  <div style="display: contents" data-ctfl-refs="template-1">
    <main class="page">
      <section class="fragment" data-ctfl-refs="slot-1">
        <div style="display: contents" data-ctfl-refs="component-1">
          <section class="hero">…</section>
        </div>
        <section class="fragment" data-ctfl-refs="fragment-1">
          <div style="display: contents" data-ctfl-refs="component-2">
            <aside class="banner">
              <h2>…</h2>
              <section class="fragment" data-ctfl-refs="slot-2">
                <section class="fragment" data-ctfl-refs="fragment-2">
                  <div style="display: contents" data-ctfl-refs="component-3">
                    <button class="cta">…</button>
                  </div>
                </section>
              </section>
            </aside>
          </div>
        </section>
      </section>
    </main>
  </div>
</div>
```

A function configures each Fragment on its own, and a registration can leave a slot ungrouped:

```tsx
/* Application code */
import { defineComponent, type Config } from '@contentful/experiences-react';
import { ExperienceRenderer } from '@contentful/experiences-react/client';

const config: Config = {
  experienceTemplates: { page: Page },
  components: {
    Hero,
    Banner,
    Button,
    // Carousel counts its slide children, so its `slides` slot stays ungrouped.
    Carousel: defineComponent<CarouselProps>({
      component: Carousel,
      slots: { slides: { scope: { wrapper: false } } },
    }),
  },
};

<ExperienceRenderer
  experience={plan}
  config={config}
  scope={({ reference }) =>
    reference.kind === 'ExperienceFragment' && reference.entityId === 'promo'
      ? { wrapper: { as: 'section', className: 'promo' }, trackClicks: false }
      : {}
  }
/>;
```

```html
<!-- Rendered output -->
<div style="display: contents" data-ctfl-attribution="{…}" data-ctfl-refs="experience">
  <div style="display: contents" data-ctfl-refs="template-1">
    <main class="page">
      <div style="display: contents" data-ctfl-refs="slot-1">
        <div style="display: contents" data-ctfl-refs="component-1">
          <section class="hero">…</section>
        </div>
        <section
          class="promo"
          style="display: contents"
          data-ctfl-refs="fragment-1"
          data-ctfl-track-clicks="false"
        >
          <div style="display: contents" data-ctfl-refs="component-2">
            <aside class="banner">
              <h2>…</h2>
              <div style="display: contents" data-ctfl-refs="slot-2">
                <div style="display: contents" data-ctfl-refs="fragment-2">
                  <div style="display: contents" data-ctfl-refs="component-3">
                    <button class="cta">…</button>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </section>
      </div>
    </main>
  </div>
</div>
```

The `promo` Fragment gets its own element and ignores clicks, and every other reference keeps its
default wrapper. Fragments in the carousel's `slides` slot get no wrapper, so the carousel applies
the carriers as in option 3 or 4.

Use it when:

- The parent element requires a specific child element, such as `tbody` in a `table`. Set `as` in
  `wrapper` or in `scope.wrapper`.
- Structure-sensitive code that cannot be changed keys on the wrapper's element type or position,
  and a wrapper of the right element type satisfies it.
- The integrator needs styling or accessibility hooks on a wrapper, such as `className`, `id`, or
  `aria-*`, through the pass-through fields of `wrapper`. A consumer `style` is merged after
  `display: contents`, so it can override `display`. `data-ctfl-*` attributes are reserved for tracking, and the SDK's values
  override them.
- Different scopes need different wrappers or overrides, for example one Fragment that should not
  track clicks.
- A component needs its own element, or none, such as an `li` inside a `ul`. Set `wrapper` in that
  component's registration, or `component` for the whole application.
- A component maps or filters its slot children, and the integrator or the component's author can
  declare the slot ungrouped.
- The integrator still wants the SDK to own tracking with no extra wiring.

Avoid it when:

- No extra element is acceptable, because structure-sensitive code that cannot be changed keys on
  anything a wrapper would alter. Use option 3 or 4.

### 3. No wrapper, tracking attributes on the rendered element

Pass `wrapper={false}` to render no plan wrapper, `scope={{ wrapper: false }}` to render no Fragment
or slot wrappers, and `component={{ wrapper: false }}` to render no component wrappers. The
integrator places the plan's `trackingAttributes` on an element it already
renders, and components apply their node's `trackingAttributes` to their roots. Those attributes
carry each reference the node is responsible for, so a node's root carries its own `component`
reference, the Fragments it tops, and an unwrapped parent slot's reference. The plan's attributes
carry the Experience, so the top-level node's attributes omit it. The settings are independent. Leave `scope` at its default and the renderer still wraps Fragments, which resolve
their keys against the integrator's element.

```tsx
/* Application code */
import type { Config } from '@contentful/experiences-react';
import { ExperienceRenderer, useExperienceNode } from '@contentful/experiences-react/client';

function Page({ content }: PageProps) {
  const { trackingAttributes } = useExperienceNode();
  return (
    <main className="page" {...trackingAttributes}>
      {content}
    </main>
  );
}

function Banner({ title, actions }: BannerProps) {
  const { trackingAttributes } = useExperienceNode();
  return (
    <aside className="banner" {...trackingAttributes}>
      <h2>{title}</h2>
      {actions}
    </aside>
  );
}

// Hero and Button apply their `trackingAttributes` to their roots the same way. Every component
// applies them, because each has its own `component` reference.
const config: Config = {
  experienceTemplates: { page: Page },
  components: { Hero, Banner, Button },
};

<ExperienceRenderer
  experience={plan}
  config={config}
  wrapper={false}
  scope={{ wrapper: false }}
  component={{ wrapper: false }}
>
  {(content, { trackingAttributes }) => (
    <div className="shell" {...trackingAttributes}>
      {content}
    </div>
  )}
</ExperienceRenderer>;
```

```html
<!-- Rendered output -->
<div class="shell" data-ctfl-attribution="{…}" data-ctfl-refs="experience">
  <main class="page" data-ctfl-refs="template-1">
    <section class="hero" data-ctfl-refs="slot-1 component-1">…</section>
    <aside class="banner" data-ctfl-refs="slot-1 fragment-1 component-2">
      <h2>…</h2>
      <button class="cta" data-ctfl-refs="slot-2 fragment-2 component-3">…</button>
    </aside>
  </main>
</div>
```

A component with several roots spreads the same `trackingAttributes` on each root. `slot-1` appears
on both children of the `content` slot, because the unwrapped slot has no element. The Web SDK finds
every referenced element through these attributes, so adjacent packages reach `main`, `section`,
`aside`, and `button` through the registry. Analytics uses only `experience`, `fragment-1`, and
`fragment-2`.

Use it when:

- The DOM must not gain an element because structure-sensitive code that cannot be changed depends
  on it, or the parent element rejects any wrapper.
- The elements that should be tracked are ones the components already render.
- Markup produced on the server must carry tracking attributes. Attributes survive in the HTML
  without client React, unlike a ref (see option 4).
- A component renders several roots. The same attributes apply to each.
- An adjacent package needs to reach the elements of every reference, and attributes make them
  discoverable without any call.

Avoid it when:

- Code that cannot be changed enumerates or clones `dataset` or `attributes`, or rewrites an
  element's attributes after render. Other `data-*` names cannot collide with `data-ctfl-*`, but such
  code can still strip or copy the SDK's attributes.
- The element is a component that does not forward rest props, so the attributes are dropped. Use
  option 4 if it forwards a `ref`.
- The element that receives the plan's attributes does not contain every node root of the plan. The
  Web SDK resolves keys through the nearest element that carries the plan's attribution, so roots
  outside it are not tracked.
- A root is text-only, so no element can carry the attributes. Use option 1, or wrap the text in a
  real element.

### 4. No wrapper, a ref on the rendered element

With `wrapper={false}`, `scope={{ wrapper: false }}`, and `component={{ wrapper: false }}`, and no
`trackingAttributes` placed on any element, `trackingRef` registers each root in the registry with
the node's references: its own `component` reference, the Fragments and Experience it tops, and an
unwrapped parent slot. Analytics reads the scopes among them. It adds no data attributes and clears
the registration on unmount. `trackViews`, `trackHovers`, and `trackClicks` set to `false` skip one
interaction. `clickable` counts clicks on a non-semantic element. A component with several roots
applies `getTrackingRef(key)` to each root, with a root key of the integrator's choosing, different
for each root of that component and stable across renders. Every root carries all of the node's
references.

```tsx
/* Application code */
import type { Config } from '@contentful/experiences-react';
import { ExperienceRenderer, useExperienceNode } from '@contentful/experiences-react/client';

// Page is the Experience's top-level node, so its root is the Experience's tracked element and also
// carries the page's own reference.
function Page({ content }: PageProps) {
  const { trackingRef } = useExperienceNode();
  return (
    <main className="page" ref={trackingRef}>
      {content}
    </main>
  );
}

// Banner renders two roots, so each gets its own key.
function Banner({ title, actions }: BannerProps) {
  const { getTrackingRef } = useExperienceNode();
  return (
    <>
      <aside className="banner" ref={getTrackingRef('body')}>
        <h2>{title}</h2>
      </aside>
      <div className="banner-actions" ref={getTrackingRef('actions')}>
        {actions}
      </div>
    </>
  );
}

// Hero and Button apply their `trackingRef` to their roots the same way.
const config: Config = {
  experienceTemplates: { page: Page },
  components: { Hero, Banner, Button },
};

<ExperienceRenderer
  experience={plan}
  config={config}
  wrapper={false}
  scope={{ wrapper: false }}
  component={{ wrapper: false }}
  clickable
/>;
```

```html
<!-- Rendered output -->
<main class="page">
  <section class="hero">…</section>
  <aside class="banner"><h2>…</h2></aside>
  <div class="banner-actions">
    <button class="cta">…</button>
  </div>
</main>
```

The markup carries no `data-ctfl-*` attributes. Each root is registered in the registry with the
references it carries:

| Element        | References                            |
| -------------- | ------------------------------------- |
| `main`         | `experience`, `template-1`            |
| `section.hero` | `slot-1`, `component-1`               |
| `aside`, `div` | `slot-1`, `fragment-1`, `component-2` |
| `button`       | `slot-2`, `fragment-2`, `component-3` |

Analytics reads `experience`, `fragment-1`, and `fragment-2`. Adjacent packages read all of them,
and they reach each element through the registry without any attribute.

Use it when:

- Code that cannot be changed enumerates, clones, or strips `data-*` attributes, so the SDK's
  attributes would not survive.
- The markup must stay free of SDK attributes.
- An adjacent package needs to reach the elements of every reference without any attribute.
- The tracked element is a component that forwards `ref` but not rest props.
- The integrator wants per-element opt-in with the global automatic settings off, or per-element
  options that change after mount. The ref registers through `tracking.enableElement()`, which does
  not depend on the global settings and re-registers when options change.
- A root is rendered into a portal outside the plan wrapper or attribution element. A registered
  element needs neither, so the ref tracks it wherever it connects. Leave that scope unwrapped.

Avoid it when:

- The markup is rendered on the server and is never hydrated by React. Refs do not run there, so use
  option 3. Tracking starts when the browser SDK runs either way.
- The component cannot forward a `ref` to a DOM element. Use option 3 if it forwards rest props.
- The integrator relies on one global switch to turn tracking off. Ref-registered elements ignore it,
  so opt out per interaction with `trackViews`, `trackHovers`, or `trackClicks`.
- The root is text-only. Use option 1, or wrap the text in a real element.

### 5. Hook in the component that owns the element

`useExperienceNode` returns `trackingAttributes`, `trackingRef`, `getTrackingRef`, and `attribution`
for a component that does not receive the renderer's forwarded props, such as a descendant of a
registered component or a design-system component. It is the same hook that options 3 and 4 use,
called where the element lives.

```tsx
/* Application code */
import type { Config } from '@contentful/experiences-react';
import { ExperienceRenderer, useExperienceNode } from '@contentful/experiences-react/client';

// Registered with the renderer. It renders a design-system child that owns the element.
function Banner({ title, actions }: BannerProps) {
  return <PromoCard title={title}>{actions}</PromoCard>;
}

// Not registered. It is called inside Banner's subtree, so it calls the hook itself.
function PromoCard({ title, children }: PromoCardProps) {
  const { trackingRef } = useExperienceNode();
  return (
    <aside className="promo-card" ref={trackingRef}>
      <h2>{title}</h2>
      {children}
    </aside>
  );
}

// Page, Hero, and Button apply their `trackingRef` to their roots the same way.
const config: Config = {
  experienceTemplates: { page: Page },
  components: { Hero, Banner, Button },
};

// The renderer leaves Fragments, slots, and components unwrapped, so the hook's carriers apply.
<ExperienceRenderer
  experience={plan}
  config={config}
  scope={{ wrapper: false }}
  component={{ wrapper: false }}
/>;
```

```html
<!-- Rendered output -->
<div style="display: contents" data-ctfl-attribution="{…}" data-ctfl-refs="experience">
  <main class="page">
    <section class="hero">…</section>
    <aside class="promo-card">
      <h2>…</h2>
      <button class="cta">…</button>
    </aside>
  </main>
</div>
```

The plan wrapper still carries the Experience. No other element carries attributes. The refs register
`main` for `template-1`, `section.hero` for `slot-1` and `component-1`, the `aside` for `slot-1`,
`fragment-1`, and `component-2`, and the `button` for `slot-2`, `fragment-2`, and `component-3`. The
`aside` carries `Banner`'s references, because `Banner` is the registered node and `PromoCard`
renders the element that stands for it. Adjacent packages reach these elements through the registry.

The hook returns both carriers. Use `trackingRef` for a single element the component renders and
owns. Use `trackingAttributes` when the element is server-rendered or its component forwards rest
props but not a `ref`, with the same trade-offs as options 3 and 4.

Use it when:

- The tracked element is rendered below the registered component, such as inside a design-system
  component or a deep child.
- The node's attribution is needed outside JSX, for example for a prop, a hook, or an effect.
- An adjacent package needs the element a design-system component renders for a node.

Avoid it when:

- The renderer wraps the reference. The hook's carriers are inert then, because the wrapper is the
  carrier.
- The integrator wants the renderer to supply the carriers. Option 1 does.
- A component that is not rendered as a node of a plan calls the hook. It has no attribution and its
  carriers are inert.

### 6. Your own `ExperienceRenderer`-style component

For a host with its own container, error, and unknown-node behavior, compose the SDK's building
blocks: `resolveNodeProps`, `ExperienceNode`, `createExperienceNode`, and `groupReferenceRuns`, which
finds each reference's run, from the adapter's `custom-renderer` entry, and
`resolveExperienceTrackingAttributes` from its main entry for the attribution element and the scope
wrappers. The component can wrap runs itself, or attach either carrier to the nodes, as in options 3 to 5.

```tsx
/* Application code */
import {
  resolveExperienceTrackingAttributes,
  type Config,
  type PlanAttribution,
} from '@contentful/experiences-react';
import {
  ExperienceNode,
  groupReferenceRuns,
  resolveNodeProps,
  type ReferenceRunItem,
} from '@contentful/experiences-react/custom-renderer';
import type { ReactNode } from 'react';

function ManagedExperience({ plan, config }: ManagedExperienceProps) {
  return (
    <section
      {...resolveExperienceTrackingAttributes(plan.attribution)}
      style={{ display: 'contents' }}
    >
      {renderItems(groupReferenceRuns(plan.nodes, plan.attribution), plan.attribution, config)}
    </section>
  );
}

// `groupReferenceRuns` takes the plan's attribution and returns the sibling list as nodes and nested
// runs. A slot belongs to its parent node (`node.attribution.slots`), so the wrapper for a slot is
// the run of that slot's children.
function renderItems(
  items: ReferenceRunItem[],
  attribution: PlanAttribution | undefined,
  config: Config
): ReactNode {
  return items.map((item, index) => {
    if (item.kind === 'run') {
      return (
        <div
          key={item.key}
          {...resolveExperienceTrackingAttributes(item.reference)}
          style={{ display: 'contents' }}
        >
          {renderItems(item.items, attribution, config)}
        </div>
      );
    }
    const resolved = resolveNodeProps(item.node, config);
    // The host renders each slot, so slot children are grouped into runs the same way.
    const slots = Object.fromEntries(
      Object.entries(item.node.slots).map(([name, nodes]) => [
        name,
        renderItems(groupReferenceRuns(nodes, attribution), attribution, config),
      ])
    );
    return resolved.status === 'resolved' ? (
      <ExperienceNode key={item.node.nodeId ?? index} node={resolved} slots={slots} />
    ) : (
      <UnknownNode key={item.node.nodeId ?? index} id={resolved.id} />
    );
  });
}

const config: Config = {
  experienceTemplates: { page: Page },
  components: { Hero, Banner, Button },
};

<ManagedExperience plan={plan} config={config} />;
```

```html
<!-- Rendered output -->
<section style="display: contents" data-ctfl-attribution="{…}" data-ctfl-refs="experience">
  <main class="page">
    <div style="display: contents" data-ctfl-refs="slot-1">
      <section class="hero">…</section>
      <div style="display: contents" data-ctfl-refs="fragment-1">
        <aside class="banner">
          <h2>…</h2>
          <div style="display: contents" data-ctfl-refs="slot-2">
            <div style="display: contents" data-ctfl-refs="fragment-2">
              <button class="cta">…</button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  </main>
</section>
```

The application owns the wrappers here, so it wraps each run, including the slot runs and the runs
inside a node's slots, the way the renderer does in the other options. A slot with no children has no
run, so it gets no wrapper. Every slot is still a property of its parent, empty or not: its reference
is in `node.attribution.slots`, and a slot's children carry that key in their `roots`, which is how
`groupReferenceRuns` forms the slot run from the plan's attribution alone.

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

**Attributes.** Put tracking attributes on one element that carries the plan's attribution and on
the elements that represent scopes; automatic tracking finds them, including elements added or
removed later. `resolveExperienceTrackingAttributes()` from
`@contentful/experiences-web/tracking-attributes` builds the attribute set from plan or node
attribution.

```ts
/* Application code */
import {
  resolveExperienceTrackingAttributes,
  type TrackingAttributes,
} from '@contentful/experiences-web/tracking-attributes';

// Plan attribution goes on the attribution element; node attribution goes on each node root.
function stamp(element: HTMLElement, attributes: TrackingAttributes) {
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined) element.setAttribute(name, value);
  }
}

stamp(planWrapperElement, resolveExperienceTrackingAttributes(plan.attribution));
// `banner` roots `promo`, and `button` roots `cta`, which nests inside it.
stamp(bannerElement, resolveExperienceTrackingAttributes(banner.attribution));
stamp(buttonElement, resolveExperienceTrackingAttributes(button.attribution));
```

```html
<!-- Rendered output -->
<div id="experience" data-ctfl-attribution="{…}" data-ctfl-refs="experience">
  <main>
    <section class="hero">…</section>
    <aside class="banner" data-ctfl-refs="fragment-1">
      <h2>…</h2>
      <button class="cta" data-ctfl-refs="fragment-2">…</button>
    </aside>
  </main>
</div>
```

**Plan attribution.** Both routes need the plan's attribution in the SDK. It is already there when
it arrived through a hand-off from the Node SDK or through a container's attribution attribute.
Otherwise the application sets it once from the plan. The write calls below (`forOccurrence(root)`
with its `setPlan` and `register`, and `writeDOMReferences`) are the stable public surface. The
registry's read side (`lookup`, `list`, `listReferences` and `subscribe`) is described in the runtime package's
README.

**Manual.** Register an element, or report an interaction without any element. Both go through the
SDK instance. A React application gets it from `useExperiences()`. A browser application that loads
the UMD bundle creates it once from the `window.ContentfulExperiences` global and keeps it for the
page's lifetime.

```ts
/* Application code */
// React: the instance comes from the hook.
import { useExperiences } from '@contentful/experiences-react/client';
const experiences = useExperiences();

// Browser application with the UMD bundle: the global exposes the SDK class.
const experiences = new window.ContentfulExperiences({ spaceId, environmentId, delivery });

// Element-based: no attributes needed. `data` is a scope from `plan.attribution.references`.
experiences.tracking.enableElement('views', bannerElement, { data: promoScope });
experiences.tracking.enableElement('views', buttonElement, { data: ctaScope });
experiences.tracking.clearElement('views', bannerElement);

// Reference-based: register any element for any reference in the plan, without attributes. Each
// write names its plan occurrence, here the element that renders the plan. The order of these calls
// does not matter, and each returned function removes what its call wrote.
const occurrence = experiences.references.forOccurrence(experienceElement);
occurrence.setPlan(plan);
const unregister = occurrence.register(bannerElement, promoScope);
unregister();

// Element-free: the application supplies the identifiers and durations.
await experiences.trackView({
  entityId: promoScope.entityId,
  entityKind: promoScope.entityKind,
  viewId: crypto.randomUUID(),
  viewDurationMs: 0,
});
await experiences.trackClick({ entityId: ctaScope.entityId, entityKind: ctaScope.entityKind });
```

Use it when:

- The application does not use a framework adapter, or the integrator is building one.
- No DOM element represents the interaction, such as a conversion that happens elsewhere.
- An adjacent package needs to attach behavior to the elements the SDK references.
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

- The server `ExperienceRenderer` renders the plan wrapper, the scope and slot wrappers, and the
  component wrappers by default. `wrapper={false}`, `scope={{ wrapper: false }}`, and
  `component={{ wrapper: false }}` turn each off independently, with
  `trackingAttributes` in the render context for the plan, as in options 1 to 3. The server
  `trackingRef` does nothing because refs do not run on the server.
- In a hybrid application the Node SDK hands the plan, with its attribution, to the browser, so references
  resolve without waiting for hydration. A reference the browser cannot resolve is skipped quietly.
- A `scope` function runs where the renderer runs. Props passed from a Server Component to a
  Client Component must be serializable, so the Client Component takes the object form.
- The server `ExperienceRenderer` matches the client component: it defaults to `display: contents`,
  honors `wrapper.displayContents`, and accepts the same `wrapper` pass-through fields.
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
| Brown-field app with structure-sensitive code the team can change      | 1, 2             | Update the code; the wrapper is then harmless.                                                                                     |
| Brown-field app with structure-sensitive code the team cannot change   | 2, 3, 4          | Whether a wrapper of the right element type is enough.                                                                             |
| Tables, lists, and selects as parent elements                          | 2, 3, 4          | Whether the parent element accepts the wrapper element.                                                                            |
| Components with a fragment or several roots                            | 1, 3, 4          | The default wrapper covers them. With it off, the same attributes apply to each root; refs need a key per root.                    |
| Components that map or filter slot children                            | 1, 3, 4          | A wrapped run reaches them as one child. Declare the slot ungrouped, or leave the scope unwrapped.                                 |
| Code that strips, clones, or enumerates `data-*` attributes            | 4, 5, 6\*, 7     | Attributes must not be the only carrier.                                                                                           |
| Design system with its own container, error, and unknown-node states   | 5, 6             | Whether the tracked element is the one the renderer passes props to.                                                               |
| Server-rendered or static markup                                       | 1, 2, 3          | Attributes survive without client React; refs need it. See [Server-rendered markup in Next.js](#server-rendered-markup-in-nextjs). |
| Analytics only, no personalization                                     | Any              | A plan without personalization still carries attribution.                                                                          |
| Text-only roots                                                        | 1                | The scope wrapper is the element.                                                                                                  |
| Portal roots                                                           | 4, 7             | Registered elements need no attribution element.                                                                                   |
| Framework without an adapter, or a custom adapter                      | 7                | No adapter layer is available.                                                                                                     |
| Interactions with no rendered Experience, such as conversions          | 7                | No element exists to observe.                                                                                                      |
| An adjacent package attaches behavior to rendered elements             | 1 to 5, 7        | Every option feeds the same registry.                                                                                              |
| Markup must be the same in every environment                           | Any              | Markup depends only on configuration.                                                                                              |

\* Option 6 can use either `trackingRef` or `trackingAttributes`. In this row it must use the ref.

## Consequences

- **Integrators**
  - Most integrators use option 1 and never meet the others. Defaults stay simple.
  - Integrators who choose options 3 to 7 accept ownership of markup, cleanup, and the constraints
    described above in exchange for control.
  - Roots rendered into a portal outside the plan wrapper or attribution element are not tracked
    automatically. Integrators register the portaled element with `trackingRef` or the Web SDK.
- **Default markup**
  - An Experience is tracked through one element, and each Fragment through one more. A scope of
    several roots, text-only roots, or SVG roots is tracked through one element, and views and
    hovers across its roots form one session.
  - The wrappers add no layout box. Being roleless `div` elements, they do not change Chromium's
    accessibility tree. Other engines are unverified.
  - A slot wrapper, or a scope wrapper around a run of slot children, groups them into one child.
    Components that map or filter their slot children declare the slot ungrouped, and the Fragments
    in it use the no-wrapper options.
  - The markup grows with the plan. The renderer wraps every reference, so the added elements scale
    with the number of components, slots, and Fragments, not only with Experiences and Fragments.
    Turning each kind off limits the cost. The
    [wrapper benchmark](#appendix-wrapper-benchmark) measured it in Chromium: at 2000 nodes, one
    wrapper per reference added about 1.1 ms of hydration and 2.7 ms of parse and layout. Firefox,
    low-end devices, and real plans are unmeasured.
  - Merging wrappers that cover the same nodes would remove about a quarter of the wrappers and 3 to
    12% of render time. It remounts subtrees when a slot gains a second child, so the ADR does not
    merge them.
- **Delivery and kill switches**
  - Every option reaches the same delivery path, so consent, profile, and queue behavior are the
    same everywhere. A change to delivery applies to all options.
  - The optimization switch is enforced at the shared delivery path, not in each option, so every
    option inherits it. It does not affect referencing or wrappers.
- **Registry and attribution**
  - Every option feeds one registry, so adjacent packages attach to elements the same way whichever
    option the integrator chose.
  - The registry, the attribution state, and the hand-off form a new shared surface that must stay
    consistent across packages.
  - Attribution is delivered as the Delivery API provides it. How much of it adjacent packages need,
    and what can be trimmed to limit HTML and memory size, is to be decided from real payloads.
- **Shared code and the Optimization SDK Suite**
  - Run grouping lives in the core package, so every adapter and custom renderer shares one
    definition of a reference run.
  - Matching the Optimization SDK Suite's option ladder and the names of its hooks and helpers lets
    integrators and documentation carry over between the suites. Where the plan model forces a
    difference, the difference is limited to the unit of tracking (scopes), the per-plan wrapper,
    the scope wrapper that stands in for a per-entry wrapper, and the keyed ref for several roots.
  - The `wrapper` prop is new here, and the Optimization SDK is expected to migrate to it, so
    documentation for it carries over once it does. `scope` is specific to this SDK.
- **Maintenance**
  - The adapters expose several surfaces (renderer props, render context, hook results, exported
    helpers) that must stay consistent with the Web SDK's attributes and `tracking` methods. The
    Next.js adapter mirrors them.
  - Keeping every option has a cost. Maintainers carry a larger test and reference-implementation
    matrix, and each public change to the Web SDK's attributes or `tracking` methods must be
    mirrored across the adapter and direct-use surfaces. Drift between them is the main risk.
  - Reference implementations cover common and some uncommon cases. They cannot cover every
    combination, so the guides explain each option and its constraints.

## Appendix: wrapper benchmark

This benchmark measured what the default wrappers (options 1 and 2) cost compared with attributes on
the components' own roots (options 3 to 5), and what merging wrappers would save. It informed the
decision to keep one wrapper per reference.

### Variants

- **None.** No wrappers. Attributes sit on the components' roots, as in options 3 to 5.
- **Per reference.** The default in this ADR: one wrapper per reference.
- **Merged.** A wrapper folded into its only child when both cover the same nodes. The ADR rejects
  this.
- **Scopes only.** The plan wrapper and Fragment wrappers, with no slot or component wrappers.

### Method

- **Plans.** Synthetic plans with a fixed seed: one page template, nested containers (Section, Grid,
  Columns, Banner), and leaves with 1 to 6 elements each. About 22% of list items are Fragment runs
  of 1 to 3 nodes, and 20% of those are inline, with nesting. About 35% of slots hold a single child.
- **Rendering.** Each node renders a context provider, an error boundary, and the component, as the
  adapter does. React 19.3.1 production builds: `renderToString` on Node 26, and `hydrateRoot` and
  `createRoot` in the browser.
- **Browsers.** Chromium 156 on an M-series Mac, through Playwright with cross-origin isolation.
  WebKit was run at 2000 nodes. Firefox failed to launch on the test machine.
- **Runs.** 21 interleaved rounds (14 at 2000 nodes) after a warm-up. SSR timing used 40 to 400
  iterations. Run-to-run spread in Chromium is about ±5%, so differences under about 5% are within
  noise.

### Results

Chromium, median in milliseconds. HTML size is raw and gzipped bytes.

| Nodes | Variant       | Elements | Wrappers | HTML raw / gzip  | SSR  | Parse and layout | Hydrate | Client render |
| ----- | ------------- | -------- | -------- | ---------------- | ---- | ---------------- | ------- | ------------- |
| 100   | None          | 303      | 0        | 15,967 / 1,618   | 0.10 | 0.65             | 0.28    | 0.33          |
| 100   | Per reference | 482      | 179      | 22,746 / 1,521   | 0.13 | 0.77             | 0.36    | 0.47          |
| 100   | Merged        | 430      | 127      | 19,990 / 1,530   | 0.12 | 0.72             | 0.33    | 0.41          |
| 500   | None          | 1,454    | 0        | 87,112 / 5,716   | 0.46 | 3.14             | 1.11    | 1.34          |
| 500   | Per reference | 2,336    | 882      | 118,019 / 5,132  | 0.62 | 3.70             | 1.32    | 2.12          |
| 500   | Merged        | 2,099    | 645      | 105,458 / 5,271  | 0.56 | 3.55             | 1.29    | 1.95          |
| 500   | Scopes only   | 1,567    | 113      | 92,319 / 5,950   | 0.46 | 3.26             | 1.09    | 1.54          |
| 2000  | None          | 5,997    | 0        | 379,624 / 20,707 | 1.93 | 12.9             | 4.42    | 5.61          |
| 2000  | Per reference | 9,444    | 3,447    | 490,085 / 18,465 | 2.49 | 15.6             | 5.55    | 9.44          |
| 2000  | Merged        | 8,533    | 2,536    | 441,802 / 18,887 | 2.34 | 14.7             | 5.31    | 8.26          |
| 2000  | Scopes only   | 6,427    | 430      | 399,346 / 21,561 | 1.91 | 13.8             | 4.70    | 6.28          |

At 10 nodes, every metric is under 0.1 ms in every variant. In WebKit at 2000 nodes, parse and
layout took 52, 57, and 56 ms and client render took 12, 18, and 16 ms for none, per reference, and
merged.

### Findings

- **Cost of the default.** At 2000 nodes, one wrapper per reference adds about 3,400 wrappers, 58%
  more elements, 1.1 ms of hydration, and 2.7 ms of parse and layout. Gzipped HTML is smaller than
  with no wrappers, and the benchmark did not isolate why.
- **Where the cost is.** Turning off the component and slot wrappers (scopes only) removes about
  90% of the overhead.
- **Merging.** Merging removes about 26% of the wrappers, 10% of the elements, and 3 to 12% of render
  time. Its gzipped HTML is slightly larger than per reference. The logic itself costs 0.4 µs at 10
  nodes and 73 µs at 2000.
- **Remounts.** Merged wrappers remounted an existing component in all three cases tested: a slot
  going from one child to two, a Fragment going from one node to two, and a slot going from a
  Fragment to a Fragment and a Card. None, per reference, and scopes only never remounted it.
- **Accessibility tree.** In Chromium, all variants have identical node counts and role and name
  sequences at 100, 500, and 2000 nodes. Building and fetching the full tree took 109 ms with no
  wrappers, 123 ms per reference, and 119 ms merged at 2000 nodes.
- **Parsers.** In Chromium and WebKit, a `div` wrapper inside `tbody`, `tr`, or `p` is moved out of
  place by the HTML parser, and server markup then fails hydration with React error 418, so the root
  re-renders on the client. Inside `ul` and `select`, the wrapper stays in place.

### Limits

- The numbers come from a desktop Mac with lightweight components. Real components carry more
  markup, so the wrappers' share of the cost would be lower.
- Firefox, the WebKit and Firefox accessibility trees, low-end devices, and real plans are
  unmeasured. Playwright exposes no accessibility API for WebKit or Firefox, so those need a manual
  VoiceOver or Accessibility Inspector check.
- Mid-tier Android traces showing hydration overhead above about 10 ms on real plans, or
  accessibility regressions in Safari or Firefox at scale, would justify revisiting the default.

## Appendix: illustrative adapters for other frameworks

These sketches show what working with an Angular adapter or a Svelte adapter could look like. They
follow the React adapter's option ladder: the renderer wraps scopes by default (option 1), and a
component can take over tracking its own element (option 5). The package names and APIs are
illustrative only. No such adapters are proposed here.

Expected differences from React:

- Each adapter exposes the framework's own primitives in place of `useExperienceNode()`: an injection
  function and a directive in Angular, a context function and an action in Svelte.
- The renderer's `wrapper`, `scope`, and `component` behavior are the same as in React, because
  they come from the core package's run grouping.
- Cleanup follows each framework's destroy hook, so removed elements stop tracking.
- Server rendering and hydration follow each framework's own model. Attributes written on the server
  work the same way as in Next.js.

### Angular

```ts
/* Application code */
import { Component, input } from '@angular/core';
import {
  ExperienceRendererComponent,
  type Config,
  type ExperiencePlan,
} from '@contentful/experiences-angular';

@Component({
  selector: 'app-banner',
  standalone: true,
  template: `
    <aside class="banner">
      <h2>{{ title() }}</h2>
      <ng-content />
    </aside>
  `,
})
export class BannerComponent {
  readonly title = input.required<string>();
}

const config: Config = {
  experienceTemplates: { page: PageComponent },
  components: { Hero: HeroComponent, Banner: BannerComponent, Button: ButtonComponent },
};

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [ExperienceRendererComponent],
  template: `<ctfl-experience [experience]="plan" [config]="config" />`,
})
export class HomeComponent {
  readonly plan = input.required<ExperiencePlan>();
  readonly config = config;
}
```

A component that owns the tracked element uses the adapter's directive, which reads the node from
dependency injection. It is the counterpart of option 5's `trackingRef`.

```ts
/* Application code */
import { Component, input } from '@angular/core';
import { CtflTrackDirective, injectExperienceNode } from '@contentful/experiences-angular';

@Component({
  selector: 'app-promo-card',
  standalone: true,
  imports: [CtflTrackDirective],
  template: `
    <aside class="promo-card" ctflTrack>
      <h2>{{ title() }}</h2>
      <ng-content />
    </aside>
  `,
})
export class PromoCardComponent {
  readonly title = input.required<string>();
  // The node's attribution, for use in code rather than the template.
  readonly node = injectExperienceNode();
}
```

```html
<!-- Application code: leave Fragments unwrapped so the directive applies -->
<ctfl-experience
  [experience]="plan"
  [config]="config"
  [scope]="{ wrapper: false }"
  [component]="{ wrapper: false }"
/>
```

### Svelte

```svelte
<!-- Application code: Home.svelte -->
<script lang="ts">
  import { ExperienceRenderer, type Config } from '@contentful/experiences-svelte';
  import Page from './Page.svelte';
  import Hero from './Hero.svelte';
  import Banner from './Banner.svelte';
  import Button from './Button.svelte';

  let { plan } = $props();

  const config: Config = {
    experienceTemplates: { page: Page },
    components: { Hero, Banner, Button },
  };
</script>

<ExperienceRenderer experience={plan} {config} />
```

A component that owns the tracked element gets the node from context and applies its action. This
is the counterpart of option 5's `trackingRef`.

```svelte
<!-- Application code: PromoCard.svelte -->
<script lang="ts">
  import { getExperienceNode } from '@contentful/experiences-svelte';

  let { title, children } = $props();
  const { trackingRef } = getExperienceNode();
</script>

<aside class="promo-card" use:trackingRef>
  <h2>{title}</h2>
  {@render children()}
</aside>
```

```svelte
<!-- Application code: leave Fragments unwrapped so the action applies -->
<ExperienceRenderer experience={plan} {config} scope={{ wrapper: false }} component={{ wrapper: false }} />
```

[web-tracking]: ../../packages/web/README.md#interaction-tracking
