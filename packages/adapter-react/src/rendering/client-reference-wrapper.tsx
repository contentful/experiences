'use client';

import { createElement, useContext, useEffect, useRef, type ReactNode } from 'react';

import type { ReferenceAttribution } from '@contentful/experiences-sdk-core';

import { ReferenceRootContext } from '../tracking/reference-root.js';
import type { WrapperRenderer, WrapperSpec } from './reference-wrapper.js';

interface ClientReferenceWrapperProps {
  spec: WrapperSpec;
  reference: ReferenceAttribution | undefined;
  /** The plan wrapper records its element as the render root's occurrence. */
  isPlan?: boolean;
  children?: ReactNode;
}

/**
 * Draws a wrapper and links its element to its record through the render root's scope, releasing
 * it on unmount. Registration runs in a passive effect, after every ref in the commit is attached,
 * so the plan wrapper's element is already the occurrence.
 */
export function ClientReferenceWrapper({
  spec,
  reference,
  isPlan,
  children,
}: ClientReferenceWrapperProps): ReactNode {
  const root = useContext(ReferenceRootContext);
  const element = useRef<HTMLElement | null>(null);
  const ref = useRef((node: HTMLElement | null) => {
    element.current = node;
    if (isPlan && root) root.element = node;
  });

  useEffect(() => {
    const target = element.current;
    if (!root || !target || !reference) return;
    return root.scope()?.register(target, reference);
  }, [root, reference, spec.element]);

  return createElement(spec.element, { ...spec.props, ref: ref.current }, children);
}

/** A `WrapperRenderer` for the client path. */
export const renderClientWrapper: WrapperRenderer = (spec, reference, children, key) =>
  createElement(ClientReferenceWrapper, { key, spec, reference }, children);

export function renderClientPlanWrapper(
  spec: WrapperSpec,
  reference: ReferenceAttribution | undefined,
  children: ReactNode
): ReactNode {
  return createElement(ClientReferenceWrapper, { spec, reference, isPlan: true }, children);
}
