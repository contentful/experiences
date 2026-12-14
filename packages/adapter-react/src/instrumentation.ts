import {
  getTrackingAttributes,
  type ExperienceSourceMap,
  type PortableRenderNode,
} from '@contentful/experiences-sdk-core';

import type { Config } from './types.js';

export const INSTRUMENTATION = '__contentfulInstrumentation';
export const INSTRUMENTATION_PROP = '__contentfulDomAttributes';

export interface InstrumentationManifest {
  inspection: boolean;
  tracking: boolean;
  registrations: {
    kind: PortableRenderNode['registration']['kind'];
    id: string;
    props: string[];
  }[];
}

export type InstrumentedConfig = Config & { [INSTRUMENTATION]?: InstrumentationManifest };

export function getInstrumentationProps(
  manifest: InstrumentationManifest | undefined,
  node: PortableRenderNode,
  sourceMap: ExperienceSourceMap | undefined,
  slotProps: Record<string, unknown>
) {
  const registration = manifest?.registrations.find(
    ({ kind, id }) => kind === node.registration.kind && id === node.registration.id
  );
  if (!manifest || !registration) return;

  const { nodeId } = node;
  const inspect =
    manifest.inspection && nodeId && sourceMap?.nodes && Object.hasOwn(sourceMap.nodes, nodeId);
  const root = manifest.tracking ? getTrackingAttributes(node.attribution) : {};
  if (!inspect && Object.keys(root).length === 0) return;

  const props: [string, Record<string, string>][] = [];
  if (inspect) {
    for (const prop of registration.props) {
      // Slots, including empty slots, override resolveData and authored content.
      if (Object.hasOwn(slotProps, prop)) {
        props.push([prop, { 'data-contentful-slot': prop }]);
      } else if (
        !Object.hasOwn(node.props.resolved ?? {}, prop) &&
        Object.hasOwn(node.props.content, prop)
      ) {
        props.push([prop, { 'data-contentful-content-property': prop }]);
      }
    }
  }

  return {
    [INSTRUMENTATION_PROP]: {
      root: inspect ? { ...root, 'data-contentful-node-id': nodeId } : root,
      props: Object.fromEntries(props),
    },
  };
}
