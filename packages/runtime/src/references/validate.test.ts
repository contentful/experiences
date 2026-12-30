import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReferenceAttribution } from '@contentful/experiences-sdk-core';
import { experienceRecord, slotRecord } from '../test/fixtures/references.js';
import { parseReferenceAttribution, parseReferenceRecords } from './validate.js';

const experience = {
  ...experienceRecord,
  variantIndex: 0,
  entryIds: ['a'],
} as ReferenceAttribution;
const slot = slotRecord;

describe('parseReferenceAttribution', () => {
  it('accepts each kind and returns equal records', () => {
    const records: ReferenceAttribution[] = [
      experience,
      {
        ...experience,
        kind: 'ExperienceFragment',
        parentExperienceId: 'p',
        parentVariantId: 'pv',
      } as ReferenceAttribution,
      { key: 'c', kind: 'Component', id: 'x', nodeId: 'n', entryIds: ['a'] },
      { key: 't', kind: 'ExperienceTemplate', id: 'x' },
      { key: 'i', kind: 'InlineExperienceFragment', id: 'x' },
      slot,
    ];
    for (const record of records) expect(parseReferenceAttribution(record)).toEqual(record);
  });

  it('keeps fields it does not validate, so new core fields reach lookup', () => {
    expect(parseReferenceAttribution({ ...slot, extra: 1 })).toEqual({ ...slot, extra: 1 });
  });

  it('returns a copy, not the input', () => {
    expect(parseReferenceAttribution(slot)).not.toBe(slot);
  });

  it.each([
    ['non-object', 'x'],
    ['array', []],
    ['null', null],
    ['missing key', { kind: 'Slot', id: 'a' }],
    ['empty id', { key: 'k', kind: 'Slot', id: '' }],
    ['unknown kind', { key: 'k', kind: 'Mystery', id: 'a' }],
    ['Experience without entityId', { ...experience, entityId: undefined }],
    ['Experience without variantId', { ...experience, variantId: undefined }],
  ])('rejects %s', (_name, value) => {
    expect(parseReferenceAttribution(value)).toBeUndefined();
  });
});

describe('parseReferenceRecords', () => {
  const log = { warn: vi.fn() };
  beforeEach(() => log.warn.mockClear());

  it('keeps identity and valid records', () => {
    expect(parseReferenceRecords({ identity: 'i', references: { s: slot } }, log)).toEqual({
      identity: 'i',
      records: new Map([['s', slot]]),
    });
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('skips invalid records one by one and warns', () => {
    const result = parseReferenceRecords(
      { references: { s: slot, bad: { key: 'bad', kind: 'Nope', id: 'x' }, other: slot } },
      log
    );
    expect(result).toEqual({ records: new Map([['s', slot]]) });
    expect(log.warn).toHaveBeenCalledTimes(2);
  });

  it('ignores a non-object and a blob without references', () => {
    expect(parseReferenceRecords('nope', log)).toEqual({ records: new Map() });
    expect(parseReferenceRecords({ identity: 'i' }, log)).toEqual({
      identity: 'i',
      records: new Map(),
    });
  });

  it('stores a __proto__ key as data and leaves prototypes alone', () => {
    const { records } = parseReferenceRecords(
      JSON.parse('{"references":{"__proto__":{"key":"__proto__","kind":"Slot","id":"x"}}}'),
      log
    );
    expect([...records.keys()]).toEqual(['__proto__']);
    expect(({} as Record<string, unknown>).kind).toBeUndefined();
  });
});
