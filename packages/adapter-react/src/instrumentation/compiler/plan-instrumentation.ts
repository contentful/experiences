import ts from 'typescript';

import {
  sourceHash,
  type SourceEditPlan,
  type SourceInsertion,
} from '../../../../../lib/instrumentation/source-edits.js';
import {
  SourceGraph,
  propertyName,
  unwrap,
  type ImportBinding,
} from '../../../../../lib/instrumentation/source-graph.js';
import { INSTRUMENTATION, type InstrumentationManifest } from '../manifest.js';
import { componentPlacement, isFunction, type JsxComponent } from './component-placement.js';
import { mergeHelperDeclaration, type InstrumentationDomTarget } from './external-root.js';
import { isStyledRoot, type StyledFactories } from './styled-root.js';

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
  tsconfig?: string,
  domTargets: readonly InstrumentationDomTarget[] = [],
  styledFactories?: StyledFactories
) {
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

  const manifest: InstrumentationManifest = { registrations: [] };
  const plans = new Map<string, SourceEditPlan>();
  const placements = new Map<JsxComponent, ReturnType<typeof componentPlacement>>();
  const visiting = new Set<JsxComponent>();
  const emitted = new Set<JsxComponent>();
  const sourcesWithMergeHelper = new Set<ts.SourceFile>();
  const fallbacks = new Map<string, ImportBinding>();

  function addInsertions(source: ts.SourceFile, insertions: SourceInsertion[]) {
    let plan = plans.get(source.fileName);
    if (!plan) {
      plan = { hash: sourceHash(source.text), insertions: [] };
      plans.set(source.fileName, plan);
    }
    plan.insertions.push(...insertions);
  }

  function analyze(component: JsxComponent): ReturnType<typeof componentPlacement> {
    if (visiting.has(component) || !graph.hasStableBinding(component)) return;
    if (placements.has(component)) return placements.get(component);
    visiting.add(component);
    const placement = componentPlacement(
      component,
      (tag) => {
        const target = graph.moduleValue(tag);
        if (!target || 'from' in target) return target;
        if (!isFunction(target)) {
          return styledFactories && isStyledRoot(target, graph, styledFactories)
            ? 'styled'
            : undefined;
        }
        const dependency = analyze(target);
        if (!dependency) return;
        if (dependency.manual) return 'manual';
        return dependency.insertions.length
          ? { component: target, props: dependency.props }
          : false;
      },
      graph,
      domTargets
    );
    visiting.delete(component);
    placements.set(component, placement);
    return placement;
  }

  function emit(component: JsxComponent) {
    const placement = placements.get(component);
    if (!placement || placement.manual || emitted.has(component)) return;
    emitted.add(component);
    const source = component.getSourceFile();
    addInsertions(source, placement.insertions);
    if (placement.mergeHelper && !sourcesWithMergeHelper.has(source)) {
      sourcesWithMergeHelper.add(source);
      addInsertions(source, [[source.end, mergeHelperDeclaration(placement.mergeHelper)]]);
    }
    for (const target of placement.fallbacks) {
      fallbacks.set(JSON.stringify([target.from, target.name]), target);
    }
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
      if (placement.manual) {
        manifest.registrations.push({ kind, id, props: 'manual' });
      } else if (placement.insertions.length) {
        emit(component);
        manifest.registrations.push({ kind, id, props: placement.props });
      }
    }
  }
  if (manifest.registrations.length) {
    const source = config.getSourceFile();
    addInsertions(source, [
      [config.getStart(source) + 1, INSTRUMENTATION + ': ' + JSON.stringify(manifest) + ', '],
    ]);
  }
  return { plans, fallbacks: [...fallbacks.values()] };
}
