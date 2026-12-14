import { readFileSync, realpathSync } from 'node:fs';
import { dirname, sep } from 'node:path';

import ts from 'typescript';

type Value = ts.Expression | ts.FunctionDeclaration;
export type ImportBinding = { from: string; name: string };
type ResolvedValue = Value | ImportBinding;

function localValue(value: ResolvedValue | undefined): Value | undefined {
  return value && 'kind' in value ? value : undefined;
}

export function unwrap(node: ts.Expression): ts.Expression {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isAsExpression(node)
  ) {
    node = node.expression;
  }
  return node;
}

export function propertyName(name: ts.Node | undefined): string | undefined {
  return name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text : undefined;
}

function hasExport(node: ts.HasModifiers): boolean {
  return (
    ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ??
    false
  );
}

function readModule(source: ts.SourceFile) {
  const values = new Map<string, Value>();
  const exported = new Map<string, Value | ts.ExportSpecifier>();
  const imports = new Map<string, ImportBinding>();
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement) && statement.declarationList.flags & ts.NodeFlags.Const) {
      for (const { name, initializer } of statement.declarationList.declarations) {
        if (!ts.isIdentifier(name) || !initializer) continue;
        values.set(name.text, initializer);
        if (hasExport(statement)) exported.set(name.text, initializer);
      }
    } else if (ts.isFunctionDeclaration(statement) && statement.body) {
      if (statement.name) values.set(statement.name.text, statement);
      if (hasExport(statement)) {
        const isDefault = ts
          .getModifiers(statement)
          ?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword);
        const name = isDefault ? 'default' : statement.name?.text;
        if (name) exported.set(name, statement);
      }
    } else if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
      exported.set('default', statement.expression);
    } else if (
      ts.isExportDeclaration(statement) &&
      !statement.isTypeOnly &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const specifier of statement.exportClause.elements) {
        if (!specifier.isTypeOnly) exported.set(specifier.name.text, specifier);
      }
    } else if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const clause = statement.importClause;
      if (!clause || clause.isTypeOnly) continue;
      const from = statement.moduleSpecifier.text;
      if (clause.name) imports.set(clause.name.text, { from, name: 'default' });
      if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const binding of clause.namedBindings.elements) {
          if (!binding.isTypeOnly) {
            imports.set(binding.name.text, {
              from,
              name: (binding.propertyName ?? binding.name).text,
            });
          }
        }
      }
    }
  }
  return { values, exported, imports };
}

function assignmentsByName(source: ts.SourceFile): Map<string, ts.Identifier[]> {
  const names = new Map<string, ts.Identifier[]>();
  function target(node: ts.Node) {
    if (ts.isIdentifier(node)) {
      const identifiers = names.get(node.text);
      if (identifiers) identifiers.push(node);
      else names.set(node.text, [node]);
    } else if (ts.isPropertyAssignment(node)) {
      target(node.initializer);
    } else if (ts.isBindingElement(node)) {
      target(node.name);
    } else if (ts.isBinaryExpression(node)) {
      target(node.left);
    } else if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) {
      ts.forEachChild(node, target);
    }
  }
  function visit(node: ts.Node) {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      target(node.left);
    } else if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken)
    ) {
      target(node.operand);
    } else if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
      const { initializer } = node;
      if (!ts.isVariableDeclarationList(initializer)) target(initializer);
      else if (!(initializer.flags & ts.NodeFlags.BlockScoped)) {
        for (const { name } of initializer.declarations) target(name);
      }
    } else if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      ts.isVariableDeclarationList(node.parent) &&
      !(node.parent.flags & ts.NodeFlags.BlockScoped)
    ) {
      target(node.name);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return names;
}

export class SourceGraph {
  readonly #options: ts.CompilerOptions;
  readonly #modules = new Map<ts.SourceFile, ReturnType<typeof readModule>>();
  readonly #checkers = new Map<ts.SourceFile, ts.TypeChecker>();
  readonly #assignments = new Map<ts.SourceFile, ReturnType<typeof assignmentsByName>>();
  readonly #sources = new Map<string, ts.SourceFile>();
  readonly #resolutionCache: ts.ModuleResolutionCache;

