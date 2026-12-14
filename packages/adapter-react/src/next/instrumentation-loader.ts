import MagicString from 'magic-string';

import { sourceHash, type InstrumentationPlan } from './plan-instrumentation.js';

interface LoaderContext {
  resourcePath: string;
  getOptions(): InstrumentationPlan;
  callback(error: Error | null, source: string, map: ReturnType<MagicString['generateMap']>): void;
}

export default function applyInstrumentation(this: LoaderContext, source: string): void {
  const { hash, insertions } = this.getOptions();
  if (sourceHash(source) !== hash) {
    throw new Error(
      `[Contentful instrumentation] ${this.resourcePath} changed after configuration. Restart the Next.js build.`
    );
  }

  const output = new MagicString(source);
  for (const [offset, text] of insertions) output.appendLeft(offset, text);
  this.callback(
    null,
    output.toString(),
    output.generateMap({ source: this.resourcePath, includeContent: true, hires: true })
  );
}
