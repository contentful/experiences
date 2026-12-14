import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import type { NextConfig } from 'next';

import { sourceHash, type SourceEditPlan } from '../../../lib/instrumentation/source-edits.js';
import { resolveDomTargets, type DomTargets } from './instrumentation/compiler/external-root.js';
import { planInstrumentation } from './instrumentation/compiler/plan-instrumentation.js';
import type { StyledFactories } from './instrumentation/compiler/styled-root.js';

export interface ContentfulInstrumentationOptions {
  /** Path relative to the Next.js project directory, or an absolute path. */
  experienceConfig: string;
  /**
   * Rules keyed by module and export. Use true for direct forwarding or false to skip.
   * A selector runs once during configuration and returns one static property path.
   * Optional chaining is supported.
   */
  domTargets?: DomTargets;
  /** Map module specifiers to factory export names, using "default" for a default export. */
  styledFactories?: StyledFactories;
}

/** Apply Contentful's JSX instrumentation during a Next.js Webpack build. */
export function withContentfulInstrumentation(
  nextConfig: NextConfig,
  { experienceConfig, domTargets, styledFactories }: ContentfulInstrumentationOptions
): NextConfig {
  const targets = resolveDomTargets(domTargets);
  let plans: Map<string, SourceEditPlan> | undefined;
  const loader = fileURLToPath(new URL('./next/instrumentation-loader.js', import.meta.url));

  return {
    ...nextConfig,
    webpack(config, context) {
      const configured = nextConfig.webpack ? nextConfig.webpack(config, context) : config;
      if (!plans) {
        const tsconfig = context.config.typescript.tsconfigPath;
        const result = planInstrumentation(
          resolve(context.dir, experienceConfig),
          tsconfig ? resolve(context.dir, tsconfig) : undefined,
          targets,
          styledFactories
        );
        plans = result.plans;
        for (const { from, name } of result.fallbacks) {
          console.warn(
            `[Contentful instrumentation] No domTargets rule for ${from}#${name}. Forwarding inspection attributes directly. The library must forward them to a DOM element.`
          );
        }
      }
      // A component edit can change the generated registry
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
