/** @vitest-environment jsdom */

import { act, StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ContentfulExperiences } from '@contentful/experiences-web';

import type { Config } from '../registry/types.js';
import { ClientExperienceRenderer } from '../rendering/client-renderer.js';
import { ServerExperienceRenderer } from '../rendering/server-renderer.js';
import { RuntimeContext } from '../runtime/context.js';
import { adrPlan, makeNode, makePlan, records } from '../test/reference-plan.js';
import { NodeCarriersProvider } from './node-carriers.js';
import { ReferenceRoot, ReferenceRootContext } from './reference-root.js';
import { useExperienceNode } from './use-experience-node.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A store that records every write, and the release each one returns. */
function spyStore() {
  const releases: ReturnType<typeof vi.fn>[] = [];
  const scope = {
    setPlan: vi.fn(() => () => undefined),
    register: vi.fn((_element: object, _record: unknown) => {
      const release = vi.fn();
      releases.push(release);
      return release;
    }),
  };
  return { references: { forOccurrence: vi.fn(() => scope) }, scope, releases };
}

function provide(store: ReturnType<typeof spyStore>, children: ReactNode, sdkConfig = {}) {
  const sdk = {
    config: sdkConfig,
    references: store.references,
  } as unknown as ContentfulExperiences;
  return (
    <RuntimeContext.Provider value={{ isLive: true, sdk, error: undefined, isContentReady: true }}>
      {children}
    </RuntimeContext.Provider>
  );
}

const roots: Root[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  document.body.replaceChildren();
});

async function mount(element: ReactNode) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(element));
  return { container, root, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}

const refsOf = (container: Element, selector: string) =>
  container.querySelector(selector)?.getAttribute('data-ctfl-refs') ?? null;

/** Every component applies its carriers with `trackingAttributes` (ADR option 3). */
const attributeConfig: Config = {
  experienceTemplates: {
    page: function Page({ content }: { content?: ReactNode }) {
      const { trackingAttributes } = useExperienceNode();
      return <main {...trackingAttributes}>{content}</main>;
    },
  },
  components: {
    hero: function Hero() {
      const { trackingAttributes } = useExperienceNode();
      return <section {...trackingAttributes} />;
    },
    banner: function Banner({ actions }: { actions?: ReactNode }) {
      const { trackingAttributes } = useExperienceNode();
      return <aside {...trackingAttributes}>{actions}</aside>;
    },
    button: function Button() {
      const { trackingAttributes } = useExperienceNode();
      return <button {...trackingAttributes} />;
    },
  },
};

/** Every component applies its carriers with `trackingRef` (ADR option 4). */
const refConfig: Config = {
  experienceTemplates: {
    page: function Page({ content }: { content?: ReactNode }) {
      const { trackingRef } = useExperienceNode();
      return <main ref={trackingRef}>{content}</main>;
    },
  },
  components: {
    hero: function Hero() {
      const { trackingRef } = useExperienceNode();
      return <section ref={trackingRef} />;
    },
    banner: function Banner({ actions }: { actions?: ReactNode }) {
      const { getTrackingRef } = useExperienceNode();
      return (
        <>
          <aside ref={getTrackingRef('body')} className="body" />
          <div ref={getTrackingRef('actions')} className="actions">
            {actions}
          </div>
        </>
      );
    },
    button: function Button() {
      const { trackingRef } = useExperienceNode();
      return <button ref={trackingRef} />;
    },
  },
};

/** The consumer's own element carries the plan's attribution (ADR option 5). */
const carryPlan = (content: ReactNode, { trackingAttributes }: { trackingAttributes: object }) => (
  <div {...trackingAttributes}>{content}</div>
);

const unwrapped = {
  wrapper: false as const,
  scope: { wrapper: false as const },
  component: { wrapper: false as const },
};

const shell = (content: ReactNode, { trackingAttributes }: { trackingAttributes: object }) => (
  <div className="shell" {...trackingAttributes}>
    {content}
  </div>
);

