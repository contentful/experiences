// @vitest-environment jsdom

import { ExperienceReferenceStore } from '@contentful/experiences-runtime';
import { afterEach, describe, expect, it } from 'vitest';

import { createReferenceScanner } from './automatic-attribution.js';
import type { TrackingAttribution } from './attribution.js';
import { TRACKING_ATTRIBUTION_ATTRIBUTE, TRACKING_REFS_ATTRIBUTE } from '../tracking-attributes.js';
import { attributionBlob, referenceRecord, setAttributions } from '../test/tracking-dom.js';

const PAGE: TrackingAttribution = {
  entityId: 'page',
  entityKind: 'Experience',
  variantId: 'page-variant',
};
const HERO: TrackingAttribution = {
  entityId: 'hero',
  entityKind: 'ExperienceFragment',
  variantId: 'hero-variant',
};

const setup = () => {
  const references = new ExperienceReferenceStore();
  return { references, scanner: createReferenceScanner(references) };
};
const root = (refs = 'page hero', parent: Element = document.body) => {
  const element = document.createElement('button');
  element.setAttribute(TRACKING_REFS_ATTRIBUTE, refs);
  parent.append(element);
  return element;
};

afterEach(() => {
  document.body.replaceChildren();
  document.body.removeAttribute(TRACKING_ATTRIBUTION_ATTRIBUTE);
  document.body.removeAttribute(TRACKING_REFS_ATTRIBUTE);
});

