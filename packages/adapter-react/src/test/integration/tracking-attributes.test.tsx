import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { resolveExperience } from '@contentful/experiences-sdk-core';

import { resolveExperienceTrackingAttributes, ServerExperienceRenderer } from '../../index';
import type { Config } from '../../registry/types';

const sourceMap = {
  version: 1,
  variants: [{ type: 'personalization', id: 'default' }],
  spaces: [],
  environments: [],
  locales: [],
  entries: [],
  assets: [],
  layers: [
    { kind: 'Experience', id: 'exp-a', variants: [0] },
    { kind: 'Component', id: 'box' },
  ],
  dataAssemblies: [],
  nodes: { n: { layers: [1, 0], scope: 0, contentProperties: [] } },
};

describe('reference attributes on a rendered component', () => {
  it('carries the keys a node roots on its wrapper, with no component changes', async () => {
    const Box = () => <section />;
    const config: Config = { components: { box: Box } };
    const plan = await resolveExperience(
      {
        nodes: [
          {
            id: 'n',
            component: {
              sys: {
                type: 'ResourceLink',
                linkType: 'Contentful:Component',
                urn: 'crn:contentful:::experience:spaces/$self/environments/$self/components/box',
              },
            },
          },
        ],
      },
      config,
      { sourceMap }
    );

    const html = renderToStaticMarkup(
      <ServerExperienceRenderer experience={plan} config={config} />
    );

    const roots = plan.nodes[0]!.attribution!.roots;
    const expected = resolveExperienceTrackingAttributes(plan.nodes[0]!.attribution)[
      'data-ctfl-refs'
    ];
    expect(expected).toBe(roots.join(' '));
    expect(html).toContain(`<div style="display:contents" data-ctfl-refs="${roots[0]}"><section>`);
    // Component roots carry nothing themselves.
    expect(html).toContain('<section></section>');
  });
});
