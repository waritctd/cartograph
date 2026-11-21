import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { ts } from "ts-morph";
import { bindingNames } from "./adapters/framework.ts";
import { detectAdapter } from "./adapters/index.ts";
import { compare, computeFan, dedupeEdges, type RawEdge } from "./graph.ts";
import { createResolver } from "./resolve.ts";
import type {
  ConfigProblem,
  ExcludedReason,
  ImportKind,
  ImportTally,
  ParseResult,
  SkippedFile,
  UnresolvedImport,
} from "./result.ts";
import { walkRepository, type Walk } from "./walk.ts";

type FoundImport = {
  specifier: string;
  line: number;
  kind: ImportKind;
  typeOnly: boolean;
  literal: boolean;
  /** From a `createRequire` rooted somewhere other than this file. */
  foreignBase: boolean;
};

type ReadFile = {
  path: string;
  lines: number;
  sha256: string;
  imports: FoundImport[];
  commonjsExports: string[];
  role: string | null;
  roleUnits: number;
};

/** Pass a walk of the same directory to report file selection as its own step. */
export function parseRepository(directory: string, existingWalk?: Walk): ParseResult {
  const root = realpathSync(directory);
  const walk = existingWalk ?? walkRepository(root);
  const skipped: SkippedFile[] = [...walk.skipped];
  const read: ReadFile[] = [];
  const adapterProblems: ConfigProblem[] = [];
  // Detected first so each syntax tree is inspected once and then released.
  const adapter = detectAdapter(root, walk.manifests, walk.sources, adapterProblems);

  for (const path of walk.sources) {
    let content: Buffer;
    try {
      content = readFileSync(join(root, path));
    } catch {
      skipped.push({ path, reason: "unreadable" });
      continue;
    }
    if (content.includes(0)) {
      skipped.push({ path, reason: "binary" });
      continue;
    }
    const text = content.toString("utf8");
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    const classified = adapter.inspect(path, source);
    read.push({
      path,
      lines: countLines(text),
      sha256: createHash("sha256").update(content).digest("hex"),
      ...extractModuleFacts(source),
      role: classified?.role ?? null,
      roleUnits: classified?.units ?? 0,
    });
  }

  const { resolveImport, problems } = createResolver({
    root,
    parsed: new Set(read.map((file) => file.path)),
    skipped: new Map(skipped.map((file) => [file.path, file.reason])),
    tsconfigs: walk.tsconfigs,
    manifests: walk.manifests,
  });
  // The resolver reads some of the same manifests, so a broken one is reported once.
  for (const problem of adapterProblems) {
    if (!problems.some(({ path }) => path === problem.path)) problems.push(problem);
  }

  const tally = {
    import: emptyTally(),
    reexport: emptyTally(),
    dynamic: emptyTally(),
    require: emptyTally(),
  } satisfies Record<ImportKind, ImportTally>;
  const excluded: Record<ExcludedReason, number> = {
    "unsupported-extension": 0,
    "declaration-file": 0,
    "too-large": 0,
    binary: 0,
    unreadable: 0,
    symlink: 0,
    "ignored-directory": 0,
  };
  const unresolved: UnresolvedImport[] = [];
  const rawEdges: RawEdge[] = [];

  for (const file of read) {
    for (const found of file.imports) {
      const { specifier, line, kind, typeOnly } = found;
      const counts = tally[kind];
      counts.seen += 1;
      const resolution = found.foreignBase
        ? ({ outcome: "unresolved", reason: "create-require-base" } as const)
        : found.literal
          ? resolveImport(specifier, file.path)
          : ({
              outcome: "unresolved",
              reason: kind === "require" ? "non-literal-require" : "non-literal-dynamic-import",
            } as const);
      counts[resolution.outcome] += 1;
      if (resolution.outcome === "resolved") {
        rawEdges.push({ source: file.path, target: resolution.target, kind, typeOnly });
      } else if (resolution.outcome === "excluded") {
        excluded[resolution.reason] += 1;
      } else if (resolution.outcome === "unresolved") {
        unresolved.push({ file: file.path, line, specifier, kind, reason: resolution.reason });
      }
    }
  }

  const edges = dedupeEdges(rawEdges);
  const paths = read.map((file) => file.path);
  const fan = computeFan(paths, edges);

  return {
    version: 1,
    adapter: adapter.name,
    files: read
      .map(({ path, lines, sha256, role, roleUnits, commonjsExports }) => ({
        path,
        module: moduleOf(path),
        lines,
        sha256,
        fanIn: fan.get(path)?.fanIn ?? 0,
        fanOut: fan.get(path)?.fanOut ?? 0,
        role,
        roleUnits,
        commonjsExports,
      }))
      .sort((a, b) => compare(a.path, b.path)),
    edges,
    routes: adapter.routes(),
    coverage: {
      filesFound: read.length + skipped.length,
      filesParsed: read.length,
      filesSkipped: skipped.length,
      skipped: skipped.sort((a, b) => compare(a.path, b.path)),
      ignoredDirectories: walk.ignoredDirectories.sort(compare),
      imports: tally,
      excluded,
      unresolved: unresolved.sort(
        (a, b) => compare(a.file, b.file) || a.line - b.line || compare(a.specifier, b.specifier),
      ),
      configProblems: problems.sort((a, b) => compare(a.path, b.path)),
    },
  };
}

