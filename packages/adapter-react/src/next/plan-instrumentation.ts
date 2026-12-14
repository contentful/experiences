import { createHash } from 'node:crypto';

import ts from 'typescript';

import { INSTRUMENTATION, type InstrumentationManifest } from '../instrumentation.js';
import {
  componentPlacement,
  isFunction,
  type Insertion,
  type JsxComponent,
} from './component-placement.js';
import { SourceGraph, propertyName, unwrap } from './source-graph.js';

export interface InstrumentationPlan {
  hash: string;
  insertions: Insertion[];
}

export function sourceHash(source: string): string {
  return createHash('sha256').update(source).digest('hex');
}

function property(object: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  for (const member of object.properties) {
    if (propertyName(member.name) !== name) continue;
    if (ts.isPropertyAssignment(member)) return unwrap(member.initializer);
    if (ts.isShorthandPropertyAssignment(member)) return member.name;
  }
  return undefined;
}

function objectLiteral(value: ts.Node | undefined): ts.ObjectLiteralExpression | undefined {
  if (!value || !ts.isObjectLiteralExpression(value)) return;
  const names = new Set<string>();
  for (const member of value.properties) {
    const name = propertyName(member.name);
    if (!name || name === '__proto__' || names.has(name)) return;
    names.add(name);
  }
  return value;
}

export function planInstrumentation(
  file: string,
  features: Pick<InstrumentationManifest, 'inspection' | 'tracking'>,
  tsconfig?: string
): Map<string, InstrumentationPlan> {
  const graph = new SourceGraph(file, tsconfig);
  const entry = graph.source(file);
  const config = objectLiteral(
    graph.exported(entry, 'experienceConfig') ?? graph.exported(entry, 'default')
  );
  if (!config || property(config, INSTRUMENTATION)) {
    throw new Error(
      '[Contentful instrumentation] Expected a static experienceConfig object in ' + file
    );
  }

  const manifest: InstrumentationManifest = { ...features, registrations: [] };
  const plans = new Map<string, InstrumentationPlan>();
  const placements = new Map<JsxComponent, ReturnType<typeof componentPlacement>>();
  const visiting = new Set<JsxComponent>();
  const emitted = new Set<JsxComponent>();

  function addInsertions(source: ts.SourceFile, insertions: Insertion[]) {
    let plan = plans.get(source.fileName);
    if (!plan) {
      plan = { hash: sourceHash(source.text), insertions: [] };
      plans.set(source.fileName, plan);
    }
    plan.insertions.push(...insertions);
  }

  function analyze(component: JsxComponent): ReturnType<typeof componentPlacement> {
    if (
      visiting.has(component) ||
      !/\.[jt]sx$/.test(component.getSourceFile().fileName) ||
      !graph.hasStableBinding(component)
    )
      return;
    if (placements.has(component)) return placements.get(component);
    visiting.add(component);
    const placement = componentPlacement(
      component,
      (tag) => {
        const target = graph.moduleValue(tag);
        if (target && isFunction(target) && analyze(target)) return target;
        return undefined;
      },
      (name) => graph.bindingAt(name)
    );
    visiting.delete(component);
    placements.set(component, placement);
    return placement;
  }

  function emit(component: JsxComponent) {
    const placement = placements.get(component);
    if (!placement || emitted.has(component)) return;
    emitted.add(component);
    addInsertions(component.getSourceFile(), placement.insertions);
    for (const dependency of placement.dependencies) emit(dependency);
  }

  for (const [kind, registry] of [
    ['component', 'components'],
    ['experienceTemplate', 'experienceTemplates'],
  ] as const) {
    const entries = objectLiteral(graph.value(property(config, registry)));
    if (!entries) continue;
    for (const member of entries.properties) {
      const id = propertyName(member.name);
      if (!id) continue;
      let value = graph.value(property(entries, id));
      if (value && ts.isCallExpression(value) && ts.isIdentifier(value.expression)) {
        const helper = graph.importedBinding(value.expression);
        const expected = kind === 'component' ? 'defineComponent' : 'defineExperienceTemplate';
        if (
          helper?.from !== '@contentful/experiences-react' ||
          helper.name !== expected ||
          value.arguments.length !== 1
        )
          continue;
        value = graph.value(value.arguments[0]);
      }
      const registration = objectLiteral(value);
      const component = registration ? graph.value(property(registration, 'component')) : value;
      if (!component || !isFunction(component)) continue;
      const placement = analyze(component);
      if (!placement) continue;
      emit(component);
      manifest.registrations.push({ kind, id, props: placement.props });
    }
  }
  if (manifest.registrations.length) {
    const source = config.getSourceFile();
    addInsertions(source, [
      [config.getStart(source) + 1, INSTRUMENTATION + ': ' + JSON.stringify(manifest) + ', '],
    ]);
  }
  return plans;
}
