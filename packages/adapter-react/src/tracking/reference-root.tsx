'use client';

import { createContext } from 'react';

import type { ExperienceReferences, ReferenceScope } from '@contentful/experiences-runtime';
import type { ReferenceAttribution } from '@contentful/experiences-sdk-core';

/**
 * One render root's link to the reference store. The occurrence is the plan wrapper's element,
 * the same occurrence the DOM scanner uses for that container, so `register` and the scanner agree
 * on one entry per (occurrence, key). With no plan wrapper it is a stable per-root object.
 */
export class ReferenceRoot {
  /** The plan wrapper's element, once it is attached. */
  element: HTMLElement | null = null;
  readonly #fallback = {};
  #current: { occurrence: object; scope: ReferenceScope } | undefined;

  constructor(
    readonly references: ExperienceReferences | undefined,
    /** The plan's records, for `onNodeRoot` data. */
    readonly records: Readonly<Record<string, ReferenceAttribution>> | undefined
  ) {}

  /** The scope for the current occurrence. Created once per render root, and again if it changes. */
  scope(): ReferenceScope | undefined {
    if (!this.references) return undefined;
    const occurrence = this.element ?? this.#fallback;
    if (this.#current?.occurrence !== occurrence) {
      this.#current = { occurrence, scope: this.references.forOccurrence(occurrence) };
    }
    return this.#current.scope;
  }
}

export const ReferenceRootContext = createContext<ReferenceRoot | undefined>(undefined);