function extractModuleFacts(source: ts.SourceFile) {
  const found: FoundImport[] = [];
  const exported = new Set<string>();
  const add = (node: ts.Node, specifier: ts.Node, kind: ImportKind, typeOnly: boolean, foreignBase = false) => {
    const literal = ts.isStringLiteralLike(specifier);
    found.push({
      specifier: literal ? specifier.text : specifier.getText(source),
      line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      kind,
      typeOnly,
      literal,
      foreignBase,
    });
  };

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      add(node, node.moduleSpecifier, "import", isTypeOnlyImport(node));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      add(node, node.moduleSpecifier, "reexport", isTypeOnlyExport(node));
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0
    ) {
      add(node, node.arguments[0], "dynamic", false);
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "require" &&
      node.arguments.length > 0
    ) {
      const loader = loaderOf(node, "require");
      if (loader !== "shadowed") add(node, node.arguments[0], "require", false, loader === "foreign-base");
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      readCommonjsExport(node, exported);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { imports: found, commonjsExports: [...exported].sort(compare) };
}

const isModuleExports = (node: ts.Node) =>
  ts.isPropertyAccessExpression(node) &&
  ts.isIdentifier(node.expression) &&
  node.expression.text === "module" &&
  node.name.text === "exports" &&
  !isShadowed(node, "module");

const isExportsObject = (node: ts.Node) =>
  isModuleExports(node) || (ts.isIdentifier(node) && node.text === "exports" && !isShadowed(node, "exports"));

function readCommonjsExport({ left, right }: ts.BinaryExpression, exported: Set<string>) {
  if (isModuleExports(left)) {
    // Replacing the object discards anything attached to the old one.
    exported.clear();
    if (!ts.isObjectLiteralExpression(right)) return;
    for (const property of right.properties) {
      // A spread or computed key has no name readable from syntax.
      if (property.name && (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name))) {
        exported.add(property.name.text);
      }
    }
  } else if (ts.isPropertyAccessExpression(left) && isExportsObject(left.expression)) {
    exported.add(left.name.text);
  } else if (
    ts.isElementAccessExpression(left) &&
    isExportsObject(left.expression) &&
    ts.isStringLiteralLike(left.argumentExpression)
  ) {
    exported.add(left.argumentExpression.text);
  }
}

type Loader = "node" | "shadowed" | "foreign-base";

// A bundle's `function (require, module, exports)` is not Node's loader, so its
// calls are not edges. `createRequire` is the real loader under a local name.
function loaderOf(node: ts.Node, name: string): Loader {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (ts.isFunctionLike(scope) && scope.parameters.some((p) => bindingNames(p.name).includes(name))) {
      return "shadowed";
    }
    if (ts.isBlock(scope) || ts.isSourceFile(scope) || ts.isModuleBlock(scope)) {
      for (const statement of scope.statements) {
        const loader = declaredLoader(statement, name);
        if (loader) return loader;
      }
    }
  }
  return "node";
}

const isShadowed = (node: ts.Node, name: string) => loaderOf(node, name) !== "node";

function declaredLoader(statement: ts.Statement, name: string): Loader | null {
  if (ts.isFunctionDeclaration(statement)) {
    return statement.name?.text === name && statement.body !== undefined ? "shadowed" : null;
  }
  if (!ts.isVariableStatement(statement)) return null;
  if (statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DeclareKeyword)) return null;
  for (const { name: bound, initializer } of statement.declarationList.declarations) {
    if (!bindingNames(bound).includes(name)) continue;
    if (!ts.isIdentifier(bound) || !isCreateRequire(initializer)) return "shadowed";
    return isCurrentFile(initializer.arguments[0]) ? "node" : "foreign-base";
  }
  return null;
}

const isCurrentFile = (node: ts.Expression | undefined) =>
  node !== undefined &&
  ((ts.isIdentifier(node) && node.text === "__filename") ||
    (ts.isPropertyAccessExpression(node) &&
      ts.isMetaProperty(node.expression) &&
      node.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
      node.name.text === "url"));

