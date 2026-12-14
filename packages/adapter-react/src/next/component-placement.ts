import ts from 'typescript';

import { INSTRUMENTATION_PROP } from '../instrumentation.js';
import { propertyName, unwrap } from './source-graph.js';

export type JsxComponent = ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression;
export type Insertion = [offset: number, text: string];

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
    return { local, names, insertion: [open.end, '{ ' + binding + ' } = {}'] satisfies Insertion };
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
    insertion: [parameter.name.getStart(source) + 1, binding + separator] satisfies Insertion,
  };
}

type Element = NonNullable<ReturnType<typeof element>>;

interface Placement {
  insertions: Insertion[];
  props: string[];
  dependencies: Set<JsxComponent>;
}

export function componentPlacement(
  component: JsxComponent,
  resolveShell: (tag: ts.Identifier) => JsxComponent | undefined,
  bindingAt: (name: ts.Identifier) => ts.Declaration | undefined
): Placement | undefined {
  if (!component.body) return;
  const binding = carrier(component);
  if (!binding) return;
  const { local, names } = binding;
  const insertions = [binding.insertion];
  const props = new Set<string>();
  const dependencies = new Set<JsxComponent>();

  function visitNative({ jsx, opening }: Element) {
    if (!ts.isJsxElement(jsx)) return;
    const usedProps = new Set<string>();
    for (const child of jsx.children) {
      if (ts.isJsxExpression(child) && child.expression) {
        const expression = unwrap(child.expression);
        const declaration = ts.isIdentifier(expression) && bindingAt(expression);
        const name = declaration && names.get(declaration);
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
    if (
      opening.attributes.properties.some(
        (attribute) =>
          ts.isJsxAttribute(attribute) && attribute.name.getText() === INSTRUMENTATION_PROP
      )
    )
      return;
    const target = resolveShell(opening.tagName);
    if (!target) return;
    dependencies.add(target);
    // The shell borrows the outer node's root markers. Field placement stays
    // local to the node receiving the SDK's full payload.
    insertions.push([
      opening.attributes.end,
      ' ' + INSTRUMENTATION_PROP + '={' + local + '?.root && { root: ' + local + '.root }}',
    ]);
  }

  if (insertions.length === 1) return;
  return { insertions, props: [...props], dependencies };
}
