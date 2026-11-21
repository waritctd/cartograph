import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { ts } from "ts-morph";
import { detectAdapter } from "./adapter.ts";
import { compare, computeFan, dedupeEdges, type RawEdge } from "./graph.ts";
import { createResolver } from "./resolve.ts";
import type {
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
};

type ReadFile = { path: string; lines: number; sha256: string; imports: FoundImport[] };

/** Pass a walk of the same directory to report file selection as its own step. */
export function parseRepository(directory: string, existingWalk?: Walk): ParseResult {
  const root = realpathSync(directory);
  const walk = existingWalk ?? walkRepository(root);
  const skipped: SkippedFile[] = [...walk.skipped];
  const read: ReadFile[] = [];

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
    read.push({
      path,
      lines: countLines(text),
      sha256: createHash("sha256").update(content).digest("hex"),
      imports: extractImports(path, text),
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
  const adapterProblems: typeof problems = [];
  const adapter = detectAdapter(
    root,
    walk.manifests,
    new Set(read.map((file) => file.path)),
    adapterProblems,
  );
  for (const problem of adapterProblems) {
    if (!problems.some(({ path }) => path === problem.path)) problems.push(problem);
  }

  const tally = {
    import: emptyTally(),
    reexport: emptyTally(),
    dynamic: emptyTally(),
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
      const resolution = found.literal
        ? resolveImport(specifier, file.path)
        : ({ outcome: "unresolved", reason: "non-literal-dynamic-import" } as const);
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
      .map(({ path, lines, sha256 }) => ({
        path,
        module: moduleOf(path),
        lines,
        sha256,
        fanIn: fan.get(path)?.fanIn ?? 0,
        fanOut: fan.get(path)?.fanOut ?? 0,
        role: adapter.classify(path),
      }))
      .sort((a, b) => compare(a.path, b.path)),
    edges,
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

function extractImports(path: string, text: string): FoundImport[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const found: FoundImport[] = [];
  const add = (node: ts.Node, specifier: ts.Node, kind: ImportKind, typeOnly: boolean) => {
    const literal = ts.isStringLiteralLike(specifier);
    found.push({
      specifier: literal ? specifier.text : specifier.getText(source),
      line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      kind,
      typeOnly,
      literal,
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
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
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
