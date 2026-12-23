import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import {
  type ComponentNode,
  type ExperiencePayload,
  resolveExperience,
} from '@contentful/experiences-sdk-core';

import { ServerExperienceRendererComponent } from './server-experience-renderer.component.js';
import { minimalSourceMap } from './test-fixtures/source-map.js';
import { AttributionProbeFixture } from './test-fixtures/attribution-probe.fixture.js';
import { AttributionTemplateProbeFixture } from './test-fixtures/attribution-template-probe.fixture.js';
import type { Config } from './types.js';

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
const config: Config = { components: { probe: AttributionProbeFixture } };

const sourceMap = (experienceId: string) => minimalSourceMap({ experienceId });

describe('injectContentfulComponent().attribution', () => {
  it('exposes the node attribution and keeps one live instance when a plan reuses the node id', async () => {
    const first = await resolveExperience(payload, config, { sourceMap: sourceMap('exp-a') });
    const second = await resolveExperience(payload, config, { sourceMap: sourceMap('exp-b') });
    const cleared = await resolveExperience(payload, config);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ServerExperienceRendererComponent);
    fixture.componentRef.setInput('config', config);
    const text = () =>
      (fixture.nativeElement as HTMLElement).querySelector('[data-keys]')?.textContent?.trim();

    fixture.componentRef.setInput('experience', first);
    fixture.detectChanges();
    expect(text()).toBe(first.nodes[0]!.attribution!.keys.join(','));
    // Exactly what the plan carries: the same value React and Svelte are held to.
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[data-keys]')?.getAttribute('data-json')
    ).toBe(JSON.stringify(first.nodes[0]!.attribution));
    const element = (fixture.nativeElement as HTMLElement).querySelector('[data-keys]');

    fixture.componentRef.setInput('experience', second);
    fixture.detectChanges();
    expect(text()).toBe(second.nodes[0]!.attribution!.keys.join(','));
    // Same live instance: the id was reused, not re-created.
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-keys]')).toBe(element);

    fixture.componentRef.setInput('experience', cleared);
    fixture.detectChanges();
    expect(text()).toBe('');
  });
});

describe('injectContentfulExperienceTemplate().attribution', () => {
  const templateConfig: Config = {
    components: {},
    experienceTemplates: { page: AttributionTemplateProbeFixture },
  };
  const templatePayload = {
    nodes: [
      {
        id: 'tpl',
        experienceTemplate: {
          sys: {
            type: 'ResourceLink',
            linkType: 'Contentful:ExperienceTemplate',
            urn: 'crn:contentful:::experience:spaces/$self/environments/$self/experienceTemplates/page',
          },
        },
      },
    ],
  } as ExperiencePayload;
  const templateMap = (experienceId: string) =>
    minimalSourceMap({
      experienceId,
      node: 'tpl',
      leaf: { kind: 'ExperienceTemplate', id: 'page' },
    });

  it('exposes the template node attribution and keeps one live instance when a plan reuses the node id', async () => {
    const first = await resolveExperience(templatePayload, templateConfig, {
      sourceMap: templateMap('exp-a'),
    });
    const second = await resolveExperience(templatePayload, templateConfig, {
      sourceMap: templateMap('exp-b'),
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ServerExperienceRendererComponent);
    fixture.componentRef.setInput('config', templateConfig);
    const text = () =>
      (fixture.nativeElement as HTMLElement)
        .querySelector('[data-template-keys]')
        ?.textContent?.trim();

    fixture.componentRef.setInput('experience', first);
    fixture.detectChanges();
    expect(text()).toBe(first.nodes[0]!.attribution!.keys.join(','));

    fixture.componentRef.setInput('experience', second);
    fixture.detectChanges();
    expect(text()).toBe(second.nodes[0]!.attribution!.keys.join(','));
  });
});

describe('an unusable source map', () => {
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

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
      const fixture = TestBed.createComponent(ServerExperienceRendererComponent);
      fixture.componentRef.setInput('config', config);
      fixture.componentRef.setInput('experience', plan);
      fixture.detectChanges();

      const probe = (fixture.nativeElement as HTMLElement).querySelector('[data-keys]');
      expect(probe).not.toBeNull();
      expect(probe?.textContent?.trim()).toBe('');
      expect(probe?.getAttribute('data-json')).toBe('null');
      expect(plan.diagnostics).toEqual([]);
    }
  );
});
