import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PortableRenderPlan } from '@contentful/experiences-web';
import parse from 'html-react-parser';
import { ServerPresentations } from './ServerPresentations';

const outer = {
  key: 'outer',
  kind: 'Experience' as const,
  id: 'experience',
  entityId: 'experience',
  variantId: 'default',
};
const inner = {
  key: 'inner',
  kind: 'ExperienceFragment' as const,
  id: 'fragment',
  entityId: 'fragment',
  variantId: 'selected',
  parentExperienceId: 'experience',
  entryIds: ['entry'],
};
const fragment: PortableRenderPlan['nodes'][number] = {
  registration: { kind: 'component', id: 'codedComponent' },
  attribution: { keys: ['outer', 'inner'], roots: ['inner'], slots: {} },
  props: {
    content: {
      title: 'Server content',
      text: '<img src=x onerror="bad()"> & literal text',
      richText: { document: { nodeType: 'document', data: {}, content: [] } },
      style: { color: 'red', fontSize: 16 },
    },
    design: {},
    designRaw: {},
  },
  slots: {},
};
const plan: PortableRenderPlan = {
  nodes: [
    {
      ...fragment,
      registration: { kind: 'experienceTemplate', id: 'codedExperienceTemplate' },
      attribution: { keys: ['outer'], roots: [], slots: { slot: 'outer' } },
      props: {
        ...fragment.props,
        content: {
          ...fragment.props.content,
          title: 'Experience-only template',
          'data-kept': 'yes',
        },
      },
      slots: { slot: [fragment] },
    },
  ],
  attribution: { references: { outer, inner }, experience: 'outer' },
  diagnostics: [],
  metadata: { privateMarker: 'must-not-be-serialized' },
  debug: false,
};

function freeze(value: object) {
  for (const child of Object.values(value)) {
    if (child && typeof child === 'object') freeze(child);
  }
  Object.freeze(value);
}

test('preserves immutable server content and manual tracking policy through HTML adoption', (t) => {
  // Next preserves JSX; the standalone tsx runner uses React.createElement.
  const previousReact = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', { value: React, configurable: true });
  t.after(() => {
    if (previousReact) Object.defineProperty(globalThis, 'React', previousReact);
    else Reflect.deleteProperty(globalThis, 'React');
  });
  freeze(plan);
  const html = renderToStaticMarkup(
    ServerPresentations({
      all: [{ experienceId: 'experience', plan }],
      routeKey: '/',
      ids: ['experience'],
    })
  );
  const regions = html.split('data-ctfl-manual-views="true"');
  assert.equal(regions.length, 2);
  for (const kind of ['views', 'hovers', 'clicks']) {
    assert.ok(!regions[0]!.includes(`data-ctfl-track-${kind}="false"`));
    assert.equal(
      (regions[1]!.match(new RegExp(`data-ctfl-track-${kind}="false"`, 'g')) ?? []).length,
      4
    );
  }
  // The renderer wraps each reference: the plan once per presentation, and the Fragment around
  // the cards it owns. The Fragment wrapper, not the card, carries `data-ctfl-clickable`.
  const cards = html.match(/<article\b[^>]*>/g) ?? [];
  const planWrappers = html.match(/<div\b[^>]*data-ctfl-refs="outer"[^>]*>/g) ?? [];
  const fragmentWrappers = html.match(/<div\b[^>]*data-ctfl-refs="inner"[^>]*>/g) ?? [];
  const templates = html.match(/<section\b[^>]*data-kept="yes"[^>]*>/g) ?? [];
  assert.equal(cards.length, 3);
  assert.equal(planWrappers.length, 3);
  assert.equal(fragmentWrappers.length, 3);
  assert.equal(templates.length, 3);
  assert.ok(cards.every((card) => card.includes('style="color:red;font-size:16px"')));
  assert.ok(cards.every((card) => !card.includes('data-ctfl-clickable')));
  assert.ok(fragmentWrappers.every((wrapper) => wrapper.includes('data-ctfl-clickable="true"')));
  assert.ok(planWrappers.every((wrapper) => !wrapper.includes('data-ctfl-clickable')));
  // The server output carries the records once per plan, so the browser reads no other source.
  assert.ok(planWrappers.every((wrapper) => wrapper.includes('data-ctfl-attribution=')));
  assert.ok(fragmentWrappers.every((wrapper) => !wrapper.includes('data-ctfl-attribution=')));
  for (const text of ['Slot: slot', 'Experience-only template', 'Server content']) {
    assert.equal((html.match(new RegExp(text, 'g')) ?? []).length, 3);
  }
  assert.ok(!html.includes('must-not-be-serialized'));
  assert.ok(html.includes('&lt;img'));
  assert.ok(!html.includes('<img'));
  assert.equal(
    renderToStaticMarkup(React.createElement('div', null, parse(html))),
    `<div>${html}</div>`
  );
});