describe('useExperienceNode: trackingAttributes (option 3)', () => {
  it('puts every unwrapped reference on its node, and the Experience on the shell', () => {
    const html = renderToStaticMarkup(
      <ServerExperienceRenderer experience={adrPlan()} config={attributeConfig} {...unwrapped}>
        {shell}
      </ServerExperienceRenderer>
    );
    const dom = document.createElement('div');
    dom.innerHTML = html;
    expect(refsOf(dom, '.shell')).toBe('experience');
    expect(dom.querySelector('.shell')?.hasAttribute('data-ctfl-attribution')).toBe(true);
    expect(refsOf(dom, 'main')).toBe('template-1');
    // The unwrapped slot has no element, so both direct children carry its key.
    expect(refsOf(dom, 'section')).toBe('slot-1 component-1');
    expect(refsOf(dom, 'aside')).toBe('slot-1 fragment-1 component-2');
    expect(refsOf(dom, 'button')).toBe('slot-2 fragment-2 component-3');
  });

  it('matches between the server and the client renderer', async () => {
    const server = renderToStaticMarkup(
      <ServerExperienceRenderer experience={adrPlan()} config={attributeConfig} {...unwrapped}>
        {shell}
      </ServerExperienceRenderer>
    );
    const { container } = await mount(
      <ClientExperienceRenderer experience={adrPlan()} config={attributeConfig} {...unwrapped}>
        {shell}
      </ClientExperienceRenderer>
    );
    expect(container.innerHTML).toBe(server);
  });

  it('is empty for every reference the renderer wraps: one carrier per reference', async () => {
    const { container } = await mount(
      <ClientExperienceRenderer experience={adrPlan()} config={attributeConfig} />
    );
    // Only the wrappers carry keys: nine references, nine elements, each key once.
    const keys = Array.from(container.querySelectorAll('[data-ctfl-refs]')).flatMap((element) =>
      element.getAttribute('data-ctfl-refs')!.split(' ')
    );
    expect(keys.sort()).toEqual(Object.keys(records).sort());
    for (const tag of ['main', 'section', 'aside', 'button']) {
      expect(container.querySelector(tag)?.hasAttribute('data-ctfl-refs')).toBe(false);
    }
  });

  it('carries only what is unwrapped, and the settings are independent', async () => {
    const component = await mount(
      <ClientExperienceRenderer
        experience={adrPlan()}
        config={attributeConfig}
        component={{ wrapper: false }}
      />
    );
    // Components carry their own reference; the slot and Fragment wrappers still carry theirs.
    expect(refsOf(component.container, 'section')).toBe('component-1');
    expect(refsOf(component.container, 'aside')).toBe('component-2');
    expect(refsOf(component.container, 'button')).toBe('component-3');
    expect(component.container.querySelectorAll('[data-ctfl-refs="slot-1"]')).toHaveLength(1);

    const scope = await mount(
      <ClientExperienceRenderer
        experience={adrPlan()}
        config={attributeConfig}
        scope={{ wrapper: false }}
      />
    );
    // Runs are carried by their nodes; the components' wrappers carry the component references.
    expect(refsOf(scope.container, 'section')).toBe('slot-1');
    expect(refsOf(scope.container, 'aside')).toBe('slot-1 fragment-1');
    expect(refsOf(scope.container, 'button')).toBe('slot-2 fragment-2');
    expect(scope.container.querySelectorAll('[data-ctfl-refs="component-1"]')).toHaveLength(1);

    const plan = await mount(
      <ClientExperienceRenderer experience={adrPlan()} config={attributeConfig} wrapper={false}>
        {shell}
      </ClientExperienceRenderer>
    );
    expect(refsOf(plan.container, '.shell')).toBe('experience');
    // `wrapper={false}` only removes the plan wrapper; the others still draw.
    expect(plan.container.querySelectorAll('[data-ctfl-refs="fragment-1"]')).toHaveLength(1);
    expect(plan.container.querySelectorAll('[data-ctfl-refs="component-1"]')).toHaveLength(1);
  });

  it('applies the tracking overrides to what it carries', () => {
    const Override = () => {
      const { trackingAttributes } = useExperienceNode({ trackViews: false, clickable: true });
      return <section {...trackingAttributes} />;
    };
    const html = renderToStaticMarkup(
      <ServerExperienceRenderer
        experience={makePlan([makeNode('hero', 'h', ['component-1'])])}
        config={{ components: { hero: Override } }}
        {...unwrapped}
      />
    );
    expect(html).toBe(
      '<section data-ctfl-refs="component-1" data-ctfl-clickable="true" data-ctfl-track-views="false"></section>'
    );
  });

  it('carries nothing when instrumentation is off', async () => {
    const store = spyStore();
    const { container } = await mount(
      provide(
        store,
        <ClientExperienceRenderer experience={adrPlan()} config={attributeConfig} {...unwrapped}>
          {shell}
        </ClientExperienceRenderer>,
        { disableInstrumentation: true }
      )
    );
    expect(container.querySelector('[data-ctfl-refs]')).toBeNull();
    expect(container.querySelector('[data-ctfl-attribution]')).toBeNull();
    expect(store.scope.register).not.toHaveBeenCalled();
  });
});

