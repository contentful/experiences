/** @vitest-environment jsdom */
/* global DOMParser */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PortableRenderPlan } from '@contentful/experiences-sdk-core';
import { ExperienceBoundary } from './experience-boundary';

const experience: PortableRenderPlan = {
  nodes: [],
  metadata: {},
  debug: false,
  diagnostics: [],
  attribution: {
    identity: 'home',
    experience: 'root',
    references: {
      root: { key: 'root', kind: 'Experience', id: 'home', entityId: 'home', variantId: 'v' },
    },
  },
};

function parse(html: string): Element {
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body;
}

describe('ExperienceBoundary (the plan wrapper)', () => {
  it('renders its children under one container that carries the identity-only marker', () => {
    const body = parse(
      renderToString(
        <ExperienceBoundary experience={experience} tracking={{}} enabled>
          <article>content</article>
        </ExperienceBoundary>
      )
    );
    const boundary = body.firstElementChild!;
    expect(boundary.tagName).toBe('DIV');
    expect(boundary.getAttribute('style')).toBe('display:contents');
    expect(boundary.getAttribute('data-ctfl-refs')).toBe('root');
    // The blob never carries the records; the records are written separately.
    expect(JSON.parse(boundary.getAttribute('data-ctfl-attribution')!)).toEqual({
      identity: 'home',
      references: {},
    });
    expect(boundary.children).toHaveLength(1);
    expect(boundary.firstElementChild?.tagName).toBe('ARTICLE');
  });

  it('makes repeated plans distinct DOM boundaries', () => {
    const body = parse(
      renderToString(
        <>
          <ExperienceBoundary experience={experience} tracking={{}} enabled>
            <article />
          </ExperienceBoundary>
          <ExperienceBoundary experience={experience} tracking={{}} enabled>
            <article />
          </ExperienceBoundary>
        </>
      )
    );
    const boundaries = body.querySelectorAll('[data-ctfl-attribution]');
    expect(boundaries).toHaveLength(2);
    expect(boundaries[0]).not.toBe(boundaries[1]);
  });

  it('keeps a nested plan that lacks attribution a boundary of its own, with an empty marker', () => {
    const body = parse(
      renderToString(
        <ExperienceBoundary experience={experience} tracking={{}} enabled>
          <ExperienceBoundary
            experience={{ ...experience, attribution: undefined }}
            tracking={{}}
            enabled
          >
            <article />
          </ExperienceBoundary>
        </ExperienceBoundary>
      )
    );
    const inner = body.querySelectorAll('[data-ctfl-attribution]')[1]!;
    expect(JSON.parse(inner.getAttribute('data-ctfl-attribution')!)).toEqual({ references: {} });
    expect(inner.hasAttribute('data-ctfl-refs')).toBe(false);
  });

  it('merges the wrapper options and keeps the SDK attributes', () => {
    const body = parse(
      renderToString(
        <ExperienceBoundary
          experience={experience}
          tracking={{}}
          enabled
          wrapper={
            {
              as: 'section',
              id: 'plan',
              style: { color: 'red' },
              'data-ctfl-refs': 'x',
            } as never
          }
        >
          <article />
        </ExperienceBoundary>
      )
    );
    const boundary = body.firstElementChild!;
    expect(boundary.tagName).toBe('SECTION');
    expect(boundary.id).toBe('plan');
    expect(boundary.getAttribute('style')).toBe('display:contents;color:red');
    expect(boundary.getAttribute('data-ctfl-refs')).toBe('root');
  });

  it('renders only its children for wrapper={false} or when instrumentation is off', () => {
    for (const props of [{ wrapper: false as const, enabled: true }, { enabled: false }]) {
      const body = parse(
        renderToString(
          <ExperienceBoundary experience={experience} tracking={{}} {...props}>
            <article />
          </ExperienceBoundary>
        )
      );
      expect(body.innerHTML).toBe('<article></article>');
    }
  });
});
