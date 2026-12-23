import {
  parseExperiencesHandoffEnvelope,
  projectHandoffPlan,
  type EventProfile,
  type ExperiencesHandoff,
  type PortableRenderPlan,
} from '@contentful/experiences-node';
import { EventBuilder } from '@contentful/experiences-react/server';
import { describe, expect, it } from 'vitest';
import { serializeHandoff, serializeJsonForHtml } from './serialization.js';

const scope = { spaceId: 'space', environmentId: 'master' };
const builder = new EventBuilder({ channel: 'server', library: { name: 'test', version: '1' } });
function handoff(events: NonNullable<ExperiencesHandoff['replay']>['events']): ExperiencesHandoff {
  return { ...scope, cache: { scope: 'private-request' }, replay: { routeKey: '/page', events } };
}
function profile(): EventProfile {
  const value: EventProfile = {
    id: 'final',
    stableId: 'stable',
    random: 0.5,
    audiences: ['audience'],
    traits: { plan: 'pro' },
    jurisdiction: undefined,
    location: { countryCode: 'DE', city: undefined },
    session: {
      id: undefined,
      isReturningVisitor: true,
      landingPage: {
        path: '/',
        query: {},
        referrer: '',
        search: '',
        url: 'https://example.com/',
      },
      count: 2,
      activeSessionLength: 10,
      averageSessionLength: 20,
    },
  };
  value.session.landingPage.title = undefined;
  return value;
}
function plan(): PortableRenderPlan {
  return {
    nodes: [
      {
        nodeId: undefined,
        registration: { kind: 'component', id: 'card' },
        props: { content: { text: '<hello>' }, design: {}, designRaw: {}, resolved: undefined },
        slots: {},
      },
    ],
    diagnostics: [new Error('private diagnostic')],
    deliveryDiagnostics: [{ fieldPath: 'secret', message: 'private' }],
    personalization: { profile: profile() },
    metadata: { private: () => 'server', approved: { public: true } },
    debug: false,
    attribution: {
      references: {
        root: {
          key: 'root',
          kind: 'Experience',
          id: 'home',
          entityId: 'home',
          variantId: 'default',
          optimizationId: undefined,
        },
      },
      experience: 'root',
      identity: 'home:default',
    },
  };
}

/** What the cache stores and the browser receives: the handoff, whose plan is the projection. */
function carry(input: PortableRenderPlan, options?: { readonly metadataKeys?: readonly string[] }) {
  return serializeHandoff(
    { ...scope, cache: { scope: 'private-request' }, plan: projectHandoffPlan(input, options) },
    scope
  ).plan!;
}

