import type { PortableRenderNode } from '@contentful/experiences-sdk-core';

export const INSTRUMENTATION = '__contentfulInstrumentation';
export const INSTRUMENTATION_PROP = 'contentfulHtmlAttributes';

export type InspectionPropertyAttributes =
  { 'data-contentful-slot': string } | { 'data-contentful-content-property': string };

/** Value of the optional contentfulHtmlAttributes prop for manual inspection placement. */
export interface ContentfulInspectionAttributes {
  root: { 'data-contentful-node-id': string };
  /** Field and slot markers are available on registered nodes with a source map. */
  props?: Partial<Record<string, InspectionPropertyAttributes>>;
}

export interface InstrumentationManifest {
  registrations: {
    kind: PortableRenderNode['registration']['kind'];
    id: string;
    props: string[] | 'manual';
  }[];
}
