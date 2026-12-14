import type { ExperienceSourceMap, PortableRenderNode } from '@contentful/experiences-sdk-core';

import {
  INSTRUMENTATION,
  INSTRUMENTATION_PROP,
  type InspectionPropertyAttributes,
  type InstrumentationManifest,
} from './instrumentation/manifest.js';
import type { Config } from './types.js';

export function getInstrumentationProps(
  config: Config,
  node: PortableRenderNode,
  sourceMap: ExperienceSourceMap | undefined,
  slotProps: Record<string, unknown>
) {
  const { [INSTRUMENTATION]: manifest } = config as Config & {
    [INSTRUMENTATION]?: InstrumentationManifest;
  };
  const registration = manifest?.registrations.find(
    ({ kind, id }) => kind === node.registration.kind && id === node.registration.id
  );
  if (!registration) return;

  const { nodeId } = node;
  if (!nodeId || !sourceMap?.nodes || !Object.hasOwn(sourceMap.nodes, nodeId)) return;

  const names =
    registration.props === 'manual'
      ? new Set([...Object.keys(node.props.content), ...Object.keys(slotProps)])
      : registration.props;
  const props: [string, InspectionPropertyAttributes][] = [];
  for (const prop of names) {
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

  return {
    [INSTRUMENTATION_PROP]: {
      root: { 'data-contentful-node-id': nodeId },
      props: Object.fromEntries(props),
    },
  };
}
