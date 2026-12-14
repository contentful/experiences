import type { SourceMap } from 'magic-string';

import {
  applySourceEdits,
  type SourceEditPlan,
} from '../../../../lib/instrumentation/source-edits.js';

interface LoaderContext {
  resourcePath: string;
  getOptions(): SourceEditPlan;
  callback(error: Error | null, source: string, map: SourceMap): void;
}

export default function applyInstrumentation(this: LoaderContext, source: string): void {
  const result = applySourceEdits(source, this.resourcePath, this.getOptions());
  if (!result) {
    throw new Error(
      `[Contentful instrumentation] ${this.resourcePath} changed after configuration. Restart the Next.js build.`
    );
  }
  this.callback(null, result.source, result.map);
}
