import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';

import type { ComponentNode, ExperiencePayload } from '@contentful/experiences-sdk-core';
import { resolveExperience } from '@contentful/experiences-sdk-core';

import ClientExperienceRenderer from './ClientExperienceRenderer.svelte';
import type { Config } from './types.js';
import { minimalSourceMap } from './test-fixtures/source-map.js';
import AttributionProbe from './test-fixtures/AttributionProbe.svelte';
import AttributionTemplateProbe from './test-fixtures/AttributionTemplateProbe.svelte';

const node: ComponentNode = {
  id: 'n',
  component: {
    sys: {
      type: 'ResourceLink',
      linkType: 'Contentful:Component',
      urn: 'crn:contentful:::experience:spaces/$self/environments/$self/components/probe',
    },
  },
};
const payload: ExperiencePayload = { nodes: [node] };
const config: Config = { components: { probe: AttributionProbe } };

const sourceMap = (experienceId: string) => minimalSourceMap({ experienceId });

describe('getContentfulComponent().attribution (client build)', () => {
  it('exposes the node attribution and keeps one live instance when a plan reuses the node id', async () => {
    const first = await resolveExperience(payload, config, { sourceMap: sourceMap('exp-a') });
    const second = await resolveExperience(payload, config, { sourceMap: sourceMap('exp-b') });
    const cleared = await resolveExperience(payload, config);

    const { container, rerender } = render(ClientExperienceRenderer, {
      props: { experience: first, config } as never,
    });
    const text = () => container.querySelector('[data-keys]')?.textContent;
    expect(text()).toBe(first.nodes[0]!.attribution!.keys.join(','));
    // Exactly what the plan carries: the same value React and Angular are held to.
    expect(container.querySelector('[data-keys]')?.getAttribute('data-json')).toBe(
      JSON.stringify(first.nodes[0]!.attribution)
    );

    await rerender({ experience: second, config } as never);
    expect(text()).toBe(second.nodes[0]!.attribution!.keys.join(','));

    await rerender({ experience: cleared, config } as never);
    expect(text()).toBe('');
  });
});

describe('an unusable source map (client build)', () => {
  const good = minimalSourceMap();
  // A wrong version, a missing table, and a node whose chain is nonsense.
  const unusable = [
    { ...good, version: 99 },
    { ...good, layers: undefined },
    { ...good, nodes: { n: { layers: 'nope', scope: 0 } } },
  ];

  it.each(unusable.map((map, i) => [i, map] as const))(
    'still renders the component, with no attribution (case %i)',
    async (_i, map) => {
      const plan = await resolveExperience(payload, config, { sourceMap: map as never });

      const { container } = render(ClientExperienceRenderer, {
        props: { experience: plan, config } as never,
      });

      expect(container.querySelector('[data-keys]')).not.toBeNull();
      expect(container.querySelector('[data-keys]')?.textContent).toBe('');
      expect(container.querySelector('[data-keys]')?.getAttribute('data-json')).toBe('null');
      expect(plan.diagnostics).toEqual([]);
    }
  );
});

describe('getContentfulExperienceTemplate().attribution (client build)', () => {
  const templateNode = {
    id: 'tpl',
    experienceTemplate: {
      sys: {
        type: 'ResourceLink',
        linkType: 'Contentful:ExperienceTemplate',
        urn: 'crn:contentful:::experience:spaces/$self/environments/$self/experienceTemplates/page',
      },
    },
  } as ExperiencePayload['nodes'][number];
  const templateConfig: Config = {
    components: {},
    experienceTemplates: { page: AttributionTemplateProbe },
  };
  const templateMap = (experienceId: string) =>
    minimalSourceMap({
      experienceId,
      node: 'tpl',
      leaf: { kind: 'ExperienceTemplate', id: 'page' },
    });

  it('exposes the template node attribution and keeps one live instance when a plan reuses the node id', async () => {
    const payload: ExperiencePayload = { nodes: [templateNode] };
    const first = await resolveExperience(payload, templateConfig, {
      sourceMap: templateMap('exp-a'),
    });
    const second = await resolveExperience(payload, templateConfig, {
      sourceMap: templateMap('exp-b'),
    });

    const { container, rerender } = render(ClientExperienceRenderer, {
      props: { experience: first, config: templateConfig } as never,
    });
    const text = () => container.querySelector('[data-template-keys]')?.textContent?.trim();
    expect(text()).toBe(first.nodes[0]!.attribution!.keys.join(','));

    await rerender({ experience: second, config: templateConfig } as never);
    expect(text()).toBe(second.nodes[0]!.attribution!.keys.join(','));
  });
});
