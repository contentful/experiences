'use client';

import type { ReactNode } from 'react';
import { assertExperienceSelector } from '@contentful/experiences-client';
import type { PortableRenderPlan } from '@contentful/experiences-sdk-core';
import {
  ClientExperienceRenderer,
  type ClientExperienceRendererProps,
} from '../rendering/client-renderer.js';
import {
  useExperienceSource,
  type ExperienceNotifications,
  type ManagedExperienceOptions,
  type ManagedExperienceResult,
} from './use-managed-experience.js';

interface ExperiencePresentationProps
  extends Omit<ClientExperienceRendererProps, 'experience' | 'children'>, ExperienceNotifications {
  readonly loadingFallback?: ReactNode | ((result: ManagedExperienceResult) => ReactNode);
  readonly errorFallback?: ReactNode | ((result: ManagedExperienceResult) => ReactNode);
  readonly children?: (result: ManagedExperienceResult) => ReactNode;
}

type KeysOfUnion<T> = T extends unknown ? keyof T : never;
type ManagedOptionKeys = KeysOfUnion<ManagedExperienceOptions>;

export type SuppliedExperienceProps = ExperiencePresentationProps & {
  readonly experience: PortableRenderPlan | null | undefined;
} & {
  readonly [Key in Exclude<ManagedOptionKeys, 'config' | keyof ExperienceNotifications>]?: never;
};

export type ManagedExperienceProps =
  | SuppliedExperienceProps
  | (ExperiencePresentationProps & ManagedExperienceOptions & { readonly experience?: never });

/** Managed and seeded presentation share the supplied-plan renderer and tracking surface. */
export function Experience(props: ManagedExperienceProps): ReactNode {
  if (
    !('experience' in props) ||
    props.experienceId !== undefined ||
    props.destinationId !== undefined ||
    props.nodeId !== undefined ||
    props.path !== undefined
  )
    assertExperienceSelector(props);
  const result = useExperienceSource(props);
  const { children, loadingFallback, errorFallback } = props;
  if (children) return children(result);
  if (result.redirect) return null;
  // Usable content survives refresh and preview errors; callbacks can present both explicitly.
  if (result.data) {
    // `children` here replaces the presentation; it is not the renderer's content function.
    const { children: _children, ...renderer } = props;
    return <ClientExperienceRenderer {...renderer} experience={result.data} />;
  }
  const fallback = result.error ? errorFallback : loadingFallback;
  return (typeof fallback === 'function' ? fallback(result) : fallback) ?? null;
}
