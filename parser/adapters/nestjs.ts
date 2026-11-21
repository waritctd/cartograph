import { ts } from "ts-morph";
import type { Route } from "../result.ts";
import { locate, type FrameworkDefinition } from "./framework.ts";

const ROLE_SUFFIX =
  /\.(controller|gateway|resolver|service|repository|module|entity|dto|guard|interceptor|pipe|filter|middleware|strategy|decorator)\.[cm]?[jt]s$/;
const VERBS = new Map([
  ["Get", "GET"],
  ["Post", "POST"],
  ["Put", "PUT"],
  ["Patch", "PATCH"],
  ["Delete", "DELETE"],
  ["Options", "OPTIONS"],
  ["Head", "HEAD"],
  ["Search", "SEARCH"],
  ["All", "ALL"],
]);
const HARMLESS_CONTROLLER_OPTIONS = new Set(["path", "scope", "durable"]);

/** Local name to real name, so `import { Get as Fetch }` counts and a local `Get` doesn't. */
function nestDecorators(source: ts.SourceFile) {
  const names = new Map<string, string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.moduleSpecifier.text !== "@nestjs/common") continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      names.set(element.name.text, (element.propertyName ?? element.name).text);
    }
  }
  return names;
}

function decoratorsOf(node: ts.HasDecorators, names: ReadonlyMap<string, string>) {
  return (ts.getDecorators(node) ?? []).flatMap(({ expression }) => {
    if (!ts.isCallExpression(expression) || !ts.isIdentifier(expression.expression)) return [];
    const name = names.get(expression.expression.text);
    return name ? [{ name, args: expression.arguments }] : [];
  });
}

/** Null means the value isn't a literal, so the route can't be stated exactly. */
function literalPaths(argument: ts.Expression | undefined): string[] | null {
  if (argument === undefined) return [""];
  if (ts.isStringLiteralLike(argument)) return [argument.text];
  if (!ts.isArrayLiteralExpression(argument) || argument.elements.length === 0) return null;
  const paths: string[] = [];
  for (const element of argument.elements) {
    if (!ts.isStringLiteralLike(element)) return null;
    paths.push(element.text);
  }
  return paths;
}

function controllerPaths(args: readonly ts.Expression[]) {
  if (args.length > 1) return null;
  const [argument] = args;
  if (!argument || !ts.isObjectLiteralExpression(argument)) return literalPaths(argument);

  let path: ts.Expression | undefined;
  for (const property of argument.properties) {
    // A spread could carry a version or host, and both change the route.
    if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) return null;
    if (!HARMLESS_CONTROLLER_OPTIONS.has(property.name.text)) return null;
    if (property.name.text === "path") path = property.initializer;
  }
  return literalPaths(path);
}

const joinPath = (...parts: string[]) =>
  `/${parts.map((part) => part.replace(/^\/+|\/+$/g, "")).filter(Boolean).join("/")}`;

function controllerRoutes(source: ts.SourceFile) {
  const names = nestDecorators(source);
  const patterns: { method: string; controller: string; handler: string }[] = [];
  for (const statement of source.statements) {
    if (!ts.isClassDeclaration(statement)) continue;
    const decorators = decoratorsOf(statement, names);
    const controller = decorators.find(({ name }) => name === "Controller");
    if (!controller || decorators.some(({ name }) => name === "Version")) continue;
    const prefixes = controllerPaths(controller.args);
    if (!prefixes) continue;

    for (const member of statement.members) {
      if (!ts.isMethodDeclaration(member)) continue;
      const onMethod = decoratorsOf(member, names);
      if (onMethod.some(({ name }) => name === "Version")) continue;
      // Stacked mapping decorators overwrite one another, so only one would be real.
      const mappings = onMethod.filter(({ name }) => VERBS.has(name));
      if (mappings.length !== 1) continue;
      const [{ name, args }] = mappings;
      const method = VERBS.get(name);
      const handlers = method && args.length <= 1 ? literalPaths(args[0]) : null;
      if (!method || !handlers) continue;
      for (const prefix of prefixes) {
        for (const handler of handlers) patterns.push({ method, controller: prefix, handler });
      }
    }
  }
  return patterns;
}

type Bootstrap = { prefixes: (string | null)[]; factories: number; rewritten: boolean };

function runsConditionally(call: ts.CallExpression) {
  if (call.questionDotToken || (ts.isPropertyAccessExpression(call.expression) && call.expression.questionDotToken)) {
    return true;
  }
  for (let at: ts.Node = call; at.parent; at = at.parent) {
    const parent = at.parent;
    if (
      ts.isIfStatement(parent) ||
      ts.isConditionalExpression(parent) ||
      ts.isCaseOrDefaultClause(parent) ||
      ts.isIterationStatement(parent, false) ||
      ts.isCatchClause(parent)
    ) {
      return true;
    }
    if (
      ts.isBinaryExpression(parent) &&
      parent.right === at &&
      [
        ts.SyntaxKind.AmpersandAmpersandToken,
        ts.SyntaxKind.BarBarToken,
        ts.SyntaxKind.QuestionQuestionToken,
      ].includes(parent.operatorToken.kind)
    ) {
      return true;
    }
  }
  return false;
}

function readBootstrap(node: ts.Node, into: Bootstrap) {
  if (ts.isIdentifier(node) && node.text === "RouterModule") into.rewritten = true;
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const { name, expression } = node.expression;
    if (name.text === "enableVersioning") into.rewritten = true;
    if (name.text === "create" && ts.isIdentifier(expression) && expression.text === "NestFactory") {
      into.factories += 1;
    }
    if (name.text === "setGlobalPrefix") {
      const [prefix] = node.arguments;
      const exact = node.arguments.length === 1 && ts.isStringLiteralLike(prefix) && !runsConditionally(node);
      into.prefixes.push(exact ? prefix.text : null);
    }
  }
  ts.forEachChild(node, (child) => readBootstrap(child, into));
}

/** The prefix every route shares, or null when no single prefix can be stated. */
function globalPrefix({ prefixes, factories, rewritten }: Bootstrap) {
  if (rewritten) return null;
  if (prefixes.length === 0) return "";
  // With several apps in one package, a prefix set on one doesn't apply to the rest.
  return prefixes.length === 1 && factories === 1 ? prefixes[0] : null;
}

export const nestjs: FrameworkDefinition = {
  name: "nestjs",
  dependency: "@nestjs/core",
  create(directories) {
    const found: (ReturnType<typeof controllerRoutes>[number] & { file: string; directory: string })[] = [];
    const bootstraps = new Map<string, Bootstrap>();

    return {
      inspect(path, source) {
        const location = locate(path, directories);
        if (!location) return null;
        const bootstrap = bootstraps.get(location.directory) ?? { prefixes: [], factories: 0, rewritten: false };
        bootstraps.set(location.directory, bootstrap);
        readBootstrap(source, bootstrap);
        for (const pattern of controllerRoutes(source)) {
          found.push({ ...pattern, file: path, directory: location.directory });
        }
        const role = ROLE_SUFFIX.exec(path)?.[1];
        return role ? { role, units: 1 } : null;
      },
      routes() {
        const routes: Route[] = [];
        for (const { method, controller, handler, file, directory } of found) {
          const bootstrap = bootstraps.get(directory);
          const prefix = bootstrap ? globalPrefix(bootstrap) : null;
          if (prefix !== null) routes.push({ method, path: joinPath(prefix, controller, handler), file });
        }
        return routes;
      },
    };
  },
};
