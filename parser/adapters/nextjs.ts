import { ts } from "ts-morph";
import type { Route } from "../result.ts";
import { bindingNames, locate, prefixOf, type Classified, type FrameworkDefinition } from "./framework.ts";
import { reactRole } from "./react.ts";

const APP_FILE = /^(page|layout|route|template|loading|error|global-error|not-found|default)\.[jt]sx?$/;
// Mirrors Next's own matcher: robots and manifest count only at the app root.
const ROOT_METADATA_FILE = /^(?:robots|manifest)\.[jt]sx?$/;
const METADATA_FILE = /^(?:sitemap|(?:icon|apple-icon|opengraph-image|twitter-image)\d?)\.[jt]sx?$/;
const PAGES_FILE = /\.[jt]sx?$/;
const ROOT_FILE = /^(middleware|proxy|instrumentation)\.[jt]s$/;
const CONFIG_FILE = /^next\.config\.[cm]?[jt]s$/;
const HTTP_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"]);
const ROUTE_GROUP = /^\(.+\)$/;
const INTERCEPTING = /^\(\.{1,3}\)/;
// Each of these changes which URL a file serves, or which files are routes at all.
const CONFIG_CHANGES_ROUTES = new Set(["basePath", "i18n", "pageExtensions"]);

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((modifier) => modifier.kind === kind) ?? false);
const isExported = (node: ts.Node) => hasModifier(node, ts.SyntaxKind.ExportKeyword);
const isDefault = (node: ts.Node) => hasModifier(node, ts.SyntaxKind.DefaultKeyword);
const isAsync = (node: ts.Node) => hasModifier(node, ts.SyntaxKind.AsyncKeyword);
const isAsyncFunction = (node: ts.Node | undefined) =>
  node !== undefined && (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && isAsync(node);

/** `export *` is left out on purpose: its names can't be read from this file. */
function exportedNames(source: ts.SourceFile) {
  const names = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && isExported(statement) && !isDefault(statement) && statement.name) {
      names.add(statement.name.text);
    } else if (ts.isVariableStatement(statement) && isExported(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        for (const name of bindingNames(declaration.name)) names.add(name);
      }
    } else if (
      ts.isExportDeclaration(statement) &&
      !statement.isTypeOnly &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const element of statement.exportClause.elements) {
        if (!element.isTypeOnly) names.add(element.name.text);
      }
    }
  }
  return names;
}

// Only the file-level directive. A "use server" inside a function body is an
// inline action, which this phase doesn't count.
function hasUseServer(source: ts.SourceFile) {
  for (const statement of source.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) return false;
    if (statement.expression.text === "use server") return true;
  }
  return false;
}

function countServerActions(source: ts.SourceFile) {
  const asyncLocals = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name && statement.body && isAsync(statement)) {
      asyncLocals.add(statement.name.text);
    } else if (ts.isVariableStatement(statement)) {
      for (const { name, initializer } of statement.declarationList.declarations) {
        if (ts.isIdentifier(name) && isAsyncFunction(initializer)) asyncLocals.add(name.text);
      }
    }
  }

  const actions = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && isExported(statement) && statement.body && isAsync(statement)) {
      actions.add(isDefault(statement) ? "default" : (statement.name?.text ?? "default"));
    } else if (ts.isVariableStatement(statement) && isExported(statement)) {
      for (const { name } of statement.declarationList.declarations) {
        if (ts.isIdentifier(name) && asyncLocals.has(name.text)) actions.add(name.text);
      }
    } else if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
      const { expression } = statement;
      if (isAsyncFunction(expression) || (ts.isIdentifier(expression) && asyncLocals.has(expression.text))) {
        actions.add("default");
      }
    } else if (
      ts.isExportDeclaration(statement) &&
      !statement.isTypeOnly &&
      !statement.moduleSpecifier &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const element of statement.exportClause.elements) {
        if (!element.isTypeOnly && asyncLocals.has((element.propertyName ?? element.name).text)) {
          actions.add(element.name.text);
        }
      }
    }
  }
  return actions.size;
}

// A quoted name counts only as a key, so a value like `title: "i18n"` doesn't.
const isRouteConfigKey = (node: ts.Node) => {
  if (ts.isIdentifier(node)) return CONFIG_CHANGES_ROUTES.has(node.text);
  if (!ts.isStringLiteralLike(node) || !CONFIG_CHANGES_ROUTES.has(node.text)) return false;
  const { parent } = node;
  return (
    (ts.isPropertyAssignment(parent) && parent.name === node) ||
    (ts.isElementAccessExpression(parent) && parent.argumentExpression === node)
  );
};

