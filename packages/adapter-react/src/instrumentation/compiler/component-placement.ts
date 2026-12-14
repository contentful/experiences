import ts from 'typescript';

import type { SourceInsertion } from '../../../../../lib/instrumentation/source-edits.js';
import {
  propertyName,
  unwrap,
  type ImportBinding,
  type SourceGraph,
} from '../../../../../lib/instrumentation/source-graph.js';
import { INSTRUMENTATION_PROP } from '../manifest.js';
import {
  externalRootPlacement,
  mergeHelperName,
  type InstrumentationDomTarget,
} from './external-root.js';
import { hasStaticStyledTarget } from './styled-root.js';

export type JsxComponent = ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression;

export function isFunction(node: ts.Node): node is JsxComponent {
  return (
    ts.isArrowFunction(node) || ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)
  );
}

const FALLTHROUGH = 1;
const BREAK = 2;

function returnedExpressions(body: ts.ConciseBody): ts.Expression[] {
  if (!ts.isBlock(body)) return [body];
  const expressions: ts.Expression[] = [];

  function statements(nodes: readonly ts.Statement[]) {
    let flow = FALLTHROUGH;
    for (const statement of nodes) {
      if (!(flow & FALLTHROUGH)) break;
      flow = (flow & ~FALLTHROUGH) | visit(statement);
    }
    return flow;
  }

  function visit(node: ts.Node): number {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return FALLTHROUGH;
    if (ts.isReturnStatement(node)) {
      if (node.expression) expressions.push(node.expression);
      return 0;
    }
    if (ts.isBreakStatement(node)) return node.label ? 0 : BREAK;
    if (ts.isThrowStatement(node) || ts.isContinueStatement(node)) return 0;
    if (ts.isBlock(node)) return statements(node.statements);
    if (ts.isIfStatement(node)) {
      const condition = unwrap(node.expression);
      const thenFlow =
        condition.kind === ts.SyntaxKind.FalseKeyword ? 0 : visit(node.thenStatement);
      const elseFlow =
        condition.kind === ts.SyntaxKind.TrueKeyword
          ? 0
          : node.elseStatement
            ? visit(node.elseStatement)
            : FALLTHROUGH;
      return thenFlow | elseFlow;
    }
    if (ts.isSwitchStatement(node)) {
      const clauses = node.caseBlock.clauses;
      let flow = clauses.some(ts.isDefaultClause) ? 0 : FALLTHROUGH;
      let nextClause = FALLTHROUGH;
      for (const clause of [...clauses].reverse()) {
        const current = statements(clause.statements);
        // A case without a terminating statement continues into the next case.
        nextClause = (current & ~FALLTHROUGH) | (current & FALLTHROUGH ? nextClause : 0);
        flow |= nextClause;
      }
      return flow & (BREAK | FALLTHROUGH) ? FALLTHROUGH : 0;
    }
    if (ts.isTryStatement(node)) {
      const cleanup = node.finallyBlock ? visit(node.finallyBlock) : FALLTHROUGH;
      // An unconditional exit from finally supersedes returns in try and catch.
      if (!(cleanup & FALLTHROUGH)) return cleanup;
      const tryFlow = visit(node.tryBlock);
      const catchFlow = node.catchClause ? visit(node.catchClause.block) : 0;
      return (cleanup & ~FALLTHROUGH) | tryFlow | catchFlow;
    }
    // Other control flow may continue, even when a nested branch exits.
    ts.forEachChild(node, (child) => {
      visit(child);
    });
    return FALLTHROUGH;
  }
  visit(body);
  return expressions;
}

function returnedValues(expression: ts.Expression): ts.Expression[] {
  const value = unwrap(expression);
  if (!ts.isConditionalExpression(value)) return [value];
  const condition = unwrap(value.condition);
  if (condition.kind === ts.SyntaxKind.TrueKeyword) return returnedValues(value.whenTrue);
  if (condition.kind === ts.SyntaxKind.FalseKeyword) return returnedValues(value.whenFalse);
  return [...returnedValues(value.whenTrue), ...returnedValues(value.whenFalse)];
}

function element(value: ts.Expression | ts.JsxChild) {
  if (ts.isJsxSelfClosingElement(value)) return { jsx: value, opening: value };
  if (ts.isJsxElement(value)) return { jsx: value, opening: value.openingElement };
  return undefined;
}

function isNative(tag: ts.JsxTagNameExpression): boolean {
  return ts.isIdentifier(tag) && /^[a-z]/.test(tag.text);
}

