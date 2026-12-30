// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';

import { resolveObservationSource } from './display-contents-view-source.js';

const contents = (): HTMLElement => {
  const element = document.createElement('div');
  element.style.display = 'contents';
  return element;
};

afterEach(() => {
  document.body.replaceChildren();
});

describe('resolveObservationSource with nested tracked elements', () => {
  it('measures virtually for the mixed case [A, nestedWrapper{B}]', () => {
    const parent = contents();
    const a = document.createElement('section');
    const nestedWrapper = contents();
    const b = document.createElement('section');
    nestedWrapper.append(b);
    parent.append(a, nestedWrapper);
    nestedWrapper.setAttribute('data-ctfl-refs', 'nested');
    document.body.append(parent);

    expect(resolveObservationSource(parent)).toEqual({ source: 'virtual', target: null });
  });

  it('counts a boxed nested tracked element as a target', () => {
    const parent = contents();
    const a = document.createElement('section');
    const nested = document.createElement('section');
    nested.setAttribute('data-ctfl-refs', 'nested');
    parent.append(a, nested);
    document.body.append(parent);

    expect(resolveObservationSource(parent)).toEqual({ source: 'virtual', target: null });
  });

  it('descends through any number of nested display: contents wrappers to the single leaf', () => {
    const parent = contents();
    let current: HTMLElement = parent;
    for (let depth = 0; depth < 8; depth += 1) {
      const wrapper = contents();
      wrapper.setAttribute('data-ctfl-refs', `wrapper-${depth}`);
      current.append(wrapper);
      current = wrapper;
    }
    const leaf = document.createElement('section');
    current.append(leaf);
    document.body.append(parent);

    expect(resolveObservationSource(parent)).toEqual({ source: 'element', target: leaf });
  });
});