const NODE_MODULE = new Set(["module", "node:module"]);

const resolvingLoader = new WeakSet<ts.Node>();

function isNodeModuleRequire(node: ts.Node | undefined) {
  if (
    !node ||
    !ts.isCallExpression(node) ||
    !ts.isIdentifier(node.expression) ||
    node.expression.text !== "require" ||
    node.arguments.length !== 1 ||
    !ts.isStringLiteralLike(node.arguments[0]) ||
    !NODE_MODULE.has(node.arguments[0].text)
  ) {
    return false;
  }
  // `var require = m.createRequire(x); var m = require("module")` defines itself,
  // so a binding that depends on its own answer is not Node's loader.
  if (resolvingLoader.has(node)) return false;
  resolvingLoader.add(node);
  try {
    return loaderOf(node, "require") === "node";
  } finally {
    resolvingLoader.delete(node);
  }
}

/** The file-level names that really are Node's `createRequire` or its module. */
function nodeModuleBindings(source: ts.SourceFile) {
  const factories = new Set<string>();
  const namespaces = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      if (!NODE_MODULE.has(statement.moduleSpecifier.text)) continue;
      const clause = statement.importClause;
      if (clause?.name) namespaces.add(clause.name.text);
      const named = clause?.namedBindings;
      if (named && ts.isNamespaceImport(named)) namespaces.add(named.name.text);
      if (named && ts.isNamedImports(named)) {
        for (const element of named.elements) {
          if ((element.propertyName ?? element.name).text === "createRequire") factories.add(element.name.text);
        }
      }
    } else if (ts.isVariableStatement(statement)) {
      for (const { name, initializer } of statement.declarationList.declarations) {
        if (!isNodeModuleRequire(initializer)) continue;
        if (ts.isIdentifier(name)) namespaces.add(name.text);
        if (!ts.isObjectBindingPattern(name)) continue;
        for (const element of name.elements) {
          const key = element.propertyName ?? element.name;
          if (ts.isIdentifier(key) && key.text === "createRequire" && ts.isIdentifier(element.name)) {
            factories.add(element.name.text);
          }
        }
      }
    }
  }
  return { factories, namespaces };
}

const bindsName = (statement: ts.Statement, name: string) =>
  ts.isFunctionDeclaration(statement)
    ? statement.name?.text === name
    : ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.some((declaration) => bindingNames(declaration.name).includes(name));

function isReboundLocally(node: ts.Identifier) {
  for (let scope = node.parent; scope && !ts.isSourceFile(scope); scope = scope.parent) {
    if (ts.isFunctionLike(scope) && scope.parameters.some((p) => bindingNames(p.name).includes(node.text))) return true;
    if ((ts.isBlock(scope) || ts.isModuleBlock(scope)) && scope.statements.some((s) => bindsName(s, node.text))) {
      return true;
    }
  }
  return false;
}

function isCreateRequire(node: ts.Expression | undefined): node is ts.CallExpression {
  if (!node || !ts.isCallExpression(node)) return false;
  const callee = node.expression;
  const { factories, namespaces } = nodeModuleBindings(node.getSourceFile());
  if (ts.isIdentifier(callee)) return factories.has(callee.text) && !isReboundLocally(callee);
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== "createRequire") return false;
  const owner = callee.expression;
  return isNodeModuleRequire(owner) || (ts.isIdentifier(owner) && namespaces.has(owner.text) && !isReboundLocally(owner));
}

function isTypeOnlyImport(node: ts.ImportDeclaration) {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.phaseModifier === ts.SyntaxKind.TypeKeyword) return true;
  const named = clause.namedBindings;
  return (
    !clause.name &&
    named !== undefined &&
    ts.isNamedImports(named) &&
    named.elements.length > 0 &&
    named.elements.every((element) => element.isTypeOnly)
  );
}

function isTypeOnlyExport(node: ts.ExportDeclaration) {
  if (node.isTypeOnly) return true;
  const clause = node.exportClause;
  return (
    clause !== undefined &&
    ts.isNamedExports(clause) &&
    clause.elements.length > 0 &&
    clause.elements.every((element) => element.isTypeOnly)
  );
}

const emptyTally = (): ImportTally => ({
  seen: 0,
  resolved: 0,
  external: 0,
  excluded: 0,
  unresolved: 0,
});

function countLines(text: string) {
  if (text === "") return 0;
  const breaks = text.match(/\r\n|\r|\n/g)?.length ?? 0;
  return /[\r\n]$/.test(text) ? breaks : breaks + 1;
}

function moduleOf(path: string) {
  const at = path.lastIndexOf("/");
  return at === -1 ? "." : path.slice(0, at);
}
