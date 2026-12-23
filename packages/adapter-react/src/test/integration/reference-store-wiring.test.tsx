/** @vitest-environment jsdom */

import { act, type ReactNode } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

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