describe('useExperienceNode: an empty unwrapped slot has no carrier', () => {
  it('stamps no slot key anywhere', () => {
    const page = makeNode(
      'page',
      't',
      ['template-1'],
      { content: [] },
      { content: 'slot-1' },
      'experienceTemplate'
    );
    const html = renderToStaticMarkup(
      <ServerExperienceRenderer
        experience={makePlan([page])}
        config={attributeConfig}
        {...unwrapped}
      />
    );
    expect(html).toBe('<main data-ctfl-refs="template-1"></main>');
  });
});

describe('useExperienceNode: trackingRef and getTrackingRef (option 4)', () => {
  it('registers each element with every record it carries, and releases on unmount', async () => {
    const store = spyStore();
    const { container, root } = await mount(
      provide(
        store,
        <ClientExperienceRenderer experience={adrPlan()} config={refConfig} {...unwrapped}>
          {carryPlan}
        </ClientExperienceRenderer>
      )
    );
    await act(async () => undefined);
    const registered = (element: Element) =>
      store.scope.register.mock.calls
        .filter(([target]) => target === element)
        .map(([, record]) => (record as { key: string }).key);

    expect(registered(container.querySelector('main')!)).toEqual(['template-1']);
    expect(registered(container.querySelector('section')!)).toEqual(['slot-1', 'component-1']);
    expect(registered(container.querySelector('button')!)).toEqual([
      'slot-2',
      'fragment-2',
      'component-3',
    ]);
    // Several roots: each root of the banner carries all of its references.
    for (const selector of ['.body', '.actions']) {
      expect(registered(container.querySelector(selector)!)).toEqual([
        'slot-1',
        'fragment-1',
        'component-2',
      ]);
    }
    // Elements that share a key register the same record: one session in the store.
    const slotOne = store.scope.register.mock.calls.filter(
      ([, record]) => (record as { key: string }).key === 'slot-1'
    );
    expect(new Set(slotOne.map(([element]) => element)).size).toBe(3);
    expect(new Set(slotOne.map(([, record]) => record)).size).toBe(1);

    const total = store.scope.register.mock.calls.length;
    expect(store.releases.some((release) => release.mock.calls.length > 0)).toBe(false);
    await act(async () => root.unmount());
    roots.length = 0;
    expect(store.releases).toHaveLength(total);
    for (const release of store.releases) expect(release).toHaveBeenCalledTimes(1);
  });

  it('does not register again on re-render, and survives StrictMode', async () => {
    const store = spyStore();
    const element = (label: string) =>
      provide(
        store,
        <StrictMode>
          <ClientExperienceRenderer
            experience={adrPlan()}
            config={refConfig}
            metadata={{ label }}
            {...unwrapped}
          >
            {carryPlan}
          </ClientExperienceRenderer>
        </StrictMode>
      );
    const { rerender, root } = await mount(element('a'));
    await act(async () => undefined);
    const live = () => store.releases.filter((release) => release.mock.calls.length === 0).length;
    const after = live();
    expect(after).toBeGreaterThan(0);
    await rerender(element('b'));
    await act(async () => undefined);
    expect(live()).toBe(after);
    await act(async () => root.unmount());
    roots.length = 0;
    expect(live()).toBe(0);
  });

  it('warns once when a tracked element has no attribution element above it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = spyStore();
    await mount(
      provide(
        store,
        <ClientExperienceRenderer experience={adrPlan()} config={refConfig} {...unwrapped} />
      )
    );
    await act(async () => undefined);
    const hits = warn.mock.calls.filter(([message]) =>
      String(message).includes('data-ctfl-attribution')
    );
    expect(hits).toHaveLength(Math.min(hits.length, 4));
    expect(hits.length).toBeGreaterThan(0);
    warn.mockRestore();

    // With the plan's attribution carried by an ancestor, nothing is reported.
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await mount(
      provide(
        spyStore(),
        <ClientExperienceRenderer experience={adrPlan()} config={refConfig} {...unwrapped}>
          {carryPlan}
        </ClientExperienceRenderer>
      )
    );
    await act(async () => undefined);
    expect(quiet.mock.calls.filter(([m]) => String(m).includes('data-ctfl-attribution'))).toEqual(
      []
    );
    quiet.mockRestore();
  });

  it('does nothing for a reference the renderer wraps', async () => {
    const store = spyStore();
    await mount(
      provide(store, <ClientExperienceRenderer experience={adrPlan()} config={refConfig} />)
    );
    await act(async () => undefined);
    // The nine wrappers register themselves; the nodes' refs add nothing.
    expect(store.scope.register).toHaveBeenCalledTimes(Object.keys(records).length);
  });

  it('still tracks a component that forwards nothing when its references are wrapped', async () => {
    const store = spyStore();
    const plan = makePlan([makeNode('hero', 'h', ['component-1'])]);
    const { container } = await mount(
      provide(
        store,
        <ClientExperienceRenderer
          experience={plan}
          config={{ components: { hero: () => <i /> } }}
        />
      )
    );
    await act(async () => undefined);
    expect(refsOf(container, '[data-ctfl-refs="component-1"]')).toBe('component-1');
    expect(store.scope.register).toHaveBeenCalledWith(
      container.querySelector('[data-ctfl-refs="component-1"]'),
      records['component-1']
    );
  });
});

