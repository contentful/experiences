/** @vitest-environment jsdom */

import { resolveExperience } from '@contentful/experiences-sdk-core';
import { act, forwardRef, useCallback, useLayoutEffect, type HTMLAttributes } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createWebSnapshotRuntime, type ContentfulExperiences } from '@contentful/experiences-web';
import { createExperiences } from '../../experience/create-experiences.js';
import { useExperiences } from '../../runtime/context.js';
import { createDomTestRoot } from '../dom-root.js';
import { profileFixture } from '../fixtures/profile.js';
import type { Config } from '../../registry/types.js';
import { ClientExperienceRenderer } from '../../rendering/client-renderer.js';
import { ServerExperienceRenderer } from '../../rendering/server-renderer.js';
import { minimalSourceMap } from '../../test/fixtures/source-map.js';
import type {
  ExperienceRootBinding,
  OnExperienceNodeRoot,
} from '../../tracking/root-binding-types.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: Root[] = [];
const registrations: ReturnType<typeof createDomTestRoot>[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  act(() => registrations.splice(0).forEach((view) => view.cleanup()));
  document.body.innerHTML = '';
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const payload = {
  nodes: [
    {
      id: 'n',
      component: {
        sys: {
          type: 'ResourceLink' as const,
          linkType: 'Contentful:Component' as const,
          urn: 'crn:contentful:::experience:spaces/$self/environments/$self/components/probe',
        },
      },
      contentProperties: { title: 'hello' },
    },
  ],
};
function Probe({ title, ...props }: HTMLAttributes<HTMLElement> & { title?: string }) {
  return <article {...props}>{title}</article>;
}
const config: Config = { components: { probe: Probe } };
const plan = (withMap = true) =>
  resolveExperience(payload, config, withMap ? { sourceMap: minimalSourceMap() } : undefined);

describe('standard attributed Experience rendering', () => {
  it('disables automatic views while retaining data and independent click/hover overrides with ordinary forwarding', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const experience = await plan();
    const Forwarded = forwardRef<HTMLElement, HTMLAttributes<HTMLElement>>((props, ref) => (
      <article {...props} ref={ref} />
    ));
    const ordinaryConfig: Config = { components: { probe: Forwarded } };
    const callback = vi.fn<OnExperienceNodeRoot>();
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    await act(async () =>
      root.render(
        <ClientExperienceRenderer
          experience={experience}
          config={ordinaryConfig}
          trackViews={false}
          trackClicks
          trackHovers
          clickable
          onNodeRoot={callback}
        />
      )
    );
    const article = container.querySelector('article')!;
    const planWrapper = container.firstElementChild!;
    // The tracking props stamp the plan wrapper. The node's wrapper carries only its reference.
    expect(planWrapper.getAttribute('data-ctfl-track-views')).toBe('false');
    expect(planWrapper.getAttribute('data-ctfl-track-clicks')).toBe('true');
    expect(planWrapper.getAttribute('data-ctfl-track-hovers')).toBe('true');
    expect(planWrapper.getAttribute('data-ctfl-clickable')).toBe('true');
    expect(article.parentElement!.getAttribute('data-ctfl-refs')).toBe(
      experience.nodes[0]!.attribution!.roots[0]!
    );
    expect(article.hasAttribute('data-ctfl-refs')).toBe(false);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
    const lastRoot = experience.nodes[0]!.attribution!.roots.at(-1)!;
    expect(callback.mock.calls[0]![0].data).toBe(experience.attribution!.references[lastRoot]);
    // The marker carries the identity and the records.
    expect(JSON.parse(planWrapper.getAttribute('data-ctfl-attribution')!).references).toEqual(
      experience.attribution!.references
    );
  });
  it('re-registers changed registration defaults while keeping equivalent traversal snapshots stable', async () => {
    const experience = await plan();
    const cleanup = vi.fn();
    const callback = vi.fn<OnExperienceNodeRoot>(() => cleanup);
    function Bound({
      experienceRoot,
      label,
    }: {
      experienceRoot: ExperienceRootBinding;
      label?: string;
    }) {
      return <article {...experienceRoot.getRootProps()}>{label}</article>;
    }
    const registration = {
      component: Bound,
      root: { prop: 'experienceRoot' },
      defaults: { label: 'first' },
    };
    const boundConfig: Config = { components: { probe: registration } };
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    const element = () => (
      <ClientExperienceRenderer
        experience={experience}
        config={boundConfig}
        trackViews={false}
        onNodeRoot={callback}
      />
    );
    await act(async () => root.render(element()));
    await act(async () => root.render(element()));
    expect(callback).toHaveBeenCalledTimes(1);
    expect(cleanup).not.toHaveBeenCalled();
    registration.defaults = { label: 'second' };
    await act(async () => root.render(element()));
    expect(container.querySelector('article')?.textContent).toBe('second');
    expect(callback).toHaveBeenCalledTimes(2);
    expect(callback.mock.calls[1]![0].node.props.label).toBe('second');
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('supplies one plan wrapper and one wrapper per node-backed reference', async () => {
    const experience = await plan();
    const container = document.createElement('div');
    container.innerHTML = renderToString(
      <ServerExperienceRenderer experience={experience} config={config} />
    );
    const boundary = container.firstElementChild!;
    expect(boundary.tagName).toBe('DIV');
    expect(boundary.getAttribute('style')).toBe('display:contents');
    expect(JSON.parse(boundary.getAttribute('data-ctfl-attribution')!)).toEqual({
      identity: experience.attribution!.identity,
      references: experience.attribution!.references,
    });
    expect(boundary.getAttribute('data-ctfl-refs')).toBe(experience.attribution!.experience);
    expect(boundary.children).toHaveLength(1);
    const wrapper = boundary.firstElementChild!;
    expect(wrapper.tagName).toBe('DIV');
    expect(wrapper.getAttribute('data-ctfl-refs')).toBe(
      experience.nodes[0]!.attribution!.roots[0]!
    );
    expect(wrapper.firstElementChild?.tagName).toBe('ARTICLE');
  });

  it('hydrates the same attributes and changes supplied plans without stale references', async () => {
    const experience = await plan();
    const plain = await plan(false);
    const html = renderToString(
      <ServerExperienceRenderer
        experience={experience}
        config={config}
        wrapper={{ as: 'section' }}
      />
    );
    const container = document.createElement('div');
    document.body.append(container);
    container.innerHTML = html;
    const recoverable = vi.fn();
    await act(async () =>
      roots.push(
        hydrateRoot(
          container,
          <ClientExperienceRenderer
            experience={experience}
            config={config}
            wrapper={{ as: 'section' }}
          />,
          { onRecoverableError: recoverable }
        )
      )
    );
    expect(recoverable).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe(html);
    await act(async () =>
      roots[0]!.render(
        <ClientExperienceRenderer experience={plain} config={config} wrapper={{ as: 'section' }} />
      )
    );
    expect(container.querySelector('[data-ctfl-refs]')).toBeNull();
    expect(
      JSON.parse(container.querySelector('section')!.getAttribute('data-ctfl-attribution')!)
    ).toEqual({ references: {} });
  });

  it('provides ready-to-use manual data and releases roots when the callback is removed', async () => {
    const experience = await plan();
    const calls: Array<Parameters<OnExperienceNodeRoot>[0]> = [];
    const cleanup = vi.fn();
    const onNodeRoot: OnExperienceNodeRoot = (value) => {
      calls.push(value);
      return cleanup;
    };
    function Bound({ experienceRoot }: { experienceRoot: ExperienceRootBinding }) {
      return <article {...experienceRoot.getRootProps()}>manual</article>;
    }
    const boundConfig: Config = {
      components: { probe: { component: Bound, root: { prop: 'experienceRoot' } } },
    };
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    await act(async () =>
      root.render(
        <ClientExperienceRenderer
          experience={experience}
          config={boundConfig}
          trackViews={false}
          onNodeRoot={onNodeRoot}
        />
      )
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.element).toBe(container.querySelector('article'));
    expect(calls[0]!.attribution).toBe(experience.nodes[0]!.attribution);
    expect(container.querySelector('article')?.parentElement?.getAttribute('data-ctfl-refs')).toBe(
      experience.nodes[0]!.attribution!.roots[0]!
    );
    expect(
      container.querySelector('[data-ctfl-attribution]')?.getAttribute('data-ctfl-track-views')
    ).toBe('false');
    const innermost = experience.nodes[0]!.attribution!.roots.at(-1)!;
    expect(calls[0]!.data).toBe(experience.attribution!.references[innermost]);
    await act(async () =>
      root.render(
        <ClientExperienceRenderer experience={experience} config={boundConfig} trackViews={false} />
      )
    );
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);
  });
  it('makes repeated plans distinct DOM presentations while preserving delivered reference keys', async () => {
    const experience = await plan();
    const container = document.createElement('div');
    container.innerHTML = renderToString(
      <>
        <ServerExperienceRenderer experience={experience} config={config} />
        <ServerExperienceRenderer experience={experience} config={config} />
      </>
    );
    const boundaries = container.querySelectorAll('[data-ctfl-attribution]');
    expect(boundaries).toHaveLength(2);
    expect(boundaries[0]).not.toBe(boundaries[1]);
    const nodeRefs = (boundary: Element) =>
      boundary.querySelector('article')?.parentElement?.getAttribute('data-ctfl-refs');
    expect(nodeRefs(boundaries[0]!)).toBeTruthy();
    expect(nodeRefs(boundaries[0]!)).toBe(nodeRefs(boundaries[1]!));
  });

  it('uses an empty inner boundary so a plan without attribution cannot borrow an ancestor', async () => {
    const outer = await plan();
    const inner = await plan(false);
    const container = document.createElement('div');
    container.innerHTML = renderToString(
      <ServerExperienceRenderer
        experience={outer}
        config={{
          components: {
            probe: () => <ServerExperienceRenderer experience={inner} config={config} />,
          },
        }}
      />
    );
    const boundaries = container.querySelectorAll('[data-ctfl-attribution]');
    expect(boundaries).toHaveLength(2);
    expect(JSON.parse(boundaries[1]!.getAttribute('data-ctfl-attribution')!)).toEqual({
      references: {},
    });
    expect(boundaries[1]!.querySelector('[data-ctfl-refs]')).toBeNull();
  });

  it('binds a customer-owned table root without a layout-changing wrapper', async () => {
    const experience = await plan();
    const tableConfig: Config = {
      components: {
        probe: (props: HTMLAttributes<HTMLElement>) => (
          <tr {...props}>
            <td>row</td>
          </tr>
        ),
      },
    };
    const html = renderToString(
      <table>
        <ServerExperienceRenderer
          experience={experience}
          config={tableConfig}
          wrapper={{
            as: 'tbody',
            displayContents: false,
            style: { display: 'table-row-group' },
          }}
          component={{ wrapper: false }}
        />
      </table>
    );
    expect(html).toMatch(/^<table><tbody /);
    const container = document.createElement('div');
    container.innerHTML = html;
    expect(container.querySelector('tbody')?.hasAttribute('data-ctfl-attribution')).toBe(true);
    expect(container.querySelector('tbody')?.style.display).toBe('table-row-group');
    expect(container.querySelector('tbody > tr')).not.toBeNull();
    expect(html).not.toContain('<div');
  });
  it('forwards a custom renderError through the client renderer with the failing component identity', async () => {
    function Broken(): never {
      throw new Error('boom');
    }
    const config: Config = { components: { broken: Broken } };
    const plan = await resolveExperience(
      {
        nodes: [
          {
            id: 'b',
            component: {
              sys: {
                type: 'ResourceLink',
                linkType: 'Contentful:Component',
                urn: 'crn:contentful:::experience:spaces/$self/environments/$self/components/broken',
              },
            },
          },
        ],
      },
      config
    );
    const CustomError = ({ componentId }: { componentId: string }) => (
      <div data-custom-error={componentId} />
    );
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    await act(async () =>
      root.render(
        <ClientExperienceRenderer experience={plan} config={config} renderError={CustomError} />
      )
    );
    expect(container.querySelector('[data-custom-error="broken"]')).not.toBeNull();
  });
});

describe('provider-owned manual root registration', () => {
  it.each([false, true])(
    'retains mounted manual registration until keyed remount (initial snapshot=%s)',
    async (withSnapshot) => {
      const view = createDomTestRoot();
      // Tracking boundary doubles; these do not construct live Web SDK owners.
      const liveSdk = () =>
        Object.assign(createWebSnapshotRuntime({ data: {} }), {
          spaceId: 'space',
          environmentId: 'master',
          destroy: vi.fn(),
          tracking: { enableElement: vi.fn(), clearElement: vi.fn() },
        });
      const runtime = liveSdk();
      registrations.push(view);
      const inject = (sdk: ReturnType<typeof liveSdk>) => sdk as unknown as ContentfulExperiences;
      const snapshot = {
        data: { profile: profileFixture('server-profile') },
        locale: 'en-US',
        consent: false,
      };
      const registry = {
        components: {
          probe: (props: HTMLAttributes<HTMLElement>) => <article {...props}>Manual view</article>,
        },
      };
      const { ExperienceRenderer, ExperiencesProvider } = createExperiences({
        config: registry,
      });
      const plan = await resolveExperience(
        {
          nodes: [
            {
              id: 'n',
              component: {
                sys: {
                  type: 'ResourceLink',
                  linkType: 'Contentful:Component',
                  urn: 'crn:contentful:::experience:spaces/$self/environments/$self/components/probe',
                },
              },
            },
          ],
        },
        registry,
        { sourceMap: minimalSourceMap() }
      );
      let initialElement: HTMLElement | null = null;
      function Content() {
        const sdk = useExperiences();
        // Child layout runs after DOM attachment, before ancestor SDK activation.
        useLayoutEffect(() => {
          initialElement ??= view.container.querySelector('article');
        }, []);
        const onNodeRoot = useCallback<OnExperienceNodeRoot>(
          ({ element, data }) => {
            if (!data) return;
            sdk.tracking.enableElement('views', element, { data });
            return () => sdk.tracking.clearElement('views', element);
          },
          [sdk]
        );
        return <ExperienceRenderer experience={plan} trackViews={false} onNodeRoot={onNodeRoot} />;
      }
      const tree = (sdk: ReturnType<typeof liveSdk>, key = 'first') => (
        <ExperiencesProvider
          key={key}
          sdk={inject(sdk)}
          snapshot={withSnapshot ? snapshot : undefined}
        >
          <Content />
        </ExperiencesProvider>
      );
      await act(async () => view.render(tree(runtime)));
      expect(initialElement).not.toBeNull();
      expect(view.container.querySelector('article')).toBe(initialElement);
      const element = initialElement!;
      const data = plan.attribution!.references[plan.nodes[0]!.attribution!.roots.at(-1)!];
      expect(data).toBeDefined();
      expect(runtime.tracking.enableElement).toHaveBeenCalledExactlyOnceWith('views', element, {
        data,
      });
      const next = liveSdk();
      await act(async () => view.render(tree(next)));
      expect(view.container.querySelector('article')).toBe(element);
      expect(runtime.tracking.clearElement).not.toHaveBeenCalled();
      expect(runtime.tracking.enableElement).toHaveBeenCalledOnce();
      expect(next.tracking.enableElement).not.toHaveBeenCalled();

      await act(async () => view.render(tree(next, 'next')));
      const nextElement = view.container.querySelector('article')!;
      expect(nextElement).not.toBe(element);
      expect(runtime.tracking.clearElement).toHaveBeenCalledExactlyOnceWith('views', element);
      expect(next.tracking.enableElement).toHaveBeenCalledExactlyOnceWith('views', nextElement, {
        data,
      });
      act(() => view.cleanup());
      expect(next.tracking.clearElement).toHaveBeenCalledExactlyOnceWith('views', nextElement);
      expect(runtime.destroy).not.toHaveBeenCalled();
      expect(next.destroy).not.toHaveBeenCalled();
    }
  );
});
