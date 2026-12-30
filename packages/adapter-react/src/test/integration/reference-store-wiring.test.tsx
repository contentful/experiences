/** @vitest-environment jsdom */

import { act, type ReactNode } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ExperienceReferenceStore } from '@contentful/experiences-runtime';
import type { ContentfulExperiences, WebExperiencesRuntime } from '@contentful/experiences-web';

import type { Config } from '../../registry/types.js';
import { ClientExperienceRenderer } from '../../rendering/client-renderer.js';
import { ServerExperienceRenderer } from '../../rendering/server-renderer.js';
import { RuntimeContext } from '../../runtime/context.js';
import { adrPlan, makeNode, makePlan } from '../reference-plan.js';
import type {
  ExperienceRootBinding,
  OnExperienceNodeRoot,
} from '../../tracking/root-binding-types.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const config: Config = {
  experienceTemplates: { page: ({ content }: { content?: ReactNode }) => <main>{content}</main> },
  components: {
    hero: () => <section />,
    banner: ({ actions }: { actions?: ReactNode }) => <aside>{actions}</aside>,
    button: () => <button />,
  },
};

/** A store that records every write. */
function spyStore() {
  const releases = {
    plan: vi.fn(),
    register: vi.fn(),
  };
  const scope = {
    setPlan: vi.fn(() => releases.plan),
    register: vi.fn(() => releases.register),
  };
  const references = { forOccurrence: vi.fn(() => scope), setPlan: vi.fn() };
  return { references, scope, releases };
}

function runtime(
  store: { references: unknown },
  sdkConfig: Record<string, unknown> = {}
): ContentfulExperiences {
  return { config: sdkConfig, references: store.references } as unknown as ContentfulExperiences;
}

function provide(sdk: ContentfulExperiences, children: ReactNode) {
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
  vi.restoreAllMocks();
});

function mount() {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  return { container, root };
}