function usesInspectionProp(
  body: ts.ConciseBody,
  parameter: ts.ParameterDeclaration | undefined,
  bindingAt: (name: ts.Identifier) => ts.Declaration | undefined
): boolean {
  if (!parameter || parameter.dotDotDotToken) return false;

  function isInspectionKey(expression: ts.Expression) {
    const key = unwrap(expression);
    return ts.isStringLiteralLike(key) && key.text === INSTRUMENTATION_PROP;
  }

  function takesInspectionProp(name: ts.BindingName) {
    return (
      ts.isObjectBindingPattern(name) &&
      name.elements.some((member) => {
        if (member.dotDotDotToken) return false;
        const key = member.propertyName ?? member.name;
        return ts.isComputedPropertyName(key)
          ? isInspectionKey(key.expression)
          : propertyName(key) === INSTRUMENTATION_PROP;
      })
    );
  }

  if (takesInspectionProp(parameter.name)) return true;
  const propsBinding = ts.isIdentifier(parameter.name)
    ? parameter
    : ts.isObjectBindingPattern(parameter.name)
      ? parameter.name.elements.find((member) => member.dotDotDotToken)
      : undefined;
  if (!propsBinding) return false;

  function isProps(expression: ts.Expression | undefined) {
    let value = expression && unwrap(expression);
    while (value && ts.isNonNullExpression(value)) value = unwrap(value.expression);
    return value && ts.isIdentifier(value) && bindingAt(value) === propsBinding;
  }

  function visit(node: ts.Node): true | undefined {
    if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === INSTRUMENTATION_PROP &&
      isProps(node.expression)
    )
      return true;
    if (
      ts.isElementAccessExpression(node) &&
      isInspectionKey(node.argumentExpression) &&
      isProps(node.expression)
    )
      return true;
    if (
      ts.isVariableDeclaration(node) &&
      takesInspectionProp(node.name) &&
      isProps(node.initializer)
    ) {
      return true;
    }
    return ts.forEachChild(node, visit);
  }

  return visit(body) === true;
}

function carrier(component: JsxComponent) {
  if (component.parameters.length > 1 || component.asteriskToken) return undefined;
  const source = component.getSourceFile();
  let local = INSTRUMENTATION_PROP;
  while (source.text.includes(local)) local += '_';
  const binding = INSTRUMENTATION_PROP + ': ' + local;
  const names = new Map<ts.Declaration, string>();
  const parameter = component.parameters[0];
  if (!parameter) {
    const open = component
      .getChildren(source)
      .find((token) => token.kind === ts.SyntaxKind.OpenParenToken);
    if (!open) return undefined;
    return {
      local,
      names,
      insertion: [open.end, '{ ' + binding + ' } = {}'] satisfies SourceInsertion,
    };
  }
  if (parameter.dotDotDotToken || !ts.isObjectBindingPattern(parameter.name)) return undefined;
  for (const member of parameter.name.elements) {
    if (member.dotDotDotToken) continue;
    const name = propertyName(member.propertyName ?? member.name);
    if (!name || name === INSTRUMENTATION_PROP) return undefined;
    if (ts.isIdentifier(member.name)) names.set(member, name);
  }
  const separator = parameter.name.elements.length ? ', ' : '';
  return {
    local,
    names,
    insertion: [parameter.name.getStart(source) + 1, binding + separator] satisfies SourceInsertion,
  };
}

type Element = NonNullable<ReturnType<typeof element>>;

interface AutomaticPlacement {
  manual?: false;
  insertions: SourceInsertion[];
  props: string[];
  dependencies: Set<JsxComponent>;
  fallbacks: ImportBinding[];
  mergeHelper?: string;
}

type Placement = AutomaticPlacement | { manual: true };

type LocalRoot = { component: JsxComponent; props: readonly string[] };

