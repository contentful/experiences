// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PortableRenderPlan } from '@contentful/experiences-node';
import { ExperienceRenderer } from '@contentful/experiences-react/client';
import { ServerExperienceRenderer, type Config } from '@contentful/experiences-react/server';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type References = NonNullable<PortableRenderPlan['attribution']>['references'];
const references: References = {
  experience: {
    key: 'experience',
    kind: 'Experience',
    id: 'home',
    entityId: 'home',
    variantId: 'v',
  },
  'slot-1': { key: 'slot-1', kind: 'Slot', id: 'content' },
  'component-1': { key: 'component-1', kind: 'Component', id: 'hero', nodeId: 'h' },
  'component-2': { key: 'component-2', kind: 'Component', id: 'card', nodeId: 'c' },
};

function node(id: string, nodeId: string, roots: string[], slots = {}, slotKeys = {}) {
  return {
    nodeId,
    registration: { kind: 'component' as const, id },
    props: { content: {}, design: {}, designRaw: {} },
    slots,
    attribution: { keys: roots, roots, slots: slotKeys },
  };
}

const plan: PortableRenderPlan = {
  experienceId: 'home',
  nodes: [
    node(
      'hero',
      'h',
      ['component-1'],
      { content: [node('card', 'c', ['slot-1', 'component-2'])] },
      {
        content: 'slot-1',
      }
    ),
  ],
  metadata: {},
  debug: false,
  diagnostics: [],
  attribution: { references, experience: 'experience', identity: 'home:v' },
};

const config: Config = {
  components: {
    hero: ({ content }: { content?: ReactNode }) => <section>{content}</section>,
    card: () => <article />,
  },
};

type Case = [string, Record<string, unknown>];
const cases: Case[] = [
  ['default wrappers', {}],
  ['no plan wrapper', { wrapper: false }],
  ['unwrapped slots and components', { scope: { wrapper: false }, component: { wrapper: false } }],
  [
    'consumer element carrying the plan',
    {
      wrapper: false,
      children: (content: ReactNode, { trackingAttributes }: { trackingAttributes: object }) => (
        <main {...trackingAttributes}>{content}</main>
      ),
    },
  ],
  [
    'styled wrappers',
    { wrapper: { className: 'plan', 'data-host': 'x' }, scope: { clickable: true } },
  ],
];

describe('server and client renderers emit the same markup', () => {
  it.each(cases)('%s', (_name, props) => {
    const server = renderToString(
      <ServerExperienceRenderer experience={plan} config={config} {...props} />
    );
    const client = renderToString(
      <ExperienceRenderer experience={plan} config={config} {...props} />
    );
    expect(server).toBe(client);
    expect(server).toContain('data-ctfl-refs');
  });

  it('embeds the whole attribution for a Server Component, the only other difference', () => {
    const html = renderToString(
      <ServerExperienceRenderer experience={plan} config={config} embedRecords />
    );
    const container = document.createElement('div');
    container.innerHTML = html;
    const blob = container
      .querySelector('[data-ctfl-attribution]')!
      .getAttribute('data-ctfl-attribution')!;
    expect(JSON.parse(blob)).toEqual({ identity: 'home:v', references });
    // Identity-only elsewhere: the same markup minus the blob.
    const identityOnly = renderToString(
      <ServerExperienceRenderer experience={plan} config={config} />
    );
    const strip = (value: string) => value.replace(/ data-ctfl-attribution="[^"]*"/g, '');
    expect(strip(html)).toBe(strip(identityOnly));
    expect(html.length).toBeGreaterThan(identityOnly.length);
  });
});

describe('hydration', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(cases)('hydrates server markup without a mismatch: %s', async (_name, props) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const container = document.createElement('div');
    container.innerHTML = renderToString(
      <ServerExperienceRenderer experience={plan} config={config} {...props} />
    );
    const before = container.innerHTML;
    await act(async () => {
      hydrateRoot(container, <ExperienceRenderer experience={plan} config={config} {...props} />);
    });
    expect(error).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe(before);
  });
});
