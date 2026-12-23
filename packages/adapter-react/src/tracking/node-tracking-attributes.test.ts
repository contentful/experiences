import { describe, expect, it } from 'vitest';
import type { NodeAttribution } from '@contentful/experiences-sdk-core';

import { getNodeTrackingAttributes } from './node-tracking-attributes.js';

const attribution: NodeAttribution = { keys: ['root', 'card'], roots: ['card', 'slot'], slots: {} };

describe('Optimization-compatible node tracking overrides', () => {
  it('leaves Web defaults/caller controls untouched when overrides are absent', () => {
    expect(getNodeTrackingAttributes(attribution, {})).toEqual({ 'data-ctfl-refs': 'card slot' });
  });

  it('maps independent kinds without removing the references', () => {
    expect(
      getNodeTrackingAttributes(attribution, {
        trackViews: false,
        trackHovers: true,
        trackClicks: false,
        clickable: true,
      })
    ).toEqual({
      'data-ctfl-refs': 'card slot',
      'data-ctfl-track-views': false,
      'data-ctfl-track-hovers': true,
      'data-ctfl-track-clicks': false,
      'data-ctfl-clickable': true,
    });
  });

  it('does not fabricate attribution when opting unattributed roots into tracking', () => {
    expect(getNodeTrackingAttributes(undefined, { trackViews: true, clickable: false })).toEqual({
      'data-ctfl-track-views': true,
      'data-ctfl-clickable': undefined,
    });
  });
});
