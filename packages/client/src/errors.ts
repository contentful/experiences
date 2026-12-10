/**
 * Thrown by `fetchExperience` for a fetch failure that is not "experience not
 * found" — network failure, an invalid/expired token, a 5xx from the
 * delivery API, etc. This failure mode is "surface clearly to the host app,"
 * unlike the diagnostics `resolveExperience` collects for resolve/render-time
 * issues — there's no partial payload to render around a fetch that never
 * returned one, so a real thrown class is the right shape.
 *
 * `NotFoundError` (the delivery client's class, re-exported from this
 * package) is the one exception: it passes through undisturbed so callers
 * can route it to their framework's 404 idiom, per the existing
 * distinguishable-404 contract.
 *
 * `environmentId` is `undefined` for the destination-shaped `fetchExperience`
 * branches — destination options carry no environment (the unscoped endpoints
 * have no environment segment; a preview client carries its own), unlike the
 * by-id path.
 */
export class ExperienceFetchError extends Error {
  readonly spaceId: string;
  readonly environmentId: string | undefined;
  readonly experienceId: string;

  constructor(
    message: string,
    options: {
      spaceId: string;
      environmentId?: string;
      experienceId: string;
      cause?: unknown;
    }
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'ExperienceFetchError';
    this.spaceId = options.spaceId;
    this.environmentId = options.environmentId;
    this.experienceId = options.experienceId;
  }
}

/**
 * @deprecated Never thrown. Destination fetches now support `preview: true` (they call
 * `client.destination.preview.*`), so the guard that threw this error is gone. The class stays
 * exported for one release so existing imports and `instanceof` checks keep compiling; it will
 * be removed in the next release.
 */
export class DestinationPreviewNotSupportedError extends Error {
  readonly spaceId: string;
  readonly destinationId: string;
  readonly nodeId: string | undefined;
  readonly path: string | undefined;

  constructor(
    message: string,
    options: { spaceId: string; destinationId: string; nodeId?: string; path?: string }
  ) {
    super(message);
    this.name = 'DestinationPreviewNotSupportedError';
    this.spaceId = options.spaceId;
    this.destinationId = options.destinationId;
    this.nodeId = options.nodeId;
    this.path = options.path;
  }
}