describe('useExperienceNode: ref cleanup without React 19', () => {
  it('releases when the ref is called with null, as React 18 does', async () => {
    const store = spyStore();
    const references = new ReferenceRoot(store.references as never, {
      'component-1': records['component-1'],
    });
    let result!: ReturnType<typeof useExperienceNode>;
    function Probe() {
      result = useExperienceNode();
      return null;
    }
    await mount(
      <ReferenceRootContext.Provider value={references}>
        <NodeCarriersProvider
          value={{
            contentful: { componentId: 'hero', content: {}, design: {} },
            carriers: ['component-1'],
          }}
        >
          <Probe />
        </NodeCarriersProvider>
      </ReferenceRootContext.Provider>
    );
    const element = document.createElement('div');
    await act(async () => {
      result.getTrackingRef('a')(element);
    });
    await act(async () => undefined);
    expect(store.scope.register).toHaveBeenCalledExactlyOnceWith(element, records['component-1']);
    await act(async () => {
      result.getTrackingRef('a')(null);
    });
    await act(async () => undefined);
    expect(store.releases[0]).toHaveBeenCalledTimes(1);
  });

  it('returns undefined contentful outside a rendered node', async () => {
    let result!: ReturnType<typeof useExperienceNode>;
    function Probe() {
      result = useExperienceNode();
      return null;
    }
    await mount(<Probe />);
    expect(result.contentful).toBeNull();
    expect(result.trackingAttributes).toEqual({});
    expect(result.attribution).toBeUndefined();
  });
});