describe('the client writes the reference store through one scope per render root', () => {
  it('creates the scope once, on the plan wrapper element, and writes the plan once', async () => {
    const store = spyStore();
    const { container, root } = mount();
    const plan = adrPlan();
    const tree = provide(
      runtime(store),
      <ClientExperienceRenderer experience={plan} config={config} />
    );

    await act(async () => root.render(tree));
    await act(async () => root.render(tree));

    expect(store.references.forOccurrence).toHaveBeenCalledTimes(1);
    expect(store.references.forOccurrence).toHaveBeenCalledWith(
      container.querySelector('[data-ctfl-attribution]')
    );
    expect(store.scope.setPlan).toHaveBeenCalledExactlyOnceWith(plan);
    // The plan wrapper plus eight more references: one `register` each.
    expect(store.scope.register).toHaveBeenCalledTimes(9);
    const registered = store.scope.register.mock.calls as unknown as Array<
      [HTMLElement, { key: string }]
    >;
    for (const [element, record] of registered) {
      expect(element.getAttribute('data-ctfl-refs')).toBe(record.key);
    }
    // Component wrappers carry their node id, so preview can get back to the node.
    expect(registered.find(([, record]) => record.key === 'component-3')![1]).toMatchObject({
      nodeId: 'x',
    });
  });

  it('releases the plan on a plan change and everything on unmount', async () => {
    const store = spyStore();
    const { root } = mount();
    const first = adrPlan();
    const second = adrPlan();
    const render = (plan: typeof first) =>
      root.render(
        provide(runtime(store), <ClientExperienceRenderer experience={plan} config={config} />)
      );

    await act(async () => render(first));
    expect(store.releases.plan).not.toHaveBeenCalled();

    await act(async () => render(second));
    expect(store.scope.setPlan).toHaveBeenCalledTimes(2);
    expect(store.releases.plan).toHaveBeenCalledTimes(1);

    const registered = store.scope.register.mock.calls.length;
    await act(async () => root.unmount());
    roots.length = 0;
    expect(store.releases.plan).toHaveBeenCalledTimes(2);
    expect(store.releases.register).toHaveBeenCalledTimes(registered);
  });

  it('keeps the plan wrapper element as the occurrence when the plan gets a new references object', async () => {
    const forOccurrence = vi.spyOn(ExperienceReferenceStore.prototype, 'forOccurrence');
    const store = new ExperienceReferenceStore();
    const { container, root } = mount();
    const render = (plan: ReturnType<typeof adrPlan>) =>
      root.render(
        provide(
          runtime({ references: store }),
          <ClientExperienceRenderer experience={plan} config={config} />
        )
      );

    await act(async () => render(adrPlan()));
    // Structurally equal, but its `references` object is new, so the render root is rebuilt.
    const first = adrPlan();
    const next = {
      ...first,
      attribution: { ...first.attribution!, references: { ...first.attribution!.references } },
    };
    await act(async () => render(next));

    const planWrapper = container.querySelector('[data-ctfl-attribution]')!;
    expect(forOccurrence.mock.calls.length).toBeGreaterThan(1);
    for (const [occurrence] of forOccurrence.mock.calls) expect(occurrence).toBe(planWrapper);

    // The scanner writes the same elements with the container as occurrence: one entry per key.
    for (const el of Array.from(container.querySelectorAll('[data-ctfl-refs]'))) {
      store.writeDOMReferences(el as HTMLElement, {
        refs: el.getAttribute('data-ctfl-refs'),
        container: planWrapper,
        attribution: planWrapper.getAttribute('data-ctfl-attribution'),
      });
      const keys = store.lookup(el as HTMLElement).map((r) => r.key);
      expect(new Set(keys).size).toBe(keys.length);
      expect(store.lookup(el as HTMLElement).every((r) => r.occurrence === planWrapper)).toBe(true);
    }
  });

  describe('trackingRef: the plan element without data-ctfl attributes (wrapper={false})', () => {
    const keysOf = (store: ExperienceReferenceStore, el: HTMLElement) =>
      store.lookup(el).map((r) => r.key);

    function tree(
      store: ExperienceReferenceStore,
      plan: ReturnType<typeof makePlan>,
      host: 'main' | 'section' | null = 'main',
      sdkConfig: Record<string, unknown> = {}
    ) {
      return provide(
        runtime({ references: store }, sdkConfig),
        <ClientExperienceRenderer experience={plan} config={config} wrapper={false}>
          {(content, { trackingRef }) =>
            host === 'section' ? (
              <section ref={trackingRef}>{content}</section>
            ) : host === 'main' ? (
              <main ref={trackingRef}>{content}</main>
            ) : (
              content
            )
          }
        </ClientExperienceRenderer>
      );
    }

    it('links the element to the Experience with no attributes, even without an identity', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const store = new ExperienceReferenceStore();
      const { container, root } = mount();
      const plan = makePlan([], { identity: null });

      await act(async () => root.render(tree(store, plan)));

      const host = container.firstElementChild as HTMLElement;
      expect(host.getAttributeNames().filter((n) => n.startsWith('data-ctfl'))).toEqual([]);
      expect(keysOf(store, host)).toEqual(['experience']);
      expect(warn.mock.calls.filter(([m]) => /nothing links/.test(String(m)))).toHaveLength(0);
      expect(store.list()).toContain(host);
    });

    it('releases on unmount, and moves to a new element when the element changes', async () => {
      const store = new ExperienceReferenceStore();
      const { container, root } = mount();
      const plan = makePlan([]);

      await act(async () => root.render(tree(store, plan, 'main')));
      const first = container.firstElementChild as HTMLElement;
      await act(async () => root.render(tree(store, plan, 'section')));
      const second = container.firstElementChild as HTMLElement;

      expect(second).not.toBe(first);
      expect(keysOf(store, first)).toEqual([]);
      expect(keysOf(store, second)).toEqual(['experience']);

      await act(async () => root.render(tree(store, plan, null)));
      expect(keysOf(store, second)).toEqual([]);
    });

    it('follows the render root when the plan gets a new references object', async () => {
      const forOccurrence = vi.spyOn(ExperienceReferenceStore.prototype, 'forOccurrence');
      const store = new ExperienceReferenceStore();
      const { container, root } = mount();
      const first = makePlan([]);
      const next = {
        ...first,
        attribution: { ...first.attribution!, references: { ...first.attribution!.references } },
      };

      await act(async () => root.render(tree(store, first)));
      const host = container.firstElementChild as HTMLElement;
      forOccurrence.mockClear();
      await act(async () => root.render(tree(store, next)));

      expect(container.firstElementChild).toBe(host);
      expect(keysOf(store, host)).toEqual(['experience']);
      // The rebuilt root writes on the element, not on a fallback occurrence.
      expect(forOccurrence.mock.calls.length).toBeGreaterThan(0);
      for (const [occurrence] of forOccurrence.mock.calls) expect(occurrence).toBe(host);
    });

    it('does nothing when the plan wrapper is drawn or instrumentation is off', async () => {
      const store = new ExperienceReferenceStore();
      const { container, root } = mount();
      await act(async () =>
        root.render(
          provide(
            runtime({ references: store }),
            <ClientExperienceRenderer experience={makePlan([])} config={config}>
              {(content, { trackingRef }) => <main ref={trackingRef}>{content}</main>}
            </ClientExperienceRenderer>
          )
        )
      );
      const main = container.querySelector('main') as HTMLElement;
      expect(keysOf(store, main)).toEqual([]);

      const off = new ExperienceReferenceStore();
      await act(async () =>
        root.render(tree(off, makePlan([]), 'main', { disableInstrumentation: true }))
      );
      expect(off.list()).toEqual([]);
    });

    it('is a no-op on the server', () => {
      const html = renderToString(
        <ServerExperienceRenderer experience={makePlan([])} config={config} wrapper={false}>
          {(content, { trackingRef }) => <main ref={trackingRef}>{content}</main>}
        </ServerExperienceRenderer>
      );
      expect(html).toBe('<main></main>');
    });
  });

  describe('a plan without an identity, rendered with wrapper={false}', () => {
    const WARNING = /nothing links the Experience to your element/;

    async function renderUnwrapped(
      plan: ReturnType<typeof makePlan>,
      options: { wrapper?: false; enabled?: boolean } = {}
    ) {
      const store = new ExperienceReferenceStore();
      const { container, root } = mount();
      const { wrapper = false as const, enabled = true } = options;
      await act(async () =>
        root.render(
          provide(
            runtime({ references: store }, enabled ? {} : { disableInstrumentation: true }),
            <ClientExperienceRenderer experience={plan} config={config} wrapper={wrapper}>
              {(tree, { trackingAttributes }) => <div {...trackingAttributes}>{tree}</div>}
            </ClientExperienceRenderer>
          )
        )
      );
      return { store, container };
    }

    it('still renders, warns once, and leaves the Experience untracked', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { store, container } = await renderUnwrapped(makePlan([], { identity: null }));

      const consumer = container.firstElementChild as HTMLElement;
      expect(consumer.getAttribute('data-ctfl-attribution')).not.toBeNull();
      expect(warn.mock.calls.filter(([m]) => WARNING.test(String(m)))).toHaveLength(1);

      // What the web scanner does with the consumer's element: no identity, so no entry.
      store.writeDOMReferences(consumer, {
        refs: consumer.getAttribute('data-ctfl-refs'),
        container: consumer,
        attribution: consumer.getAttribute('data-ctfl-attribution'),
      });
      expect(store.lookup(consumer)).toEqual([]);
    });

    it('stays silent with an identity, with the plan wrapper drawn, or with instrumentation off', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await renderUnwrapped(makePlan([]));
      document.body.replaceChildren();
      await renderUnwrapped(makePlan([], { identity: null }), { enabled: false });
      const { container, root } = mount();
      await act(async () =>
        root.render(
          provide(
            runtime({ references: new ExperienceReferenceStore() }),
            <ClientExperienceRenderer
              experience={makePlan([], { identity: null })}
              config={config}
            />
          )
        )
      );
      expect(container.querySelector('[data-ctfl-attribution]')).not.toBeNull();
      expect(warn.mock.calls.filter(([m]) => WARNING.test(String(m)))).toHaveLength(0);
    });
  });

  it('writes nothing on the server: not through the server renderer, not through render to string', () => {
    const store = spyStore();
    const sdk = runtime(store);

    renderToString(
      provide(sdk, <ServerExperienceRenderer experience={adrPlan()} config={config} />)
    );
    renderToString(
      provide(sdk, <ClientExperienceRenderer experience={adrPlan()} config={config} />)
    );

    expect(store.references.forOccurrence).not.toHaveBeenCalled();
    expect(store.references.setPlan).not.toHaveBeenCalled();
    expect(store.scope.setPlan).not.toHaveBeenCalled();
    expect(store.scope.register).not.toHaveBeenCalled();
  });

  it('writes nothing when instrumentation is off, and renders no wrappers', async () => {
    const store = spyStore();
    const { container, root } = mount();

    await act(async () =>
      root.render(
        provide(
          runtime(store, { disableInstrumentation: true }),
          <ClientExperienceRenderer experience={adrPlan()} config={config} />
        )
      )
    );

    expect(store.references.forOccurrence).not.toHaveBeenCalled();
    expect(container.querySelector('[data-ctfl-refs], [data-ctfl-attribution]')).toBeNull();
  });

  it('keeps onNodeRoot working with wrapper={false}, using a per-root occurrence', async () => {
    const store = spyStore();
    const { container, root } = mount();
    const plan = makePlan([makeNode('hero', 'h', ['component-1'])]);
    const onNodeRoot = vi.fn<OnExperienceNodeRoot>();
    const boundConfig: Config = {
      components: {
        hero: {
          component: ({ experienceRoot }: { experienceRoot: ExperienceRootBinding }) => (
            <section {...experienceRoot.getRootProps()} />
          ),
          root: { prop: 'experienceRoot' },
        },
      },
    };

    await act(async () =>
      root.render(
        provide(
          runtime(store),
          <ClientExperienceRenderer
            experience={plan}
            config={boundConfig}
            wrapper={false}
            onNodeRoot={onNodeRoot}
          />
        )
      )
    );

    expect(container.querySelector('[data-ctfl-attribution]')).toBeNull();
    // No plan wrapper element, so the occurrence is a stable object the integrator marks themselves.
    const occurrence = (store.references.forOccurrence.mock.calls as unknown as unknown[][])[0]![0];
    expect(occurrence).not.toBeInstanceOf(HTMLElement);
    expect(store.references.forOccurrence).toHaveBeenCalledTimes(1);
    // The node's wrapper still registers itself.
    expect(store.scope.register).toHaveBeenCalledTimes(1);
    // With no plan wrapper to bound the roots, the boundary check is skipped.
    expect(onNodeRoot).toHaveBeenCalledTimes(1);
    expect(onNodeRoot.mock.calls[0]![0].data).toBe(plan.attribution!.references['component-1']);
  });
});

