import type { ScopeContext } from '@contentful/experiences-nextjs/server';

/**
 * Only Fragments opt into card clicks. The renderer's Fragment wrapper carries
 * `data-ctfl-clickable`, so registered components stay plain and the plan reused by repeated
 * presentations stays untouched. A function runs where the renderer runs: the server and browser
 * presentations each pass it to their own renderer, so the markup matches.
 */
export const clickableFragments = ({ reference }: ScopeContext) =>
  reference.kind === 'ExperienceFragment' ? { clickable: true } : {};