  constructor(entry: string, tsconfig?: string) {
    const defaults = { moduleResolution: ts.ModuleResolutionKind.Bundler, allowJs: true };
    const config = tsconfig ?? ts.findConfigFile(dirname(entry), ts.sys.fileExists);
    const raw = config ? ts.readConfigFile(config, ts.sys.readFile).config : undefined;
    // We need compiler options, not the project's list of input files.
    this.#options =
      raw && config
        ? ts.parseJsonConfigFileContent(
            raw,
            { ...ts.sys, readDirectory: () => [] },
            dirname(config),
            defaults,
            config
          ).options
        : defaults;
    this.#resolutionCache = ts.createModuleResolutionCache(
      dirname(entry),
      (file) => file,
      this.#options
    );
  }

  source(file: string): ts.SourceFile {
    const path = realpathSync(file);
    let source = this.#sources.get(path);
    if (!source) {
      // Source offsets are relative to the text after the UTF-8 BOM.
      const text = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
      source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
      this.#sources.set(path, source);
    }
    return source;
  }

  bindingAt(name: ts.Identifier): ts.Declaration | undefined {
    const source = name.getSourceFile();
    let checker = this.#checkers.get(source);
    if (!checker) {
      // Bind this source alone to distinguish local declarations. Module
      // traversal remains the responsibility of the explicit source graph.
      const options = { noLib: true, noResolve: true, allowJs: true, jsx: ts.JsxEmit.Preserve };
      const host = ts.createCompilerHost(options);
      host.getSourceFile = (file) => (file === source.fileName ? source : undefined);
      checker = ts.createProgram([source.fileName], options, host).getTypeChecker();
      this.#checkers.set(source, checker);
    }
    const symbol =
      ts.isShorthandPropertyAssignment(name.parent) && name === name.parent.name
        ? checker.getShorthandAssignmentValueSymbol(name.parent)
        : checker.getSymbolAtLocation(name);
    return symbol?.declarations?.[0];
  }

  hasStableBinding(node: ts.Node): boolean {
    if (!ts.isFunctionDeclaration(node) && !ts.isBindingElement(node)) return true;
    const { name } = node;
    if (!name || !ts.isIdentifier(name)) return true;
    const source = node.getSourceFile();
    let assignments = this.#assignments.get(source);
    if (!assignments) {
      assignments = assignmentsByName(source);
      this.#assignments.set(source, assignments);
    }
    const assigned = assignments.get(name.text);
    if (!assigned) return true;
    return ts.isBindingElement(node) && assigned.every((target) => this.bindingAt(target) !== node);
  }

  moduleValue(name: ts.Identifier): ResolvedValue | undefined {
    const binding = this.bindingAt(name);
    if (!binding) return;
    if (
      ts.isImportSpecifier(binding) ||
      ts.isImportClause(binding) ||
      (ts.isFunctionDeclaration(binding) && ts.isSourceFile(binding.parent)) ||
      (ts.isVariableDeclaration(binding) &&
        ts.isVariableStatement(binding.parent.parent) &&
        ts.isSourceFile(binding.parent.parent.parent))
    ) {
      return this.#value(name);
    }
    return undefined;
  }

  #module(source: ts.SourceFile) {
    let module = this.#modules.get(source);
    if (!module) {
      module = readModule(source);
      this.#modules.set(source, module);
    }
    return module;
  }

  #imported(
    source: ts.SourceFile,
    binding: ImportBinding,
    seen: Set<ts.Node>
  ): ResolvedValue | undefined {
    const { resolvedModule } = ts.resolveModuleName(
      binding.from,
      source.fileName,
      this.#options,
      ts.sys,
      this.#resolutionCache,
      undefined,
      ts.ModuleKind.ESNext
    );
    if (!resolvedModule) return;
    const target = realpathSync(resolvedModule.resolvedFileName);
    // A symlinked workspace package resolves to its source, even when its
    // import first passed through node_modules.
    if (target.split(sep).includes('node_modules')) {
      return resolvedModule.isExternalLibraryImport &&
        !ts.isExternalModuleNameRelative(binding.from) &&
        !binding.from.startsWith('#')
        ? binding
        : undefined;
    }
    if (/\.d\.[cm]?ts$/.test(target)) return;
    return this.#exported(this.source(target), binding.name, seen);
  }

  importedBinding(name: ts.Identifier): ImportBinding | undefined {
    return this.#module(name.getSourceFile()).imports.get(name.text);
  }

  value(node: Value | undefined): Value | undefined {
    return localValue(this.#value(node));
  }

  exported(source: ts.SourceFile, name: string): Value | undefined {
    return localValue(this.#exported(source, name));
  }

  #value(node: Value | undefined, seen = new Set<ts.Node>()): ResolvedValue | undefined {
    if (!node || ts.isFunctionDeclaration(node)) return node;
    const expression = unwrap(node);
    if (!ts.isIdentifier(expression)) return expression;
    if (seen.has(expression)) return;
    seen.add(expression);
    const source = expression.getSourceFile();
    const imported = this.importedBinding(expression);
    if (imported) return this.#imported(source, imported, seen);
    return this.#value(this.#module(source).values.get(expression.text), seen);
  }

  #exported(
    source: ts.SourceFile,
    name: string,
    seen = new Set<ts.Node>()
  ): ResolvedValue | undefined {
    const node = this.#module(source).exported.get(name);
    if (!node) return;
    if (!ts.isExportSpecifier(node)) return this.#value(node, seen);
    if (seen.has(node)) return;
    seen.add(node);
    const symbol = node.propertyName ?? node.name;
    const { moduleSpecifier } = node.parent.parent;
    if (moduleSpecifier && ts.isStringLiteral(moduleSpecifier)) {
      return this.#imported(source, { from: moduleSpecifier.text, name: symbol.text }, seen);
    }
    return ts.isIdentifier(symbol) ? this.#value(symbol, seen) : undefined;
  }
}