describe('reference scanner', () => {
  it('groups automatic keys within a boundary but gives each manual root its own final key', () => {
    const { scanner } = setup();
    setAttributions(document.body, { page: PAGE, hero: HERO });
    const first = root();
    const second = root();
    expect(scanner.readAutomaticKeys(first).map((key) => key.attribution)).toEqual([PAGE, HERO]);
    expect(scanner.readAutomaticKeys(first)[1]).toBe(scanner.readAutomaticKeys(second)[1]);
    const firstManual = scanner.readManualViewKey(first);
    const secondManual = scanner.readManualViewKey(second);
    expect(firstManual?.attribution).toEqual(HERO);
    expect(secondManual?.attribution).toEqual(HERO);
    expect(firstManual).not.toBe(secondManual);
    expect(scanner.readManualViewKey(first)).toBe(firstManual);
  });

  it('tracks only Experience and Fragment references, whatever else the element lists', () => {
    const { scanner } = setup();
    document.body.setAttribute(
      TRACKING_ATTRIBUTION_ATTRIBUTE,
      JSON.stringify({
        references: {
          page: referenceRecord('page', PAGE),
          hero: referenceRecord('hero', HERO),
          slot: { key: 'slot', kind: 'Slot', id: 'main' },
          component: { key: 'component', kind: 'Component', id: 'banner' },
        },
      })
    );
    const element = root('page slot component hero');
    expect(scanner.readAutomaticKeys(element).map((key) => key.localKey)).toEqual(['page', 'hero']);
    // A manual-view root measures its last tracked reference, not its last reference.
    expect(scanner.readManualViewKey(element)?.localKey).toBe('hero');
  });

  it('skips a key that is missing from the attribution or has an unknown kind, without throwing', () => {
    const { scanner } = setup();
    document.body.setAttribute(
      TRACKING_ATTRIBUTION_ATTRIBUTE,
      JSON.stringify({
        references: {
          page: referenceRecord('page', PAGE),
          mystery: { key: 'mystery', kind: 'Mystery', id: 'x', entityId: 'x', variantId: 'v' },
        },
      })
    );
    const element = root('missing mystery page');
    expect(() => scanner.readAutomaticKeys(element)).not.toThrow();
    expect(scanner.readAutomaticKeys(element).map((key) => key.localKey)).toEqual(['page']);
    expect(scanner.readManualViewKey(element)?.localKey).toBe('page');
  });

  it('resolves the key of one element that carries both attributes', () => {
    const { scanner } = setup();
    const wrapper = root('page');
    setAttributions(wrapper, { page: PAGE });
    expect(scanner.readAutomaticKeys(wrapper).map((key) => key.attribution)).toEqual([PAGE]);
    expect(scanner.readManualViewKey(wrapper)?.attribution).toEqual(PAGE);
  });

  it.each([
    '{',
    'null',
    '[]',
    '{}',
    '{"references":[]}',
    '{"references":{"hero":{"key":"hero","kind":"Unknown","id":"hero"}}}',
    '{"references":{"hero":{"key":"hero","kind":"ExperienceFragment","id":"hero","entityId":12}}}',
    '{"references":{"hero":{"key":"other","kind":"ExperienceFragment","id":"hero","entityId":"h","variantId":"v"}}}',
  ])(
    'rejects malformed nearest metadata without falling through to an outer boundary: %s',
    (raw) => {
      const { scanner } = setup();
      setAttributions(document.body, { hero: HERO });
      const boundary = document.createElement('section');
      boundary.setAttribute(TRACKING_ATTRIBUTION_ATTRIBUTE, raw);
      document.body.append(boundary);
      const element = root('hero', boundary);
      expect(() => scanner.readAutomaticKeys(element)).not.toThrow();
      expect(scanner.readAutomaticKeys(element)).toEqual([]);
      expect(scanner.readManualViewKey(element)).toBeUndefined();
    }
  );

  it('reads nothing outside a boundary, or from an element with no refs', () => {
    const { scanner } = setup();
    expect(scanner.readAutomaticKeys(root('hero'))).toEqual([]);
    setAttributions(document.body, { hero: HERO });
    const bare = document.createElement('div');
    document.body.append(bare);
    expect(scanner.readAutomaticKeys(bare)).toEqual([]);
    expect(scanner.readManualViewKey(bare)).toBeUndefined();
  });

  it('uses the nearest attribution and keeps identity across equivalent metadata changes', () => {
    const { scanner } = setup();
    setAttributions(document.body, { page: PAGE, hero: HERO });
    const boundary = document.createElement('section');
    setAttributions(boundary, { page: PAGE, hero: { ...HERO, entityId: 'inner' } });
    document.body.append(boundary);
    const element = root('page hero', boundary);
    const first = scanner.readManualViewKey(element);
    expect(first?.attribution.entityId).toBe('inner');

    // The same record, with an unrelated record changed and extra tokens listed: same identity.
    setAttributions(boundary, {
      hero: { ...HERO, entityId: 'inner' },
      page: { ...PAGE, entityId: 'changed' },
    });
    element.setAttribute(TRACKING_REFS_ATTRIBUTE, 'other page hero  ');
    expect(scanner.readManualViewKey(element)).toBe(first);

    setAttributions(boundary, { hero: { ...HERO, entityId: 'inner', parentVariantId: 'new' } });
    const changed = scanner.readManualViewKey(element);
    expect(changed).not.toBe(first);
    expect(changed?.attribution).toEqual({ ...HERO, entityId: 'inner', parentVariantId: 'new' });
  });

  it('writes an element once per distinct attribute triple, and releases it on forget', () => {
    const { references, scanner } = setup();
    setAttributions(document.body, { hero: HERO });
    const element = root('hero');
    let notified = 0;
    references.subscribe(() => notified++);
    scanner.readAutomaticKeys(element);
    scanner.readAutomaticKeys(element);
    expect(notified).toBe(1);
    expect(references.lookup(element)).toHaveLength(1);

    scanner.forget(element);
    expect(references.lookup(element)).toEqual([]);
    expect(() => scanner.forget(element)).not.toThrow();
  });

  it('releases every link on dispose', () => {
    const { references, scanner } = setup();
    document.body.setAttribute(TRACKING_ATTRIBUTION_ATTRIBUTE, attributionBlob({ hero: HERO }));
    const elements = [root('hero'), root('hero')];
    for (const element of elements) scanner.readAutomaticKeys(element);
    scanner.dispose();
    for (const element of elements) expect(references.lookup(element)).toEqual([]);
  });
});
