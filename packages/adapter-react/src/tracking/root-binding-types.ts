import type { HTMLAttributes, Ref } from 'react';

import type { TrackingAttributes } from '@contentful/experiences-runtime';
import type { NodeAttribution, ReferenceAttribution } from '@contentful/experiences-sdk-core';

import type { NodeSnapshot } from '../nodes/resolve-node-props.js';

/** Optimization-compatible overrides applied to each rendered node's actual roots. */
export interface ExperienceTrackingOptions {
  readonly clickable?: boolean;
  readonly trackClicks?: boolean;
  readonly trackHovers?: boolean;
  readonly trackViews?: boolean;
}

/** The `data-ctfl-*` attributes for the references a node carries, safe to spread on any element. */
export type ExperienceTrackingAttributes = TrackingAttributes & {
  'data-ctfl-clickable'?: true | undefined;
  'data-ctfl-track-clicks'?: boolean;
  'data-ctfl-track-hovers'?: boolean;
  'data-ctfl-track-views'?: boolean;
};

/** Props to spread onto an actual HTML root, including the composed ref. */
export type ExperienceRootProps<Element extends HTMLElement = HTMLElement> =
  HTMLAttributes<Element> &
    TrackingAttributes & {
      [attribute: `data-${string}`]: string | number | boolean | undefined;
      ref?: Ref<Element>;
    };

/** Runtime-only binding; never store it in a node snapshot. Use a distinct key per DOM root. */
export interface ExperienceRootBinding {
  readonly attribution?: NodeAttribution;
  getRootProps<Element extends HTMLElement = HTMLElement>(
    rootKey?: string,
    props?: ExperienceRootProps<Element>
  ): ExperienceRootProps<Element>;
}

export interface ExperienceNodeRoot {
  element: HTMLElement;
  node: NodeSnapshot;
  attribution: NodeAttribution | undefined;
  /** The node's innermost reference record, ready for the Web SDK's element registration data. */
  data: ReferenceAttribution | undefined;
}

export type OnExperienceNodeRoot = (root: ExperienceNodeRoot) => void | (() => void);
