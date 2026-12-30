/** @vitest-environment jsdom */
/* global DOMParser */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

import type { PortableRenderPlan } from '@contentful/experiences-sdk-core';

import type { Config } from '../registry/types';
import { adrPlan, makeNode, makePlan, records } from '../test/reference-plan';
import type { ScopeContext } from '../tracking/reference-wrapper-types';
import { ServerExperienceRenderer, type ServerExperienceRendererProps } from './server-renderer';

const Page = ({ content }: { content?: ReactNode }) => <main className="page">{content}</main>;
const Hero = () => <section className="hero" />;
const Banner = ({ actions }: { actions?: ReactNode }) => (
  <aside className="banner">{actions}</aside>
);
const Button = () => <button className="cta" />;

const baseConfig: Config = {
  experienceTemplates: { page: Page },
  components: { hero: Hero, banner: Banner, button: Button },
};

function render(
  plan: PortableRenderPlan,
  props: Partial<ServerExperienceRendererProps> = {},
  config: Config = baseConfig
): Document {
  const html = renderToStaticMarkup(
    <ServerExperienceRenderer experience={plan} config={config} {...props} />
  );
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
}

/** The `data-ctfl-refs` of every wrapper from the outermost down to (excluding) the element. */
function chain(element: Element): string[] {
  const refs: string[] = [];
  for (let node = element.parentElement; node; node = node.parentElement) {
    const value = node.getAttribute('data-ctfl-refs');
    if (value) refs.unshift(value);
  }
  return refs;
}

const wrappers = (doc: Document) => Array.from(doc.querySelectorAll('[data-ctfl-refs]'));