describe('handoff.plan', () => {
  it('retains payload identity', () => {
    expect(carry({ ...plan(), experienceId: 'selected' }).experienceId).toBe('selected');
  });

  it('preserves render data and the whole attribution while excluding private fields', () => {
    const input = plan();
    const output = carry(input);
    expect(output).toEqual({
      nodes: [
        {
          registration: { kind: 'component', id: 'card' },
          props: { content: { text: '<hello>' }, design: {}, designRaw: {} },
          slots: {},
        },
      ],
      diagnostics: [],
      metadata: {},
      debug: false,
      attribution: {
        references: {
          root: {
            key: 'root',
            kind: 'Experience',
            id: 'home',
            entityId: 'home',
            variantId: 'default',
          },
        },
        experience: 'root',
        identity: 'home:default',
      },
    });
    expect(output).not.toHaveProperty('personalization');
    expect(output).not.toHaveProperty('deliveryDiagnostics');
    expect(output).not.toHaveProperty('sourceMap');
    expect(carry(input, { metadataKeys: ['approved'] }).metadata).toEqual({
      approved: { public: true },
    });
    expect(input.diagnostics).toHaveLength(1);
    expect(input.nodes[0]!.props).toHaveProperty('resolved');
    expect(output.nodes).not.toBe(input.nodes);
  });

  it('round-trips the whole attribution: references, experience, identity and node keys', () => {
    const input = plan();
    input.attribution = {
      references: {
        exp: {
          key: 'exp',
          kind: 'Experience',
          id: 'home',
          entityId: 'home',
          entityKindId: 'kind',
          optimizationId: 'opt',
          variantId: 'v1',
          variantIndex: 1,
          entryIds: ['e1'],
        },
        frag: {
          key: 'frag',
          kind: 'ExperienceFragment',
          id: 'hero',
          entityId: 'hero',
          variantId: 'default',
          parentExperienceId: 'home',
          parentVariantId: 'v1',
        },
        slot: { key: 'slot', kind: 'Slot', id: 'content' },
        card: { key: 'card', kind: 'Component', id: 'card', nodeId: 'n1', entryIds: ['e2'] },
      },
      experience: 'exp',
      identity: 'home:v1',
    };
    input.nodes[0]!.attribution = {
      keys: ['exp', 'frag', 'card'],
      roots: ['card'],
      slots: { content: 'slot' },
    };
    const output = carry(input);
    expect(output.attribution).toEqual(input.attribution);
    expect(output.nodes[0]!.attribution).toEqual(input.nodes[0]!.attribution);
    // Through the cache scopes and the HTML transport, byte for byte.
    expect(JSON.parse(JSON.stringify(output))).toEqual(output);
    expect(JSON.parse(serializeJsonForHtml(output))).toEqual(output);
  });

  it('keeps a plan without attribution, and an identity-less one', () => {
    const bare = plan();
    delete bare.attribution;
    expect(carry(bare)).not.toHaveProperty('attribution');
    const noIdentity = plan();
    delete noIdentity.attribution!.identity;
    expect(carry(noIdentity).attribution).not.toHaveProperty('identity');
  });

  it.each(['static', 'public-permutation', 'private-request'] as const)(
    'rejects private plan fields in the %s cache scope',
    (cacheScope) => {
      const cache =
        cacheScope === 'public-permutation'
          ? { scope: cacheScope, key: 'k' }
          : ({ scope: cacheScope } as const);
      const base = { ...scope, cache } as ExperiencesHandoff;
      const projected = projectHandoffPlan(plan());
      for (const field of ['personalization', 'deliveryDiagnostics', 'sourceMap'] as const) {
        const leaked = { ...projected, [field]: plan().personalization ?? [] };
        expect(() => serializeHandoff({ ...base, plan: leaked }, scope)).toThrow('must not carry');
      }
    }
  );

  it.each([() => undefined, Symbol('x'), 1n, Infinity, NaN, new Date(), new Map(), undefined])(
    'rejects invalid application props with a precise path: %s',
    (value) => {
      const input = plan();
      input.nodes[0]!.props.resolved = { invalid: value };
      expect(() => carry(input)).toThrow('$.plan.nodes[0].props.resolved.invalid');
    }
  );

  it('rejects cycles, getters, symbol keys and invalid explicitly allowed metadata', () => {
    const input = plan();
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    input.nodes[0]!.props.content = cyclic;
    expect(() => carry(input)).toThrow('cycle at $.plan.nodes[0].props.content.self');
    const recursive = plan();
    recursive.nodes[0]!.slots.loop = recursive.nodes;
    expect(() => carry(recursive)).toThrow('cycle at $.plan.nodes[0].slots.loop');
    input.nodes[0]!.props.content = {
      get secret() {
        throw new Error('must not execute');
      },
    };
    expect(() => carry(input)).toThrow('accessor');
    input.nodes[0]!.props.content = { [Symbol('private')]: 'value' };
    expect(() => carry(input)).toThrow('symbol key');
    expect(() => carry(plan(), { metadataKeys: ['private'] })).toThrow('$.plan.metadata.private');
  });

  it('preserves arbitrary slot names and shared non-cyclic references', () => {
    const input = plan();
    const shared = { nested: 'value' };
    input.nodes[0]!.props.content = { first: shared, second: shared };
    input.nodes[0]!.slots['name.with/slash'] = [plan().nodes[0]!];
    const output = carry(input);
    expect(output.nodes[0]!.slots['name.with/slash']).toHaveLength(1);
    expect(JSON.parse(JSON.stringify(output))).toEqual(output);
  });
});

