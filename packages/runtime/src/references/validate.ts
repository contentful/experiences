import type { ReferenceAttribution } from '@contentful/experiences-sdk-core';
import type { ScopedLogger } from '@contentful/optimization-api-client/logger';

const isString = (value: unknown): value is string => typeof value === 'string';
const isNonEmpty = (value: unknown): value is string => isString(value) && value !== '';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const KINDS = new Set([
  'Experience',
  'ExperienceFragment',
  'InlineExperienceFragment',
  'ExperienceTemplate',
  'Component',
  'Slot',
]);

/**
 * Validate one reference record. Only what every reader depends on is checked: a non-empty `key`
 * and `id`, a known `kind`, and the entity and variant ids that Experience and Fragment records
 * must carry. Every other field is kept as given, so a field core adds later reaches `lookup`
 * without a change here. Returns `undefined` for anything that is not a usable record.
 */
export function parseReferenceAttribution(value: unknown): ReferenceAttribution | undefined {
  if (!isObject(value)) return undefined;
  if (!isNonEmpty(value.key) || !isNonEmpty(value.id)) return undefined;
  if (!isString(value.kind) || !KINDS.has(value.kind)) return undefined;
  const entity = value.kind === 'Experience' || value.kind === 'ExperienceFragment';
  if (entity && !(isNonEmpty(value.entityId) && isNonEmpty(value.variantId))) return undefined;
  return { ...value } as unknown as ReferenceAttribution;
}

/**
 * Parse a `{ identity?, references? }` object. Each invalid record is skipped with a warning and
 * the rest are kept. A record must carry the key it is stored under. A non-object yields nothing.
 */
export function parseReferenceRecords(
  value: unknown,
  log: Pick<ScopedLogger, 'warn'>
): { identity?: string; records: Map<string, ReferenceAttribution> } {
  // A Map stores a `__proto__` key as data, so it never changes an object's prototype.
  const records = new Map<string, ReferenceAttribution>();
  if (!isObject(value)) return { records };

  if (isObject(value.references)) {
    for (const [key, raw] of Object.entries(value.references)) {
      const record = parseReferenceAttribution(raw);
      if (record?.key === key) records.set(key, record);
      else log.warn(`Skipping invalid reference record "${key}"`);
    }
  }

  return isString(value.identity) ? { identity: value.identity, records } : { records };
}