describe('reference wrappers', () => {
  it('wraps every reference with its own wrapper, without any component changes (ADR option 1)', () => {
    const doc = render(adrPlan());

    expect(wrappers(doc)).toHaveLength(9);
    expect(chain(doc.querySelector('button')!)).toEqual([
      'experience',
      'template-1',
      'slot-1',
      'fragment-1',
      'component-2',
      'slot-2',
      'fragment-2',
      'component-3',
    ]);
    expect(chain(doc.querySelector('section')!)).toEqual([
      'experience',
      'template-1',
      'slot-1',
      'component-1',
    ]);
    for (const wrapper of wrappers(doc)) {
      expect(wrapper.tagName).toBe('DIV');
      expect(wrapper.getAttribute('style')).toBe('display:contents');
      expect(wrapper.getAttribute('data-ctfl-refs')!.split(' ')).toHaveLength(1);
    }
  });

  it('marks the plan wrapper as the container with the identity and records blob', () => {
    const adr = adrPlan();
    const doc = render(adr);
    const plan = doc.querySelector('[data-ctfl-attribution]')!;

    expect(plan.getAttribute('data-ctfl-refs')).toBe('experience');
    expect(JSON.parse(plan.getAttribute('data-ctfl-attribution')!)).toEqual({
      identity: 'plan-id',
      references: adr.attribution!.references,
    });
    expect(doc.querySelectorAll('[data-ctfl-attribution]')).toHaveLength(1);
  });

  it('embeds the records in the plan wrapper blob', () => {
    const plan = adrPlan();
    const doc = render(plan);
    const blob = JSON.parse(
      doc.querySelector('[data-ctfl-attribution]')!.getAttribute('data-ctfl-attribution')!
    );
    expect(blob).toEqual({ identity: 'plan-id', references: plan.attribution!.references });
    expect(Object.keys(blob.references)).toHaveLength(Object.keys(records).length);
  });

  it('embeds the records in the trackingAttributes of an integrator-drawn plan element', () => {
    const plan = adrPlan();
    let seen: object = {};
    render(plan, {
      wrapper: false,
      children: (content, { trackingAttributes }) => {
        seen = trackingAttributes;
        return content;
      },
    });
    expect(JSON.parse(String((seen as Record<string, unknown>)['data-ctfl-attribution']))).toEqual({
      identity: 'plan-id',
      references: plan.attribution!.references,
    });
  });

  it('marks an identity-less plan with a blob that has no identity', () => {
    const plan = makePlan([makeNode('hero', 'h', ['component-1'])], { identity: null });
    const doc = render(plan);
    const blob = doc
      .querySelector('[data-ctfl-attribution]')!
      .getAttribute('data-ctfl-attribution');

    expect(JSON.parse(blob!)).toEqual({ references: plan.attribution!.references });
  });

  describe('wrapper (the plan wrapper)', () => {
    it('renders no plan wrapper and no marker for false, and keeps every other wrapper', () => {
      const doc = render(adrPlan(), { wrapper: false });

      expect(doc.querySelector('[data-ctfl-attribution]')).toBeNull();
      expect(wrappers(doc)).toHaveLength(8);
    });

    it('applies as, className, id, aria-*, data-* and merges style after display: contents', () => {
      const doc = render(adrPlan(), {
        wrapper: {
          as: 'section',
          className: 'frame',
          id: 'plan',
          style: { color: 'red' },
          'aria-label': 'content',
          'data-testid': 'plan',
        },
      });
      const plan = doc.querySelector('[data-ctfl-attribution]')!;

      expect(plan.tagName).toBe('SECTION');
      expect(plan.className).toBe('frame');
      expect(plan.id).toBe('plan');
      expect(plan.getAttribute('aria-label')).toBe('content');
      expect(plan.getAttribute('data-testid')).toBe('plan');
      expect(plan.getAttribute('style')).toBe('display:contents;color:red');
    });

    it('lets style override display, and never changes displayContents based on as', () => {
      const overridden = render(adrPlan(), { wrapper: { style: { display: 'block' } } });
      expect(overridden.querySelector('[data-ctfl-attribution]')!.getAttribute('style')).toBe(
        'display:block'
      );

      const noContents = render(adrPlan(), { wrapper: { as: 'ul', displayContents: false } });
      expect(noContents.querySelector('[data-ctfl-attribution]')!.hasAttribute('style')).toBe(
        false
      );
      const ul = render(adrPlan(), { wrapper: { as: 'ul' } });
      expect(ul.querySelector('[data-ctfl-attribution]')!.getAttribute('style')).toBe(
        'display:contents'
      );
    });

    it('reserves data-ctfl-*: the SDK values win', () => {
      const doc = render(adrPlan(), {
        wrapper: {
          'data-ctfl-refs': 'evil',
          'data-ctfl-attribution': 'evil',
          'data-ctfl-extra': 'x',
        } as never,
      });
      const plan = doc.querySelector('[data-ctfl-attribution]')!;

      expect(plan.getAttribute('data-ctfl-refs')).toBe('experience');
      expect(plan.getAttribute('data-ctfl-attribution')).not.toBe('evil');
      expect(plan.hasAttribute('data-ctfl-extra')).toBe(false);
    });

    it('hands a component `as` its reference and the SDK attributes', () => {
      const Frame = vi.fn(({ children, reference, ...props }: Record<string, unknown>) => (
        <section data-kind={(reference as { kind: string }).kind} {...props}>
          {children as ReactNode}
        </section>
      ));
      const doc = render(adrPlan(), { wrapper: { as: Frame } });
      const plan = doc.querySelector('[data-ctfl-attribution]')!;

      expect(plan.tagName).toBe('SECTION');
      expect(plan.getAttribute('data-kind')).toBe('Experience');
      expect(plan.getAttribute('data-ctfl-refs')).toBe('experience');
    });

    it('does not configure fragments, slots or components', () => {
      const doc = render(adrPlan(), { wrapper: { as: 'section', className: 'only-plan' } });

      expect(doc.querySelectorAll('.only-plan')).toHaveLength(1);
    });
  });

  describe('scope', () => {
    it('applies an object to every scope reference, and not to components or the plan', () => {
      const doc = render(adrPlan(), { scope: { wrapper: { as: 'span', className: 'scoped' } } });
      const scoped = Array.from(doc.querySelectorAll('.scoped')).map((el) =>
        el.getAttribute('data-ctfl-refs')
      );

      expect(scoped).toEqual(['slot-1', 'fragment-1', 'slot-2', 'fragment-2']);
      expect(doc.querySelector('[data-ctfl-attribution]')!.tagName).toBe('DIV');
    });

    it('calls a function once per run with the reference, the parent and the slot', () => {
      const calls: ScopeContext[] = [];
      render(adrPlan(), {
        scope(context) {
          calls.push(context);
          return {};
        },
      });

      expect(calls.map((call) => call.reference.key)).toEqual([
        'slot-1',
        'fragment-1',
        'slot-2',
        'fragment-2',
      ]);
      expect(calls[0]).toMatchObject({
        parent: { kind: 'experienceTemplate', id: 'page' },
        slot: 'content',
      });
      // A nested run keeps the owning node's parent and slot.
      expect(calls[1]).toMatchObject({
        parent: { kind: 'experienceTemplate', id: 'page' },
        slot: 'content',
      });
      expect(calls[2]).toMatchObject({
        parent: { kind: 'component', id: 'banner' },
        slot: 'actions',
      });
      expect(calls[3]).toMatchObject({
        parent: { kind: 'component', id: 'banner' },
        slot: 'actions',
      });
    });

    it('leaves parent and slot undefined for top-level runs', () => {
      const calls: ScopeContext[] = [];
      const nodes = [
        makeNode('hero', 'h', ['fragment-1', 'component-1']),
        makeNode('hero', 'h2', ['fragment-1', 'component-1']),
      ];
      render(makePlan(nodes), {
        scope(context) {
          calls.push(context);
          return {};
        },
      });

      expect(calls).toHaveLength(1);
      expect(calls[0]!.parent).toBeUndefined();
      expect(calls[0]!.slot).toBeUndefined();
    });

    it('removes one wrapper with wrapper: false', () => {
      const doc = render(adrPlan(), {
        scope: (context) => (context.reference.kind === 'Slot' ? { wrapper: false } : {}),
      });

      expect(wrappers(doc).map((el) => el.getAttribute('data-ctfl-refs'))).not.toContain('slot-1');
      expect(wrappers(doc).map((el) => el.getAttribute('data-ctfl-refs'))).toContain('fragment-1');
    });

    it('wraps a composed template or component run that has no node', () => {
      const references = {
        ...records,
        composed: { key: 'composed', kind: 'Component', id: 'composed' },
      } as const;
      const doc = render(
        makePlan([makeNode('hero', 'h', ['composed', 'component-1'])], { references })
      );

      expect(chain(doc.querySelector('section')!)).toEqual([
        'experience',
        'composed',
        'component-1',
      ]);
    });

    it('wraps a nested Experience once, with its own reference', () => {
      const references = {
        ...records,
        nested: {
          key: 'nested',
          kind: 'Experience',
          id: 'inner',
          entityId: 'inner',
          variantId: 'v',
        },
      } as const;
      const doc = render(
        makePlan([makeNode('hero', 'h', ['nested', 'component-1'])], { references })
      );

      expect(chain(doc.querySelector('section')!)).toEqual(['experience', 'nested', 'component-1']);
      expect(doc.querySelectorAll('[data-ctfl-attribution]')).toHaveLength(1);
    });

    it('wraps nothing for an empty slot and does not call scope for it', () => {
      const scope = vi.fn(() => ({}));
      const page = makeNode(
        'page',
        't',
        ['template-1'],
        { content: [] },
        { content: 'slot-1' },
        'experienceTemplate'
      );
      const doc = render(makePlan([page]), { scope });

      expect(scope).not.toHaveBeenCalled();
      expect(wrappers(doc).map((el) => el.getAttribute('data-ctfl-refs'))).toEqual([
        'experience',
        'template-1',
      ]);
    });
  });

  describe('component', () => {
    it('configures node-backed references through an object', () => {
      const doc = render(adrPlan(), { component: { wrapper: { as: 'span', className: 'node' } } });

      expect(
        Array.from(doc.querySelectorAll('.node')).map((el) => el.getAttribute('data-ctfl-refs'))
      ).toEqual(['template-1', 'component-1', 'component-2', 'component-3']);
    });

    it('calls a function with the registration, the parent and the slot', () => {
      const calls: unknown[] = [];
      render(adrPlan(), {
        component(context) {
          calls.push(context);
          return {};
        },
      });

      expect(calls).toEqual([
        { registration: { kind: 'experienceTemplate', id: 'page' } },
        {
          registration: { kind: 'component', id: 'hero' },
          parent: { kind: 'experienceTemplate', id: 'page' },
          slot: 'content',
        },
        {
          registration: { kind: 'component', id: 'banner' },
          parent: { kind: 'experienceTemplate', id: 'page' },
          slot: 'content',
        },
        {
          registration: { kind: 'component', id: 'button' },
          parent: { kind: 'component', id: 'banner' },
          slot: 'actions',
        },
      ]);
    });

    it('follows precedence: function result, then registration, then default', () => {
      const config: Config = {
        experienceTemplates: { page: Page },
        components: {
          hero: { component: Hero, wrapper: { as: 'span', className: 'registered' } },
          banner: { component: Banner, wrapper: { as: 'span', className: 'registered' } },
          button: Button,
        },
      };
      const doc = render(
        adrPlan(),
        {
          component: (context) =>
            context.registration.id === 'banner' ? { wrapper: { className: 'function' } } : {},
        },
        config
      );
      const byKey = (key: string) => doc.querySelector(`[data-ctfl-refs="${key}"]`)!;

      // The registration's default applies when the result sets nothing.
      expect(byKey('component-1').className).toBe('registered');
      expect(byKey('component-1').tagName).toBe('SPAN');
      // The result replaces the registration's wrapper whole, with no field merge.
      expect(byKey('component-2').className).toBe('function');
      expect(byKey('component-2').tagName).toBe('DIV');
      expect(byKey('component-3').tagName).toBe('DIV');
    });

    it('lets an object replace the registration wrapper whole', () => {
      const config: Config = {
        components: { hero: { component: Hero, wrapper: { as: 'span', className: 'registered' } } },
      };
      const doc = render(
        makePlan([makeNode('hero', 'h', ['component-1'])]),
        { component: { wrapper: { id: 'object' } } },
        config
      );
      const wrapper = doc.querySelector('[data-ctfl-refs="component-1"]')!;

      expect(wrapper.tagName).toBe('DIV');
      expect(wrapper.id).toBe('object');
      expect(wrapper.className).toBe('');
    });

    it('removes a component wrapper with false, from the result or the registration', () => {
      const config: Config = {
        components: { hero: { component: Hero, wrapper: false }, banner: Banner, button: Button },
      };
      const doc = render(adrPlan(), {}, { ...config, experienceTemplates: { page: Page } });

      expect(wrappers(doc).map((el) => el.getAttribute('data-ctfl-refs'))).not.toContain(
        'component-1'
      );
    });

    it('does not apply to scope references', () => {
      const doc = render(adrPlan(), { component: { wrapper: { className: 'node' } } });

      expect(doc.querySelector('[data-ctfl-refs="slot-1"]')!.className).toBe('');
    });
  });

  describe('slot opt-out', () => {
    const optOut: Config = {
      experienceTemplates: {
        page: { component: Page, slots: { content: { scope: { wrapper: false } } } },
      },
      components: { hero: Hero, banner: Banner, button: Button },
    };

    it('turns off the slot wrapper and the Fragment wrappers inside it', () => {
      const doc = render(adrPlan(), {}, optOut);
      const keys = wrappers(doc).map((el) => el.getAttribute('data-ctfl-refs'));

      expect(keys).not.toContain('slot-1');
      expect(keys).not.toContain('fragment-1');
      // It does not cross the node boundary, and components keep their wrappers.
      expect(keys).toEqual(
        expect.arrayContaining([
          'slot-2',
          'fragment-2',
          'component-1',
          'component-2',
          'component-3',
        ])
      );
    });

    it('does not call scope for the opted-out runs', () => {
      const keys: string[] = [];
      render(
        adrPlan(),
        {
          scope(context) {
            keys.push(context.reference.key);
            return {};
          },
        },
        optOut
      );

      expect(keys).toEqual(['slot-2', 'fragment-2']);
    });
  });

  describe('independence', () => {
    it('keeps wrapper, scope and component independent of one another', () => {
      const doc = render(adrPlan(), {
        wrapper: { className: 'p' },
        scope: { wrapper: { className: 's' } },
        component: { wrapper: { className: 'c' } },
      });
      const classOf = (key: string) => doc.querySelector(`[data-ctfl-refs="${key}"]`)!.className;

      expect(classOf('experience')).toBe('p');
      expect(classOf('slot-1')).toBe('s');
      expect(classOf('fragment-2')).toBe('s');
      expect(classOf('template-1')).toBe('c');
      expect(classOf('component-3')).toBe('c');
    });
  });

  describe('tracking props', () => {
    it('stamps the plan wrapper and defaults Fragments, but not slots or components', () => {
      const doc = render(adrPlan(), { clickable: true, trackClicks: false, trackViews: false });
      const attrs = (key: string) => doc.querySelector(`[data-ctfl-refs="${key}"]`)!;

      for (const key of ['experience', 'fragment-1', 'fragment-2']) {
        expect(attrs(key).getAttribute('data-ctfl-clickable')).toBe('true');
        expect(attrs(key).getAttribute('data-ctfl-track-clicks')).toBe('false');
        expect(attrs(key).getAttribute('data-ctfl-track-views')).toBe('false');
      }
      for (const key of ['slot-1', 'slot-2', 'template-1', 'component-1', 'component-3']) {
        expect(attrs(key).hasAttribute('data-ctfl-clickable')).toBe(false);
        expect(attrs(key).hasAttribute('data-ctfl-track-views')).toBe(false);
      }
    });

    it('lets a scope result override one Fragment', () => {
      const doc = render(adrPlan(), {
        trackViews: false,
        scope: (context) => (context.reference.key === 'fragment-2' ? { trackViews: true } : {}),
      });
      const views = (key: string) =>
        doc.querySelector(`[data-ctfl-refs="${key}"]`)!.getAttribute('data-ctfl-track-views');

      expect(views('fragment-1')).toBe('false');
      expect(views('fragment-2')).toBe('true');
    });
  });

  describe('instrumentation switch', () => {
    const wrapperless = (doc: Document) => doc.body.innerHTML;

    it('renders no wrappers and no markers when instrumentation is off', () => {
      const doc = render(adrPlan(), { experiences: { config: { disableInstrumentation: true } } });

      expect(doc.querySelector('[data-ctfl-refs], [data-ctfl-attribution], [style]')).toBeNull();
      expect(doc.querySelector('main.page > section.hero')).not.toBeNull();
    });

    it('leaves the markup unchanged when only optimization is off', () => {
      const on = render(adrPlan());
      const optimizationOff = render(adrPlan(), {
        experiences: { config: { disableOptimization: true } } as never,
      });

      expect(wrapperless(optimizationOff)).toBe(wrapperless(on));
    });

    it('is a deterministic function of plan, configuration and props', () => {
      expect(wrapperless(render(adrPlan()))).toBe(wrapperless(render(adrPlan())));
    });
  });

  describe('parent elements that cannot hold a div', () => {
    const Table = ({ rows }: { rows?: ReactNode }) => (
      <table>
        <tbody>{rows}</tbody>
      </table>
    );
    const Row = () => (
      <tr>
        <td>cell</td>
      </tr>
    );
    const config: Config = { components: { table: Table, row: Row } };
    const plan = () =>
      makePlan([
        makeNode(
          'table',
          'b',
          ['component-2'],
          { rows: [makeNode('row', 'h', ['slot-1', 'component-1'])] },
          { rows: 'slot-1' }
        ),
      ]);

    it('moves the default div out of the table, which is why the opt-out exists', () => {
      const doc = render(plan(), {}, config);

      expect(doc.querySelector('table [data-ctfl-refs]')).toBeNull();
      expect(doc.querySelector('[data-ctfl-refs="component-2"]')).not.toBeNull();
    });

    it('keeps tbody > tr with the documented opt-out', () => {
      const doc = render(
        plan(),
        {
          scope: (context) => (context.parent?.id === 'table' ? { wrapper: false } : {}),
          component: (context) => (context.parent?.id === 'table' ? { wrapper: false } : {}),
        },
        config
      );

      expect(doc.querySelector('tbody > tr')).not.toBeNull();
      expect(doc.querySelector('table [data-ctfl-refs]')).toBeNull();
    });

    it('lets a wrapper use a valid element for the parent', () => {
      const doc = render(
        plan(),
        {
          scope: (context) => (context.parent?.id === 'table' ? { wrapper: { as: 'tr' } } : {}),
        },
        config
      );

      expect(doc.querySelector('tbody')).not.toBeNull();
    });
  });
});
