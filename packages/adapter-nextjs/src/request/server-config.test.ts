import { expect, it } from 'vitest';
import { serializeRequestResult } from './server-config.js';

it.each([
  { redirect: { path: '/target' } },
  { notFound: true as const },
  { contentError: 'Preview Session content unavailable.' },
])(
  'retains payload identity and projects routing/content outcomes without raw errors: %j',
  (outcome) => {
    const projected = serializeRequestResult({
      requestId: 'request',
      routeKey: '/source?q=1',
      experience: { destinationId: 'site', path: '/source' },
      ...outcome,
      error: new Error('private'),
    });
    expect(projected).toEqual({
      requestId: 'request',
      routeKey: '/source?q=1',
      experience: { destinationId: 'site', path: '/source' },
      ...outcome,
    });
  }
);

const base = {
  experienceId: 'home',
  requestId: 'request',
  routeKey: '/page',
  experience: { experienceId: 'home' },
};
const fullPlan = {
  experienceId: 'home',
  nodes: [],
  diagnostics: [new Error('private')],
  deliveryDiagnostics: [{ fieldPath: 'secret', message: 'private' }],
  metadata: { public: 1, private: 2 },
  debug: false,
  sourceMap: { version: 1 },
  attribution: {
    references: {
      root: { key: 'root', kind: 'Experience', id: 'home', entityId: 'home', variantId: 'default' },
    },
    experience: 'root',
    identity: 'home:default',
  },
} as never;
const scope = { spaceId: 'space', environmentId: 'master' };

it('carries the browser plan on the handoff and never as a sibling', () => {
  const projected = serializeRequestResult(
    { ...base, plan: fullPlan, handoff: { ...scope, cache: { scope: 'private-request' } } },
    { metadataKeys: ['public'] }
  );
  expect(projected).not.toHaveProperty('plan');
  expect(projected.handoff?.plan).toEqual({
    experienceId: 'home',
    nodes: [],
    diagnostics: [],
    metadata: { public: 1 },
    debug: false,
    attribution: (fullPlan as { attribution: unknown }).attribution,
  });
});

it('replaces a handoff plan projected without the allowlist', () => {
  const projected = serializeRequestResult(
    {
      ...base,
      plan: fullPlan,
      handoff: {
        ...scope,
        cache: { scope: 'private-request' },
        plan: { nodes: [], metadata: {} } as never,
      },
    },
    { metadataKeys: ['public'] }
  );
  expect(projected.handoff?.plan?.metadata).toEqual({ public: 1 });
});

it('keeps the projected plan on a result that has no handoff (ordinary preview snapshot)', () => {
  const projected = serializeRequestResult({ ...base, plan: fullPlan });
  expect(projected).not.toHaveProperty('handoff');
  expect(projected.plan).toMatchObject({ metadata: {}, diagnostics: [] });
  expect(projected.plan).not.toHaveProperty('sourceMap');
  expect(projected.plan).not.toHaveProperty('deliveryDiagnostics');
});
