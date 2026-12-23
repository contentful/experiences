import {
  parseExperiencesHandoffEnvelope,
  type ExperiencesHandoff,
} from '@contentful/experiences-node';

// Only these SDK fields may be absent; customer records always use strict JSON copying.
const optionals = {
  node: ['nodeId', 'attribution'],
  props: ['resolved'],
  plan: ['experienceId', 'attribution'],
  planAttribution: ['experience', 'identity'],
  reference: [
    'entityKindId',
    'optimizationId',
    'variantIndex',
    'parentExperienceId',
    'parentVariantId',
    'entryIds',
    'nodeId',
  ],
  handoff: ['state', 'profileId', 'replay', 'plan'],
  state: ['profile'],
  profile: ['jurisdiction'],
  session: ['id'],
  profilePage: ['title'],
  cache: ['key', 'tags'],
  replay: ['locale'],
  context: ['app', 'gdpr', 'locale', 'location', 'page', 'screen', 'userAgent'],
  page: ['title', 'hash', 'width', 'height'],
  pageProperties: ['hash', 'width', 'height', 'category'],
  campaign: ['name', 'source', 'medium', 'term', 'content'],
  location: [
    'coordinates',
    'city',
    'postalCode',
    'region',
    'regionCode',
    'country',
    'countryCode',
    'continent',
    'timezone',
  ],
};
const children = {
  plan: { nodes: 'nodes', attribution: 'planAttribution' },
  nodes: 'node',
  node: { props: 'props', slots: 'slots' },
  slots: 'nodes',
  planAttribution: { references: 'references' },
  references: 'reference',
  handoff: { cache: 'cache', state: 'state', replay: 'replay', plan: 'plan' },
  state: { profile: 'profile' },
  profile: { location: 'location', session: 'session' },
  session: { landingPage: 'profilePage' },
  replay: { events: 'events' },
  events: 'event',
  event: { context: 'context' },
  context: { page: 'page', campaign: 'campaign', location: 'location' },
} as const;
type Projection = keyof typeof optionals | keyof typeof children;

function jsonData(
  value: unknown,
  kind?: Projection,
  path = '$',
  ancestors = new Set<object>()
): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'object') throw new TypeError(`Non-JSON value at ${path}: ${typeof value}`);
  if (ancestors.has(value)) throw new TypeError(`Non-JSON cycle at ${path}`);
  const array = Array.isArray(value);
  const prototype = Object.getPrototypeOf(value);
  if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null)
    throw new TypeError(`Non-JSON class instance at ${path}`);
  if (Object.getOwnPropertySymbols(value).length)
    throw new TypeError(`Non-JSON symbol key at ${path}`);
  const fields: Record<string, Projection> | Projection | undefined =
    kind && children[kind as keyof typeof children];
  const absent = optionals[kind as keyof typeof optionals];
  const copy = (key: string, item: unknown) => {
    const child =
      kind === 'event' &&
      key === 'properties' &&
      Object.getOwnPropertyDescriptor(value, 'type')?.value === 'page'
        ? 'pageProperties'
        : typeof fields === 'string'
          ? fields
          : fields && Object.hasOwn(fields, key)
            ? fields[key]!
            : undefined;
    return jsonData(item, child, array ? `${path}[${key}]` : `${path}.${key}`, ancestors);
  };
  ancestors.add(value);
  try {
    if (array) {
      for (const key of Object.keys(value)) {
        if (!/^(0|[1-9]\d*)$/.test(key))
          throw new TypeError(`Non-JSON array property at ${path}.${key}`);
        if (!('value' in Object.getOwnPropertyDescriptor(value, key)!))
          throw new TypeError(`Non-JSON accessor at ${path}[${key}]`);
      }
      return Array.from(value, (item, index) => copy(String(index), item));
    }
    return Object.fromEntries(
      Object.keys(value).flatMap((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
        if (!('value' in descriptor)) throw new TypeError(`Non-JSON accessor at ${path}.${key}`);
        return descriptor.value === undefined && absent?.includes(key)
          ? []
          : [[key, copy(key, descriptor.value)]];
      })
    );
  } finally {
    ancestors.delete(value);
  }
}

/**
 * Preserve canonical evaluated events, continuation identity and complete profile state. The
 * browser plan travels as `handoff.plan` (built by `projectHandoffPlan`), with its whole
 * attribution: references, experience and identity.
 */
export function serializeHandoff(
  handoff: ExperiencesHandoff,
  scope: Pick<ExperiencesHandoff, 'spaceId' | 'environmentId'>
): ExperiencesHandoff {
  return jsonData(parseExperiencesHandoffEnvelope(handoff, scope), 'handoff') as ExperiencesHandoff;
}

/** Safe for a JSON script body. This does not permit unsafe markup interpolation. */
export function serializeJsonForHtml(value: unknown): string {
  return JSON.stringify(jsonData(value))
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