const mentionsRouteConfig = (node: ts.Node): boolean =>
  isRouteConfigKey(node) ||
  (ts.forEachChild(node, (child) => mentionsRouteConfig(child) || undefined) ?? false);

type Reading = { role: string; patterns: { method: string; path: string }[] };

function readAppFile(relative: string, source: ts.SourceFile): Reading | null {
  const segments = relative.split("/");
  const file = segments.pop() ?? "";
  // Underscore folders are private to Next.js and never routed.
  if (segments.some((segment) => segment.startsWith("_"))) return null;
  // No route rows: a generated metadata URL can carry a hash the syntax doesn't state.
  if (METADATA_FILE.test(file) || (segments.length === 0 && ROOT_METADATA_FILE.test(file))) {
    return { role: "metadata", patterns: [] };
  }
  const name = APP_FILE.exec(file)?.[1];
  if (!name) return null;
  if (name !== "page" && name !== "route") return { role: name, patterns: [] };
  if (segments.some((segment) => segment.startsWith("@") || INTERCEPTING.test(segment))) {
    return { role: "slot", patterns: [] };
  }
  // An escaped folder name would need decoding to state its URL.
  if (segments.some((segment) => segment.includes("%"))) return { role: name, patterns: [] };

  const path = `/${segments.filter((segment) => !ROUTE_GROUP.test(segment)).join("/")}`;
  if (name === "page") return { role: "page", patterns: [{ method: "PAGE", path }] };
  const methods = [...exportedNames(source)].filter((exported) => HTTP_METHODS.has(exported));
  return { role: "route", patterns: methods.map((method) => ({ method, path })) };
}

function readPagesFile(relative: string): Reading | null {
  if (!PAGES_FILE.test(relative)) return null;
  const stem = relative.replace(PAGES_FILE, "");
  // A pages/api handler branches on req.method at runtime, so its method can't be read.
  if (stem === "api" || stem.startsWith("api/")) return { role: "route", patterns: [] };
  if (stem === "_app" || stem === "_document") return { role: "layout", patterns: [] };
  if (stem === "_error" || stem === "500") return { role: "error", patterns: [] };
  if (stem === "404") return { role: "not-found", patterns: [] };
  if (stem.includes("%")) return { role: "page", patterns: [] };
  const path = `/${stem.replace(/(?:^|\/)index$/, "")}`;
  return { role: "page", patterns: [{ method: "PAGE", path }] };
}

export const nextjs: FrameworkDefinition = {
  name: "nextjs",
  dependency: "next",
  create(directories, sources) {
    // Next.js ignores src/app and src/pages when either folder exists at the package root.
    const baseOf = new Map(
      directories.map((directory) => {
        const prefix = prefixOf(directory);
        const atRoot = sources.some((path) => path.startsWith(`${prefix}app/`) || path.startsWith(`${prefix}pages/`));
        return [directory, atRoot ? "" : "src/"];
      }),
    );
    const found: (Route & { directory: string })[] = [];
    const unrecoverable = new Set<string>();

    const read = (relative: string, base: string, source: ts.SourceFile) => {
      if (!relative.startsWith(base)) return null;
      const inside = relative.slice(base.length);
      if (inside.startsWith("app/")) return readAppFile(inside.slice(4), source);
      if (inside.startsWith("pages/")) return readPagesFile(inside.slice(6));
      const root = ROOT_FILE.exec(inside)?.[1];
      return root ? { role: root, patterns: [] } : null;
    };

    return {
      inspect(path, source): Classified | null {
        const location = locate(path, directories);
        if (!location) return null;
        const { directory, relative } = location;
        if (CONFIG_FILE.test(relative) && mentionsRouteConfig(source)) unrecoverable.add(directory);

        const reading = read(relative, baseOf.get(directory) ?? "", source);
        if (reading) {
          for (const pattern of reading.patterns) found.push({ ...pattern, file: path, directory });
          return { role: reading.role, units: 1 };
        }
        if (hasUseServer(source)) {
          const units = countServerActions(source);
          if (units > 0) return { role: "server-action", units };
        }
        return reactRole(path, source);
      },
      routes: () =>
        found
          .filter(({ directory }) => !unrecoverable.has(directory))
          .map(({ method, path, file }) => ({ method, path, file })),
    };
  },
};
