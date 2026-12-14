import ts from 'typescript';

import type { SourceInsertion } from '../../../../../lib/instrumentation/source-edits.js';
import type { ImportBinding } from '../../../../../lib/instrumentation/source-graph.js';

type DomPropSelector = (props: never) => unknown;
export type DomTargets = Readonly<
  Record<string, Readonly<Record<string, boolean | DomPropSelector>>>
>;

export interface InstrumentationDomTarget {
  from: string;
  /** Imported export name, or "default" for a default import. */
  export: string;
  /** Direct by default. A path routes the attributes through a nested prop. */
  via?: false | readonly [string, ...string[]];
}

export function resolveDomTargets(domTargets: DomTargets = {}): InstrumentationDomTarget[] {
  const rules: InstrumentationDomTarget[] = [];
  for (const [from, exports] of Object.entries(domTargets)) {
    for (const [name, target] of Object.entries(exports)) {
      if (typeof target === 'boolean') {
        rules.push({ from, export: name, via: target ? undefined : false });
        continue;
      }

      const paths = new WeakMap<object, readonly string[]>();
      function proxyFor(path: readonly string[]): object {
        const proxy = new Proxy(
          {},
          {
            get: (_target, key) => (typeof key === 'string' ? proxyFor([...path, key]) : undefined),
          }
        );
        paths.set(proxy, path);
        return proxy;
      }

      const selected = target(proxyFor([]) as never);
      const path = selected && typeof selected === 'object' ? paths.get(selected) : undefined;
      const [prop, ...rest] = path ?? [];
      if (!prop || prop === 'children' || prop === 'ref' || prop === 'key' || rest.includes('')) {
        throw new TypeError(
          `[Contentful instrumentation] domTargets selector for ${from}#${name} must return a DOM prop path, such as props.slotProps?.root.`
        );
      }
      rules.push({ from, export: name, via: [prop, ...rest] });
    }
  }
  return rules;
}

type OpeningElement = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

export function externalRootPlacement(
  opening: OpeningElement,
  target: ImportBinding,
  attributes: string,
  domTargets: readonly InstrumentationDomTarget[]
): { insertions: SourceInsertion[]; fallback: boolean } | undefined {
  // React's control components do not have a DOM root.
  if (/^(react|react-dom)(\/|$)/.test(target.from)) return;
  const rule = domTargets.find(
    ({ from, export: name }) => from === target.from && name === target.name
  );
  const via = rule?.via;
  if (via === false) return { insertions: [], fallback: false };
  if (via === undefined) {
    return {
      insertions: [[opening.attributes.end, ' {...' + attributes + '}']],
      fallback: rule === undefined,
    };
  }

  const [prop, ...path] = via;
  const existing = opening.attributes.properties.filter(
    (attribute): attribute is ts.JsxAttribute =>
      ts.isJsxAttribute(attribute) &&
      ts.isIdentifier(attribute.name) &&
      attribute.name.text === prop
  );
  // A spread may provide the same prop. Leave the call unchanged instead of
  // guessing which configuration to merge with or overwriting its siblings.
  if (existing.length > 1 || opening.attributes.properties.some(ts.isJsxSpreadAttribute)) return;

  if (!existing.length) {
    const value = via.reduceRight(
      (inner, key) => '{[' + JSON.stringify(key) + ']:' + inner + '}',
      attributes
    );
    return {
      insertions: [[opening.attributes.end, ' {...(' + attributes + ' && ' + value + ')}']],
      fallback: false,
    };
  }

  const initializer = existing[0]?.initializer;
  const expression = initializer && ts.isJsxExpression(initializer) && initializer.expression;
  if (!expression) return;
  return {
    insertions: [
      [expression.getStart(), mergePropExpression(path) + '(('],
      [expression.end, '), ' + attributes + ')'],
    ],
    fallback: false,
  };
}

// The original attribute expression remains a single argument at its authored
// position. Copy only the objects on the path and keep unsupported values as-is.
function mergePropExpression(path: readonly string[]): string {
  return `((value, attributes) => {
    if (!attributes) return value;
    const Object = ({}).constructor;
    function merge(current, path) {
      if (current != null) {
        if (typeof current !== "object") return current;
        if (Object.getPrototypeOf(current) !== Object.prototype) return current;
        const descriptors = Object.getOwnPropertyDescriptors(current);
        for (const key of [...Object.getOwnPropertyNames(descriptors), ...Object.getOwnPropertySymbols(descriptors)]) {
          const descriptor = descriptors[key];
          if (!descriptor.enumerable || !("value" in descriptor)) return current;
        }
      }
      if (!path.length) return { ...current, ...attributes };
      const [key, ...rest] = path;
      const { [key]: child, ...siblings } = current ?? {};
      const next = merge(child, rest);
      return Object.is(next, child) ? current : { ...siblings, [key]: next };
    }
    return merge(value, ${JSON.stringify(path)});
  })`;
}
