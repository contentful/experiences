import { describe, expect, it } from 'vitest';
import { DestinationPreviewNotSupportedError, ExperienceFetchError } from './index.js';

describe('public error exports', () => {
  // Deprecated and never thrown. Keeping the export for one release spares callers a compile
  // break on upgrade; delete this test together with the class.
  it('still exports the deprecated DestinationPreviewNotSupportedError', () => {
    const error = new DestinationPreviewNotSupportedError('x', {
      spaceId: 's',
      destinationId: 'd',
      path: '/p',
    });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('DestinationPreviewNotSupportedError');
    expect(error.path).toBe('/p');
  });

  it('exports ExperienceFetchError', () => {
    expect(new ExperienceFetchError('x', { spaceId: 's', experienceId: 'e' }).name).toBe(
      'ExperienceFetchError'
    );
  });
});
