import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { resolveExperience } from '@contentful/experiences-sdk-core';

import { INSTRUMENTATION, type InstrumentationManifest } from './instrumentation/manifest.js';
import { ServerExperienceRenderer, type ContentfulInspectionAttributes } from './index.js';
import { minimalSourceMap } from './test-fixtures/source-map.js';
import type { Config } from './types.js';

describe('ServerExperienceRenderer with a build-instrumented registration', () => {
  it('uses the runtime node ID and classifies direct props by their winning source', async () => {
    // The Next.js loader puts these spreads on the component's existing elements.
    function Hero({
      title,
      actions,
      subtitle,
      contentfulHtmlAttributes: attributes,
    }: {
      title?: ReactNode;
      actions?: ReactNode;
      subtitle?: ReactNode;
      contentfulHtmlAttributes?: ContentfulInspectionAttributes;
    }) {
      return (
        <section {...attributes?.root}>
          <h1 {...attributes?.props?.title}>{title}</h1>
          <nav {...attributes?.props?.actions}>{actions}</nav>
          <p {...attributes?.props?.subtitle}>{subtitle}</p>
        </section>
      );
    }
    const config: Config = {
      components: {
        hero: { component: Hero, resolveData: () => ({ subtitle: 'Derived subtitle' }) },
      },
    };
    Object.assign(config, {
      [INSTRUMENTATION]: {
        registrations: [{ kind: 'component', id: 'hero', props: ['title', 'actions', 'subtitle'] }],
      } satisfies InstrumentationManifest,
    });
    const sourceMap = minimalSourceMap({
      node: 'instance-42',
      leaf: { kind: 'Component', id: 'hero' },
    });
    const component = {
      sys: {
        type: 'ResourceLink',
        linkType: 'Contentful:Component',
        urn: 'urn/components/hero',
      },
    } as const;
    const plan = await resolveExperience(
      {
        nodes: [
          {
            id: 'instance-42',
            component,
            contentProperties: {
              title: 'Mapped title',
              actions: 'Overridden actions',
              subtitle: 'Overridden subtitle',
            },
            slots: { actions: [] },
          },
          { id: 'unmapped', component, contentProperties: { title: 'Unmapped title' } },
        ],
      },
      config,
      { sourceMap }
    );

    const html = renderToStaticMarkup(
      <ServerExperienceRenderer experience={plan} config={config} />
    );

    expect(html).toContain('<section data-contentful-node-id="instance-42">');
    expect(html).not.toContain('data-ctfl-scopes');
    expect(html).toContain('<h1 data-contentful-content-property="title">Mapped title</h1>');
    expect(html).toContain('<nav data-contentful-slot="actions"></nav>');
    expect(html).toContain('<p>Derived subtitle</p>');
    expect(html).toContain('<section><h1>Unmapped title</h1>');
  });

  it('keeps contentfulHtmlAttributes explicitly supplied through resolveData', async () => {
    function Manual({
      contentfulHtmlAttributes,
    }: {
      contentfulHtmlAttributes?: ContentfulInspectionAttributes;
    }) {
      return <article {...contentfulHtmlAttributes?.root}>Manual placement</article>;
    }
    const config: Config = {
      components: {
        manual: {
          component: Manual,
          resolveData: () => ({
            contentfulHtmlAttributes: { root: { 'data-contentful-node-id': 'authored' } },
          }),
        },
      },
    };
    Object.assign(config, {
      [INSTRUMENTATION]: {
        registrations: [{ kind: 'component', id: 'manual', props: 'manual' }],
      } satisfies InstrumentationManifest,
    });
    const plan = await resolveExperience(
      {
        nodes: [
          {
            id: 'generated',
            component: {
              sys: {
                type: 'ResourceLink',
                linkType: 'Contentful:Component',
                urn: 'urn/components/manual',
              },
            },
          },
        ],
      },
      config,
      {
        sourceMap: minimalSourceMap({
          node: 'generated',
          leaf: { kind: 'Component', id: 'manual' },
        }),
      }
    );

    const html = renderToStaticMarkup(
      <ServerExperienceRenderer experience={plan} config={config} />
    );
    expect(html).toBe('<article data-contentful-node-id="authored">Manual placement</article>');
  });
});