export function componentPlacement(
  component: JsxComponent,
  resolveRoot: (
    tag: ts.Identifier
  ) => LocalRoot | ImportBinding | 'manual' | 'styled' | false | undefined,
  graph: SourceGraph,
  domTargets: readonly InstrumentationDomTarget[]
): Placement | undefined {
  if (!component.body) return;
  if (
    usesInspectionProp(component.body, component.parameters[0], (name) => graph.bindingAt(name))
  ) {
    return { manual: true };
  }
  if (!/\.[jt]sx$/.test(component.getSourceFile().fileName)) return;
  const binding = carrier(component);
  if (!binding) return;
  const { local, names } = binding;
  const insertions = [binding.insertion];
  const props = new Set<string>();
  const dependencies = new Set<JsxComponent>();
  const fallbacks: ImportBinding[] = [];
  let mergeHelper: string | undefined;

  function directProp(value: ts.Expression): string | undefined {
    const expression = unwrap(value);
    if (!ts.isIdentifier(expression)) return;
    const declaration = graph.bindingAt(expression);
    if (!declaration || !names.has(declaration) || !graph.hasStableBinding(declaration)) return;
    return names.get(declaration);
  }

  function visitNative({ jsx, opening }: Element) {
    if (!ts.isJsxElement(jsx)) return;
    const usedProps = new Set<string>();
    for (const child of jsx.children) {
      if (ts.isJsxExpression(child) && child.expression) {
        const name = directProp(child.expression);
        if (name) usedProps.add(name);
      }
    }
    // A single carrier cannot unambiguously identify several props on one element.
    if (usedProps.size === 1) {
      for (const name of usedProps) {
        props.add(name);
        insertions.push([
          opening.attributes.end,
          ' {...' + local + '?.props?.[' + JSON.stringify(name) + ']}',
        ]);
      }
    }
    for (const child of jsx.children) {
      const nested = element(child);
      if (nested && isNative(nested.opening.tagName)) visitNative(nested);
    }
  }

  function forwardedMarkers({ jsx, opening }: Element, childProps: readonly string[]): string {
    const entries: string[] = [];
    for (const childProp of childProps) {
      if (childProp === 'key' || childProp === 'ref') continue;
      if (childProp === 'children' && ts.isJsxElement(jsx) && jsx.children.length) continue;
      const attributes = opening.attributes.properties.filter(
        (attribute): attribute is ts.JsxAttribute =>
          ts.isJsxAttribute(attribute) && propertyName(attribute.name) === childProp
      );
      if (attributes.length !== 1) continue;
      const value = attributes[0]?.initializer;
      if (!value || !ts.isJsxExpression(value) || !value.expression) continue;
      const parentProp = directProp(value.expression);
      if (!parentProp) continue;
      props.add(parentProp);
      entries.push(
        '[' +
          JSON.stringify(childProp) +
          ']: ' +
          local +
          '.props?.[' +
          JSON.stringify(parentProp) +
          ']'
      );
    }
    return entries.length ? ', props: { ' + entries.join(', ') + ' }' : '';
  }

  for (const value of returnedExpressions(component.body).flatMap(returnedValues)) {
    if (value.kind === ts.SyntaxKind.NullKeyword) continue;
    const root = element(value);
    // Drop the whole placement if any possible root cannot safely carry it.
    if (!root) return;
    const { opening } = root;
    if (isNative(opening.tagName)) {
      insertions.push([opening.attributes.end, ' {...' + local + '?.root}']);
      visitNative(root);
      continue;
    }
    if (!ts.isIdentifier(opening.tagName)) return;
    const target = resolveRoot(opening.tagName);
    if (target === false) continue;
    if (!target) return;
    if (target === 'styled') {
      if (!hasStaticStyledTarget(opening.attributes)) return;
      insertions.push([opening.attributes.end, ' {...' + local + '?.root}']);
      continue;
    }
    if (target !== 'manual' && 'from' in target) {
      const external = externalRootPlacement(
        opening,
        target,
        local + '?.root',
        domTargets,
        () => (mergeHelper ??= mergeHelperName(component.getSourceFile()))
      );
      if (!external) return;
      insertions.push(...external.insertions);
      if (external.fallback) fallbacks.push(target);
      continue;
    }
    const attributes = opening.attributes.properties;
    if (
      attributes.some(
        (attribute) =>
          ts.isJsxAttribute(attribute) && attribute.name.getText() === INSTRUMENTATION_PROP
      )
    )
      continue;
    const spread = attributes.some(ts.isJsxSpreadAttribute);
    if (target === 'manual' && spread) continue;
    if (target !== 'manual') dependencies.add(target.component);

    const markers = target !== 'manual' && !spread ? forwardedMarkers(root, target.props) : '';
    const forward =
      INSTRUMENTATION_PROP +
      '={' +
      local +
      '?.root && { root: ' +
      local +
      '.root' +
      markers +
      ' }}';
    const first = attributes[0];
    insertions.push(
      spread && first ? [first.getStart(), forward + ' '] : [opening.attributes.end, ' ' + forward]
    );
  }

  if (insertions.length === 1) insertions.length = 0;
  return { insertions, props: [...props], dependencies, fallbacks, mergeHelper };
}
