'use client';

import { createContext, type ReactNode } from 'react';

import type { ContentfulComponent, ContentfulExperienceTemplate } from '../registry/types.js';

/**
 * What `useExperienceNode()` reads. Plain data only, so a Server Component can render the
 * provider.
 */
export interface NodeCarriersValue {
  /** The node's raw Contentful payload, including its `attribution`. */
  readonly contentful: ContentfulComponent | ContentfulExperienceTemplate;
  /**
   * The keys the node's elements carry: its roots that have a record and that no wrapper drew an
   * element for. Empty when the renderer wraps every reference, or when instrumentation is off.
   */
  readonly carriers: readonly string[];
}

export const NodeCarriersContext = createContext<NodeCarriersValue | null>(null);

// A real client-component function, not a re-exported `Context.Provider`: the server renderer
// imports it across the RSC boundary.
export function NodeCarriersProvider({
  value,
  children,
}: {
  value: NodeCarriersValue;
  children: ReactNode;
}): ReactNode {
  return <NodeCarriersContext.Provider value={value}>{children}</NodeCarriersContext.Provider>;
}
