import { describe, expect, it } from 'vitest';
import { isOptimizationDisabled } from './kill-switches.js';

describe('isOptimizationDisabled', () => {
  it.each([
    [{}, false],
    [{ disableOptimization: true }, true],
    [{ disableInstrumentation: true }, true],
    [{ disableInstrumentation: false, disableOptimization: false }, false],
    [{ disableInstrumentation: true, disableOptimization: false }, true],
  ])('%j → %s', (config, expected) => {
    expect(isOptimizationDisabled(config)).toBe(expected);
  });
});
