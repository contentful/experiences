/** @vitest-environment jsdom */

import { act, StrictMode, Suspense, useLayoutEffect, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWebSnapshotRuntime, type PortableRenderPlan } from '@contentful/experiences-web';
import { RuntimeContext } from '../runtime/context.js';
import { RequestContext, type RequestContextValue } from '../runtime/request-context.js';
import { createDomTestRoot, type DomTestRoot } from '../test/dom-root.js';
import {
  useManagedExperience,
  type ManagedExperienceOptions,
  type ManagedExperienceResult,
} from './use-managed-experience.js';
import { deferred, plan, previewState, sourceSdk } from '../test/managed-experience.js';

const config = { components: {} };
let result: ManagedExperienceResult;
function Probe({ options }: { options: ManagedExperienceOptions }) {
  result = useManagedExperience(options);
  return (
    <output>
      {result.status}:{String(result.data?.nodes[0]?.props.content.title ?? '')}
    </output>
  );
}

describe('useManagedExperience', () => {
  let root: DomTestRoot;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    root = createDomTestRoot();
  });
  afterEach(() => {
    act(() => root.cleanup());
    vi.unstubAllGlobals();
  });

  const content = (
    source: ReturnType<typeof sourceSdk>,
    options: ManagedExperienceOptions,
    context?: RequestContextValue
  ): ReactNode => (
    <RuntimeContext.Provider
      value={{ sdk: source.sdk, error: undefined, isLive: true, isContentReady: false }}
    >
      <RequestContext.Provider value={context}>
        <Probe options={options} />
      </RequestContext.Provider>
    </RuntimeContext.Provider>
  );

  it.each([
    { experienceId: 'home', destinationId: 'site', path: '/' },
    { destinationId: 'site', path: '/', parameters: {} },
    { destinationId: 'site', nodeId: 'node', extensions: {} },
  ])('validates raw selectors before seeded presentation (%j)', (selector) => {
    const source = sourceSdk();
    expect(() =>
      renderToStaticMarkup(content(source, { ...selector, config, initialPlan: plan() } as never))
    ).toThrow(TypeError);
    expect(source.fetchExperience).not.toHaveBeenCalled();
    expect(source.subscribeToPreview).not.toHaveBeenCalled();
  });

  it('reports a committed redirect once across StrictMode and callback replacement', async () => {
    const source = sourceSdk();
    source.fetchExperience.mockResolvedValue({ redirect: { path: '/new' } });
    const onRedirect = vi.fn();
    const onExperienceResolved = vi.fn();
    const onExperienceError = vi.fn();
    const options = {
      destinationId: 'site',
      path: '/old',
      config,
      onRedirect,
      onExperienceResolved,
      onExperienceError,
    };
    await act(async () => root.render(<StrictMode>{content(source, options)}</StrictMode>));
    expect(result.redirect).toEqual({ path: '/new' });
    expect(result.data).toBeUndefined();
    expect(onRedirect).toHaveBeenCalledOnce();
    expect(onExperienceResolved).not.toHaveBeenCalled();
    expect(onExperienceError).not.toHaveBeenCalled();
    const replacement = vi.fn();
    await act(async () =>
      root.render(
        <StrictMode>{content(source, { ...options, onRedirect: replacement })}</StrictMode>
      )
    );
    expect(replacement).not.toHaveBeenCalled();
  });

  it('presents redirect callback failures as content errors without repeating navigation', async () => {
    const source = sourceSdk();
    source.fetchExperience.mockResolvedValue({ redirect: { path: '/new' } });
    const error = new TypeError('Unsupported redirect');
    const onRedirect = vi.fn(() => {
      throw error;
    });
    const onExperienceError = vi.fn();
    const options = { destinationId: 'site', path: '/old', config, onRedirect, onExperienceError };
    const tree = content(source, options);
    await act(async () => root.render(tree));
    await act(async () => root.render(tree));
    expect(result.status).toBe('error');
    expect(result.error).toBe(error);
    expect(result.redirect).toBeUndefined();
    expect(result.data).toBeUndefined();
    expect(onRedirect).toHaveBeenCalledOnce();
    expect(onExperienceError).toHaveBeenCalledExactlyOnceWith(error, result);
    expect(source.fetchExperience).toHaveBeenCalledOnce();
  });

  it('starts fetch only after the parent layout guard is installed, without a content-readiness gate', async () => {
    const source = sourceSdk();
    let ready = false;
    const fetchExperience = vi.fn(async () => {
      expect(ready).toBe(true);
      return plan();
    });
    function Parent() {
      useLayoutEffect(() => {
        ready = true;
      }, []);
      return content(
        source,
        { experienceId: 'home', config },
        { revision: {}, fetchExperience, reset() {} }
      );
    }
    await act(async () => root.render(<Parent />));
    expect(fetchExperience).toHaveBeenCalledTimes(1);
    expect(root.container.textContent).toBe('success:content');
  });

  it('never fetches or binds preview during SSR or a suspended abandoned render', async () => {
    const source = sourceSdk();
    const node = content(source, { experienceId: 'home', config });
    expect(renderToStaticMarkup(node)).toContain('idle:');
    function Suspend(): never {
      throw new Promise(() => {});
    }
    await act(async () =>
      root.render(
        <Suspense fallback="pending">
          {node}
          <Suspend />
        </Suspense>
      )
    );
    expect(root.container.textContent).toBe('pending');
    expect(source.fetchExperience).not.toHaveBeenCalled();
    expect(source.subscribeToPreview).not.toHaveBeenCalled();
  });

  it('preserves a seed when activation changes SDK, inherited locale, attribution defaults and root revision', async () => {
    const source = sourceSdk();
    const snapshot = createWebSnapshotRuntime();
    const initialPlan = plan('server');
    const options = { experienceId: 'home', config, initialPlan };
    const fetchExperience = vi.fn().mockResolvedValue(plan('unwanted startup refetch'));
    await act(async () =>
      root.render(
        <RuntimeContext.Provider
          value={{ sdk: snapshot, error: undefined, isLive: false, isContentReady: false }}
        >
          <RequestContext.Provider value={{ revision: {}, fetchExperience, reset() {} }}>
            <Probe options={options} />
          </RequestContext.Provider>
        </RuntimeContext.Provider>
      )
    );
    await act(async () => result.refresh());
    expect(root.container.textContent).toBe('success:server');
    expect(fetchExperience).not.toHaveBeenCalled();
    await act(async () =>
      root.render(content(source, options, { revision: {}, fetchExperience, reset() {} }))
    );
    expect(root.container.textContent).toBe('success:server');
    expect(fetchExperience).not.toHaveBeenCalled();
  });

  it('leaves the source map to the SDK, forwarding an explicit one untouched', async () => {
    const source = sourceSdk();
    await act(async () => root.render(content(source, { experienceId: 'home', config })));
    expect(source.fetchExperience.mock.calls[0]?.[0].extensions).toBeUndefined();
    await act(async () =>
      root.render(content(source, { experienceId: 'other', config, extensions: { sourceMap: {} } }))
    );
    expect(source.fetchExperience.mock.calls.at(-1)?.[0].extensions).toEqual({ sourceMap: {} });
  });

  it('suppresses automatic defaults for the Preview context while keeping errors scoped to its payload ID', async () => {
    const source = sourceSdk();
    source.preview.emit(previewState({ error: new Error('home only') }));
    source.fetchExperience.mockImplementation(async () => plan(source.locale.state.current));
    await act(async () => root.render(content(source, { experienceId: 'other', config })));
    expect(source.fetchExperience.mock.calls[0]?.[0]).toMatchObject({
      experienceId: 'other',
      locale: undefined,
      extensions: undefined,
    });
    expect(result.error).toBeUndefined();
    expect(root.container.textContent).toBe('success:en-US');
    await act(async () => source.locale.emit('de-DE'));
    expect(source.fetchExperience).toHaveBeenCalledTimes(2);
    expect(root.container.textContent).toBe('success:de-DE');
    expect(source.fetchExperience.mock.calls[1]?.[0]).toMatchObject({
      locale: undefined,
      extensions: undefined,
    });
    await act(async () => root.render(content(source, { experienceId: 'home', config })));
    expect(source.fetchExperience.mock.calls.at(-1)?.[0].extensions).toBeUndefined();
    expect(source.fetchExperience.mock.calls.at(-1)?.[0].locale).toBeUndefined();
    await act(async () => source.preview.emit(undefined));
    await act(async () => root.render(content(source, { experienceId: 'other', config })));
    await act(async () => result.refresh());
    expect(source.fetchExperience.mock.calls.at(-1)?.[0]).toMatchObject({ locale: 'de-DE' });
  });

  it('keeps an explicit locale authoritative across Preview owner locale changes', async () => {
    const source = sourceSdk();
    source.preview.emit(previewState());
    const options = { experienceId: 'other', config, locale: 'fr-FR' };
    await act(async () => root.render(content(source, options)));
    await act(async () => source.locale.emit('de-DE'));
    expect(source.fetchExperience).toHaveBeenCalledTimes(1);
    expect(source.fetchExperience.mock.calls[0]?.[0].locale).toBe('fr-FR');
    await act(async () => root.render(content(source, { ...options, locale: 'es-ES' })));
    expect(source.fetchExperience).toHaveBeenCalledTimes(2);
    expect(source.fetchExperience.mock.calls[1]?.[0].locale).toBe('es-ES');
  });

  it('cancels initializer observation on unmount and reports keyed initialization errors', async () => {
    const source = sourceSdk();
    source.preview.emit(previewState());
    await act(async () =>
      root.render(
        content(source, {
          experienceId: 'home',
          config,
          initialPlan: plan(),
        })
      )
    );
    expect(source.fetchExperience).not.toHaveBeenCalled();
    await act(async () => root.cleanup());
    expect(source.preview.listeners.size).toBe(0);
    source.preview.emit(previewState());
    expect(source.fetchExperience).not.toHaveBeenCalled();
    root = createDomTestRoot();
    const error = new Error('initializer failed');
    source.preview.emit(previewState({ error }));
    source.fetchExperience.mockRejectedValue(error);
    await act(async () => root.render(content(source, { experienceId: 'home', config })));
    expect(source.fetchExperience.mock.calls[0]?.[0].extensions).toBeUndefined();
    expect(result.error).toBe(error);
    expect(result.status).toBe('error');
  });

  it('keeps seeded preview setup errors without duplicate startup fetching and recovers through the binding', async () => {
    const source = sourceSdk();
    source.preview.emit(previewState());
    const initialPlan = plan('seed');
    const options = {
      experienceId: 'home',
      config,
      initialPlan,
    };
    await act(async () => root.render(content(source, options)));
    const error = new Error('initializer failed');
    await act(async () => source.preview.emit(previewState({ error, status: 'static' })));
    expect(result.data).toBe(initialPlan);
    expect(result.error).toBe(error);
    expect(source.fetchExperience).not.toHaveBeenCalled();
    await act(async () =>
      source.preview.emit(previewState({ data: { sys: { type: 'Experience' }, nodes: [] } }))
    );
    await act(async () => source.bindings.at(-1)!.listener({ data: plan('recovered') }));
    expect(result.status).toBe('success');
    expect(result.error).toBeUndefined();
  });

  it('does not invalidate an explicit refresh for connection/status-only notifications', async () => {
    const source = sourceSdk();
    source.preview.emit(previewState());
    await act(async () =>
      root.render(
        content(source, {
          experienceId: 'home',
          config,
          initialPlan: plan('seed'),
        })
      )
    );
    const pending = deferred<PortableRenderPlan>();
    source.fetchExperience.mockReturnValueOnce(pending.promise);
    let refreshing!: Promise<void>;
    act(() => {
      refreshing = result.refresh();
    });
    await act(async () => source.preview.emit(previewState({ status: 'static' })));
    await act(async () => {
      pending.resolve(plan('refreshed'));
      await refreshing;
    });
    expect(result.data?.nodes[0]?.props.content.title).toBe('refreshed');
    expect(source.fetchExperience).toHaveBeenCalledTimes(1);
  });

  it('joins root-owned initial work across StrictMode reconnects and ignores obsolete view completions', async () => {
    const source = sourceSdk();
    const pending = deferred<PortableRenderPlan>();
    const fetchExperience = vi.fn(() => pending.promise);
    const context = { revision: {}, fetchExperience, reset() {} };
    const onExperienceResolved = vi.fn();
    await act(async () =>
      root.render(
        <StrictMode>
          {content(source, { experienceId: 'home', config, onExperienceResolved }, context)}
        </StrictMode>
      )
    );
    expect(fetchExperience.mock.calls.length).toBeGreaterThanOrEqual(1);
    // Sharing remains the root's responsibility: both presentations receive its one promise.
    await act(async () => pending.resolve(plan('joined')));
    expect(root.container.textContent).toBe('success:joined');
    expect(onExperienceResolved).toHaveBeenCalledTimes(1);
    await act(async () => root.cleanup());
    expect(source.preview.listeners.size).toBe(0);
    expect(source.consent.listeners.size).toBe(0);
  });

  it('updates effective request/resolve values and inherited locale, preserving unchanged results', async () => {
    const source = sourceSdk();
    const pending = deferred<PortableRenderPlan>();
    source.fetchExperience.mockReturnValueOnce(pending.promise);
    const initial = {
      experienceId: 'home',
      config,
      parameters: { segment: 'one' },
      personalization: {
        events: [
          {
            type: 'track' as const,
            event: 'initial',
            properties: { at: new Date(0).toISOString() },
            channel: 'web' as const,
            messageId: 'initial',
            timestamp: '1970-01-01T00:00:00.000Z',
            originalTimestamp: '1970-01-01T00:00:00.000Z',
            sentAt: '1970-01-01T00:00:00.000Z',
            context: { campaign: {}, library: { name: 'test', version: '1' } },
          },
        ],
      },
      resolveOptions: { metadata: { theme: 'light', at: new Date(0) } },
    };
    await act(async () => root.render(content(source, initial)));
    await act(async () =>
      root.render(
        content(source, {
          ...initial,
          parameters: { segment: 'one' },
          personalization: globalThis.structuredClone(initial.personalization),
          resolveOptions: globalThis.structuredClone(initial.resolveOptions),
        })
      )
    );
    expect(source.fetchExperience).toHaveBeenCalledTimes(1);
    expect(source.subscribeToPreview).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve(plan('settled')));
    expect(root.container.textContent).toBe('success:settled');
    const changedDate = {
      ...initial,
      personalization: globalThis.structuredClone(initial.personalization),
    };
    changedDate.resolveOptions = globalThis.structuredClone(initial.resolveOptions);
    changedDate.resolveOptions.metadata.at = new Date(1);
    await act(async () => root.render(content(source, changedDate)));
    expect(source.fetchExperience).toHaveBeenCalledTimes(2);
    await act(async () =>
      root.render(content(source, { ...changedDate, resolveOptions: { debug: true } }))
    );
    expect(source.fetchExperience).toHaveBeenCalledTimes(3);
    await act(async () => source.locale.emit('de-DE'));
    expect(source.fetchExperience.mock.calls.at(-1)?.[0].locale).toBe('de-DE');
    expect(source.fetchExperience).toHaveBeenCalledTimes(4);
  });

  it('refetches for a route/reset revision while guarding previous results', async () => {
    const source = sourceSdk();
    const pending = deferred<PortableRenderPlan>();
    const fetchExperience = vi
      .fn()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue(plan('new route'));
    const onExperienceResolved = vi.fn();
    const initial = { experienceId: 'home', config, onExperienceResolved };
    const context = { revision: {}, fetchExperience, reset() {} };
    await act(async () => root.render(content(source, initial, context)));
    await act(async () => root.render(content(source, initial, { ...context, revision: {} })));
    await act(async () => pending.resolve(plan('old route')));
    expect(result.data?.nodes[0]?.props.content.title).toBe('new route');
    expect(fetchExperience).toHaveBeenCalledTimes(2);
    expect(onExperienceResolved).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ data: result.data })
    );
  });
});
