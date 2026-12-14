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
  domTargets: readonly InstrumentationDomTarget[],
  getMergeHelper: () => string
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
  const sequence =
    ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.CommaToken;
  return {
    insertions: [
      [expression.getStart(), getMergeHelper() + (sequence ? '((' : '(')],
      [
        expression.end,
        (sequence ? ')' : '') + ', ' + JSON.stringify(path) + ', ' + attributes + ')',
      ],
    ],
    fallback: false,
  };
}

const mergeHelperNames = new WeakMap<ts.SourceFile, string>();

export function mergeHelperName(source: ts.SourceFile): string {
  const cached = mergeHelperNames.get(source);
  if (cached) return cached;
  const names = new Set<string>();
  function collect(node: ts.Node) {
    if (ts.isIdentifier(node)) names.add(node.text);
    ts.forEachChild(node, collect);
  }
  collect(source);
  let name = 'mergeContentfulProps';
  while (names.has(name)) name += '_';
  mergeHelperNames.set(source, name);
  return name;
}

export function mergeHelperDeclaration(name: string): string {
  return `\nfunction ${name}(value, path, attributes) {
  if (!attributes) return value;
  const Object = ({}).constructor;
  if (value != null) {
    if (typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
    const descriptors = Object.getOwnPropertyDescriptors(value);
    for (const key of [...Object.getOwnPropertyNames(descriptors), ...Object.getOwnPropertySymbols(descriptors)]) {
      const descriptor = descriptors[key];
      if (!descriptor.enumerable || !("value" in descriptor)) return value;
    }
  }
  if (!path.length) return { ...value, ...attributes };
  const [key, ...rest] = path;
  const { [key]: child, ...siblings } = value ?? {};
  const next = ${name}(child, rest, attributes);
  return Object.is(next, child) ? value : { ...siblings, [key]: next };
}\n`;
}
