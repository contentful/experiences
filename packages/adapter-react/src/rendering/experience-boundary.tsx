/*
 * The plan wrapper: the one wrapper that is shared by the plan and the outermost Experience.
 * `wrapper` configures it only. It carries the container marker, an identity-only blob, never the
 * records, so server and client render the same markup. `records` is the exception, for a React
 * Server Component, whose HTML is never rendered again.
 */

import { createElement, Fragment, type ReactNode } from 'react';

import type { PortableRenderPlan, ReferenceAttribution } from '@contentful/experiences-sdk-core';

import type { ReferenceWrapperConfig } from '../tracking/reference-wrapper-types.js';
import type { ExperienceTrackingOptions } from '../tracking/root-binding-types.js';
import {
  isUnwrapped,
  planWrapperAttributes,
  resolveWrapperSpec,
  type WrapperSpec,
} from './reference-wrapper.js';

export interface ExperienceBoundaryProps {
  experience: PortableRenderPlan;
  /** `false` renders no plan wrapper. Defaults to a `display: contents` div. */
  wrapper?: ReferenceWrapperConfig;
  /** The top-level tracking props, stamped on the plan wrapper. */
  tracking: ExperienceTrackingOptions;
  /** Instrumentation off renders no wrappers at all. */
  enabled: boolean;
  /** The blob carries the records, for output the browser never renders again. */
  records?: boolean;
  /** Draws the spec. The client path swaps in one that records the element. */
  renderPlanWrapper?: (
    spec: WrapperSpec,
    reference: ReferenceAttribution | undefined,
    children: ReactNode
  ) => ReactNode;
  children: ReactNode;
}

/** Whether a plan wrapper is drawn for this wrapper setting. */
export const hasPlanWrapper = (enabled: boolean, wrapper: ReferenceWrapperConfig | undefined) =>
  enabled && !isUnwrapped(wrapper);

export function ExperienceBoundary({
  experience,
  wrapper,
  tracking,
  enabled,
  records = false,
  renderPlanWrapper = (spec, _reference, children) =>
    createElement(spec.element, spec.props, children),
  children,
}: ExperienceBoundaryProps): ReactNode {
  if (!hasPlanWrapper(enabled, wrapper)) return <Fragment>{children}</Fragment>;
  const attribution = experience.attribution;
  const own =
    attribution?.experience === undefined
      ? undefined
      : attribution.references[attribution.experience];
  return renderPlanWrapper(
    resolveWrapperSpec(
      wrapper || undefined,
      own,
      planWrapperAttributes(attribution, tracking, records)
    ),
    own,
    children
  );
}
