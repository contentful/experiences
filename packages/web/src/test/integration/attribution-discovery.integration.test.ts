// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';

import { createInteractionTracking } from '../../tracking/interaction-tracking.js';
import {
  TRACKING_CLICKABLE_ATTRIBUTE,
  TRACKING_REFS_ATTRIBUTE,
} from '../../tracking-attributes.js';
import { createEvents, setAttributions } from '../tracking-dom.js';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('tracking attributes with the runtime', () => {
  it('marks elements the runtime discovers, and opts non-interactive content into clicks', () => {
    const fragment = document.createElement('div');
    fragment.setAttribute(TRACKING_REFS_ATTRIBUTE, 'node:hero');
    const card = document.createElement('div');
    card.setAttribute(TRACKING_CLICKABLE_ATTRIBUTE, 'true');
    fragment.append(card);
    const container = document.createElement('section');
    setAttributions(container, {
      'node:hero': { entityId: 'hero', entityKind: 'ExperienceFragment' },
    });
    container.append(fragment);
    document.body.append(container);
    const events = createEvents();
    const { trackClick } = events;

    const tracking = createInteractionTracking(events, { views: false });
    card.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(trackClick).toHaveBeenCalledWith(expect.objectContaining({ entityId: 'hero' }));
    tracking.destroy();
  });
});