describe('canonical handoff serialization', () => {
  it('preserves exact intent, continuation identity and complete profile state', () => {
    const events = [builder.buildIdentify({ userId: 'user' }), builder.buildPageView()];
    const input: ExperiencesHandoff = {
      ...scope,
      cache: { scope: 'private-request' },
      profileId: 'continuation',
      state: { profile: profile() },
      replay: { routeKey: '/page?q=x&q=y', events, locale: 'de-DE' },
    };
    const output = serializeHandoff(input, scope);
    expect(output.state).toEqual(JSON.parse(JSON.stringify(input.state)));
    expect(parseExperiencesHandoffEnvelope(output, scope)).toEqual(output);
    expect(output.profileId).toBe('continuation');
    expect(output.replay).toEqual(JSON.parse(JSON.stringify(input.replay)));
    expect(input.state?.profile?.traits).toEqual({ plan: 'pro' });
    expect(JSON.parse(serializeJsonForHtml(output))).toEqual(output);
  });

  it('supports profileless output and delegates scope/cache rejection to the canonical owner', () => {
    const input: ExperiencesHandoff = { ...scope, cache: { scope: 'private-request' } };
    expect(serializeHandoff(input, scope)).toEqual(input);
    expect(() => serializeHandoff(input, { ...scope, environmentId: 'other' })).toThrow(
      'space or environment'
    );
    expect(() =>
      serializeHandoff({ ...input, profileId: 'private', cache: { scope: 'static' } }, scope)
    ).toThrow('public');
    expect(() =>
      serializeHandoff({ ...input, cache: { scope: 'public-permutation', key: ' ' } }, scope)
    ).toThrow('key');
  });
});

it('escapes HTML script terminators and JS line separators without changing JSON values', () => {
  const input = { text: '</script><script>\u2028\u2029' };
  const encoded = serializeJsonForHtml(input);
  expect(encoded).toBe('{"text":"\\u003c/script>\\u003cscript>\\u2028\\u2029"}');
  expect(JSON.parse(encoded)).toEqual(input);
});

it('preserves defined context fields and raw query arrays while keeping customer fields strict', () => {
  const event = builder.buildIdentify({ userId: 'user', traits: { medium: 'customer' } });
  const page = {
    path: '/page',
    search: '?q=first&q=last',
    query: { q: ['first', 'last'] },
    referrer: '',
    url: 'https://example.com/page',
    title: 'Defined',
    custom: 'kept',
  };
  const input = handoff([
    {
      ...event,
      context: { ...event.context, page, campaign: { medium: 'email', term: undefined } },
    } as never,
  ]);
  const output = serializeHandoff(input, scope);
  const outputEvent = output.replay!.events[0]!;
  if (outputEvent.type !== 'identify') throw new Error('Expected an identify event');
  expect(outputEvent.context.page).toEqual(page);
  expect(output.replay?.events[0]?.context.campaign).toEqual({ medium: 'email' });
  expect(output.replay?.events[0]).toMatchObject({ traits: { medium: 'customer' } });
  const rawEvent = input.replay!.events[0]!;
  if (rawEvent.type !== 'identify') throw new Error('Expected an identify event');
  Object.assign(rawEvent, { traits: { medium: undefined } });
  expect(() => serializeHandoff(input, scope)).toThrow('$.replay.events[0].traits.medium');
  Object.assign(rawEvent, { traits: {} });
  Object.assign(rawEvent.context.page!, { custom: undefined });
  expect(() => serializeHandoff(input, scope)).toThrow('$.replay.events[0].context.page.custom');
});

it('preserves defined page optionals and keeps page extensions, Track properties and Identify traits strict', () => {
  const page = builder.buildPageView();
  Object.assign(page.context.page!, {
    title: 'Title',
    hash: '#section',
    width: 640,
    height: 480,
    extension: 'context',
  });
  Object.assign(page.properties, {
    title: 'Title',
    category: 'docs',
    hash: '#section',
    width: 640,
    height: 480,
    extension: 'property',
  });
  const input = handoff([page]);
  const original = globalThis.structuredClone(input);
  const output = serializeHandoff(input, scope);
  const outputEvent = output.replay!.events[0]!;
  if (outputEvent.type !== 'page') throw new Error('Expected a page event');
  expect(outputEvent.context.page).toEqual(page.context.page);
  expect(output.replay?.events[0]).toMatchObject({ properties: page.properties });
  expect(input).toEqual(original);
  Object.assign(page.properties, { extension: undefined });
  expect(() => serializeHandoff(input, scope)).toThrow('$.replay.events[0].properties.extension');

  const track = builder.buildTrack({ event: 'custom' });
  Object.assign(track.properties, { title: undefined, category: undefined });
  expect(() => serializeHandoff(handoff([track]), scope)).toThrow(
    '$.replay.events[0].properties.title'
  );
  const identify = builder.buildIdentify({ userId: 'user' });
  Object.assign(identify.traits, { title: undefined, category: undefined });
  expect(() => serializeHandoff(handoff([identify]), scope)).toThrow(
    '$.replay.events[0].traits.title'
  );
});