describe('server and client render the same markup under every switch combination', () => {
  const combinations = [
    { disableInstrumentation: false, disableOptimization: false },
    { disableInstrumentation: false, disableOptimization: true },
    { disableInstrumentation: true, disableOptimization: false },
    { disableInstrumentation: true, disableOptimization: true },
  ];

  it.each(combinations)('hydrates without a mismatch for %o', async (flags) => {
    const store = spyStore();
    const plan = adrPlan();
    const serverHtml = renderToString(
      <ServerExperienceRenderer experience={plan} config={config} experiences={{ config: flags }} />
    );
    const clientHtml = renderToString(
      provide(runtime(store, flags), <ClientExperienceRenderer experience={plan} config={config} />)
    );
    expect(clientHtml).toBe(serverHtml);
    expect(serverHtml.includes('data-ctfl-refs')).toBe(!flags.disableInstrumentation);

    const container = document.createElement('div');
    container.innerHTML = serverHtml;
    document.body.append(container);
    const recoverable = vi.fn();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await act(async () => {
      roots.push(
        hydrateRoot(
          container,
          provide(
            runtime(store, flags),
            <ClientExperienceRenderer experience={plan} config={config} />
          ),
          { onRecoverableError: recoverable }
        )
      );
    });

    expect(recoverable).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe(serverHtml);
  });

  it.each([true, false])(
    'a snapshot runtime follows the provider-carried switch (disabled: %s)',
    (disableInstrumentation) => {
      const snapshot = { config: {} } as unknown as WebExperiencesRuntime;
      const serverHtml = renderToString(
        <ServerExperienceRenderer
          experience={adrPlan()}
          config={config}
          experiences={{ config: { disableInstrumentation } }}
        />
      );
      const snapshotHtml = renderToString(
        <RuntimeContext.Provider
          value={{
            isLive: false,
            sdk: snapshot,
            error: undefined,
            isContentReady: false,
            disableInstrumentation,
          }}
        >
          <ClientExperienceRenderer experience={adrPlan()} config={config} />
        </RuntimeContext.Provider>
      );
      expect(snapshotHtml).toBe(serverHtml);
      expect(snapshotHtml.includes('data-ctfl-refs')).toBe(!disableInstrumentation);
    }
  );

  it('leaves the markup unchanged when only optimization is off', () => {
    const on = renderToString(
      <ServerExperienceRenderer
        experience={adrPlan()}
        config={config}
        experiences={{ config: { disableOptimization: true } as never }}
      />
    );
    const off = renderToString(<ServerExperienceRenderer experience={adrPlan()} config={config} />);
    expect(on).toBe(off);
  });
});
