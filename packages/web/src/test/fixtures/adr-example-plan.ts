import { resolveExperience } from '@contentful/experiences-sdk-core';
import type { ExperiencePayload, PortableRenderPlan } from '@contentful/experiences-sdk-core';

/**
 * The example plan of the tracking ADR: a `page` template whose `content` slot holds `Hero` and a
 * Fragment `promo`, which holds a `Banner`. The Banner's `actions` slot holds a Fragment `cta`,
 * which holds a `Button`. It resolves to nine references.
 */
const resourceLink = (kind: 'components' | 'experienceTemplates', id: string) => ({
  sys: {
    type: 'ResourceLink',
    linkType: kind === 'components' ? 'Contentful:Component' : 'Contentful:ExperienceTemplate',
    urn: `crn:contentful:::experience:spaces/$self/environments/$self/${kind}/${id}`,
  },
});

const node = (
  kind: 'components' | 'experienceTemplates',
  component: string,
  id: string,
  slots: Record<string, unknown[]> = {}
) => ({
  component: resourceLink(kind, component),
  id,
  contentProperties: [] as unknown[],
  designProperties: {},
  slots,
});

/** The source map's content properties bind an entry to a node, so its references report `entryIds`. */
const binds = (assembly: number) => [
  { type: 'dataAssembly', dataAssembly: assembly, bindings: { title: [] } },
];

const entry = (n: number) => ({ type: 'entry', entry: n, field: 'title', locale: 0 });

export const ADR_EXAMPLE_PAYLOAD = {
  sys: { type: 'Experience', id: 'landing' },
  nodes: [
    node('experienceTemplates', 'page', 'page-node', {
      content: [
        node('components', 'Hero', 'hero-node'),
        node('components', 'Banner', 'banner-node', {
          actions: [node('components', 'Button', 'button-node')],
        }),
      ],
    }),
  ],
  extensions: {
    sourceMap: {
      version: 1,
      variants: [{ type: 'personalization', id: 'default' }],
      spaces: [],
      environments: [],
      locales: [],
      entries: ['hero-entry', 'banner-entry', 'button-entry'].map((id) => ({
        space: 0,
        environment: 0,
        id,
      })),
      assets: [],
      layers: [
        { kind: 'Experience', id: 'landing', variants: [0] },
        { kind: 'ExperienceTemplate', id: 'page' },
        { kind: 'Slot', id: 'content' },
        { kind: 'Component', id: 'Hero' },
        { kind: 'ExperienceFragment', id: 'promo', variants: [0] },
        { kind: 'Component', id: 'Banner' },
        { kind: 'Slot', id: 'actions' },
        { kind: 'ExperienceFragment', id: 'cta', variants: [0] },
        { kind: 'Component', id: 'Button' },
      ],
      dataAssemblies: [0, 1, 2].map((n) => ({ return: entry(n) })),
      nodes: {
        'page-node': { layers: [1, 0] },
        'hero-node': { layers: [3, 2, 1, 0], contentProperties: binds(0) },
        'banner-node': { layers: [5, 4, 2, 1, 0], contentProperties: binds(1) },
        'button-node': { layers: [8, 7, 6, 5, 4, 2, 1, 0], contentProperties: binds(2) },
      },
    },
  },
} as unknown as ExperiencePayload;

export async function resolveAdrExamplePlan(): Promise<PortableRenderPlan> {
  const plan = await resolveExperience(ADR_EXAMPLE_PAYLOAD, { components: {} });
  if (!plan.attribution) throw new Error('the ADR example plan must resolve attribution');
  return plan;
}
