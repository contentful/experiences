import ts from 'typescript';

import { unwrap, type SourceGraph } from '../../../../../lib/instrumentation/source-graph.js';

export type StyledFactories = Readonly<Record<string, readonly string[]>>;

function isIntrinsicName(name: string): boolean {
  return /^[a-z][A-Za-z0-9-]*$/.test(name);
}

export function hasStaticStyledTarget(attributes: ts.JsxAttributes): boolean {
  return attributes.properties.every((attribute) => {
    if (ts.isJsxSpreadAttribute(attribute)) return false;
    if (!ts.isIdentifier(attribute.name) || attribute.name.text !== 'as') return true;
    const value = attribute.initializer;
    const target =
      value && ts.isJsxExpression(value) && value.expression ? unwrap(value.expression) : value;
    return !!target && ts.isStringLiteralLike(target) && isIntrinsicName(target.text);
  });
}

export function isStyledRoot(
  value: ts.Expression,
  graph: SourceGraph,
  styledFactories: StyledFactories
): boolean {
  const styles = ts.isTaggedTemplateExpression(value)
    ? value.tag
    : ts.isCallExpression(value) && !value.questionDotToken
      ? value.expression
      : undefined;
  if (!styles) return false;

  const expression = unwrap(styles);
  const configAccess =
    ts.isCallExpression(expression) && !expression.questionDotToken
      ? unwrap(expression.expression)
      : undefined;
  const configured =
    configAccess &&
    ts.isPropertyAccessExpression(configAccess) &&
    !configAccess.questionDotToken &&
    configAccess.name.text === 'withConfig'
      ? configAccess
      : undefined;
  const builder = configured ? unwrap(configured.expression) : expression;
  if (
    (!ts.isCallExpression(builder) && !ts.isPropertyAccessExpression(builder)) ||
    builder.questionDotToken
  )
    return false;
  const factory = unwrap(builder.expression);
  if (!ts.isIdentifier(factory)) return false;
  const binding = graph.moduleValue(factory);
  if (!binding || !('from' in binding) || !Object.hasOwn(styledFactories, binding.from))
    return false;
  const exports = styledFactories[binding.from];
  if (!Array.isArray(exports) || !exports.includes(binding.name)) return false;

  if (ts.isPropertyAccessExpression(builder)) {
    const tag = builder.name.text;
    return isIntrinsicName(tag) && tag !== 'prototype' && !(tag in Function.prototype);
  }
  const tag = builder.arguments[0] && unwrap(builder.arguments[0]);
  return (
    !!tag &&
    ts.isStringLiteralLike(tag) &&
    isIntrinsicName(tag.text) &&
    builder.arguments.length <= 2
  );
}
