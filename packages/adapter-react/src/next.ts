import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import type { NextConfig } from 'next';

import {
  planInstrumentation,
  sourceHash,
  type InstrumentationPlan,
} from './next/plan-instrumentation.js';

export interface ContentfulInstrumentationOptions {
  /** Path relative to the Next.js project directory, or an absolute path. */
  experienceConfig: string;
  /** Emit inspection markers for instances present in the plan's source map. Defaults to true. */
  inspection?: boolean;
  /** Emit the SDK's tracking scope attributes. Defaults to false. */
  tracking?: boolean;
}

/** Apply Contentful's JSX instrumentation during a Next.js Webpack build. */
export function withContentfulInstrumentation(
  nextConfig: NextConfig,
  { experienceConfig, inspection = true, tracking = false }: ContentfulInstrumentationOptions
): NextConfig {
  if (!inspection && !tracking) return nextConfig;

  let plans: Map<string, InstrumentationPlan> | undefined;
  const loader = fileURLToPath(new URL('./next/instrumentation-loader.js', import.meta.url));

  return {
    ...nextConfig,
    webpack(config, context) {
      const configured = nextConfig.webpack ? nextConfig.webpack(config, context) : config;
      const tsconfig = context.config.typescript.tsconfigPath;
      plans ??= planInstrumentation(
        resolve(context.dir, experienceConfig),
        { inspection, tracking },
        tsconfig ? resolve(context.dir, tsconfig) : undefined
      );
      // A component edit or feature toggle can change the generated registry
      // while the config module on disk stays byte-for-byte identical.
      if (configured.cache?.type === 'filesystem') {
        const version = sourceHash(JSON.stringify([...plans]));
        configured.cache.version = (configured.cache.version ?? '') + ':contentful:' + version;
      }
      for (const [file, plan] of plans) {
        configured.module.rules.push({
          include: (resource: string) => resource === file,
          enforce: 'pre',
          use: [{ loader, options: plan }],
        });
      }
      return configured;
    },
  };
}
