// The output contract. Everything built after the parser reads this shape.

export const IMPORT_KINDS = ["import", "reexport", "dynamic", "require"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export const SKIP_REASONS = [
  "unsupported-extension",
  "declaration-file",
  "too-large",
  "binary",
  "unreadable",
  "symlink",
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export const EXCLUDED_REASONS = [...SKIP_REASONS, "ignored-directory"] as const;
export type ExcludedReason = (typeof EXCLUDED_REASONS)[number];

export const UNRESOLVED_REASONS = [
  "file-not-found",
  "alias-target-not-found",
  "workspace-entry-not-found",
  "subpath-import-not-found",
  "escapes-repository",
  "non-literal-dynamic-import",
  "non-literal-require",
  "create-require-base",
] as const;
export type UnresolvedReason = (typeof UNRESOLVED_REASONS)[number];

export type ParsedFile = {
  path: string;
  /** The file's immediate parent folder, "." at the repository root. */
  module: string;
  lines: number;
  sha256: string;
  fanIn: number;
  fanOut: number;
  /** What the adapter recognised this file as. Null when it has no opinion. */
  role: string | null;
  /** How many of that role the file holds. Zero exactly when role is null. */
  roleUnits: number;
  /** Names read from `exports.x` and `module.exports = { x }`. A bare `module.exports = fn` has none. */
  commonjsExports: string[];
};

export type Edge = {
  source: string;
  target: string;
  kinds: ImportKind[];
  /** True only when every import behind this edge is type-only. */
  typeOnly: boolean;
};

/** Exists only when the method and the full pattern were both read from syntax. */
export type Route = { method: string; path: string; file: string };

export type SkippedFile = { path: string; reason: SkipReason };

export type UnresolvedImport = {
  file: string;
  line: number;
  specifier: string;
  kind: ImportKind;
  reason: UnresolvedReason;
};

export type ImportTally = {
  seen: number;
  resolved: number;
  external: number;
  excluded: number;
  unresolved: number;
};

export type ConfigProblem = { path: string; message: string };

export type Coverage = {
  filesFound: number;
  filesParsed: number;
  filesSkipped: number;
  skipped: SkippedFile[];
  ignoredDirectories: string[];
  imports: Record<ImportKind, ImportTally>;
  excluded: Record<ExcludedReason, number>;
  unresolved: UnresolvedImport[];
  configProblems: ConfigProblem[];
};

export type ParseResult = {
  version: 1;
  adapter: string;
  files: ParsedFile[];
  edges: Edge[];
  routes: Route[];
  coverage: Coverage;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => Number.isInteger(v) && Number(v) >= 0;
const isString = (v: unknown): v is string => typeof v === "string";
const isOneOf = <T extends string>(values: readonly T[], v: unknown): v is T =>
  values.some((value) => value === v);
const isListOf = <T>(v: unknown, item: (x: unknown) => x is T): v is T[] =>
  Array.isArray(v) && v.every(item);

const isFile = (v: unknown): v is ParsedFile =>
  isRecord(v) &&
  isString(v.path) &&
  isString(v.module) &&
  v.module.length > 0 &&
  isCount(v.lines) &&
  isString(v.sha256) &&
  /^[0-9a-f]{64}$/.test(v.sha256) &&
  isCount(v.fanIn) &&
  isCount(v.fanOut) &&
  isCount(v.roleUnits) &&
  isListOf(v.commonjsExports, isString) &&
  (v.role === null ? v.roleUnits === 0 : isString(v.role) && v.roleUnits > 0);

const isKind = (v: unknown): v is ImportKind => isOneOf(IMPORT_KINDS, v);

const isEdge = (v: unknown): v is Edge =>
  isRecord(v) &&
  isString(v.source) &&
  isString(v.target) &&
  isListOf(v.kinds, isKind) &&
  v.kinds.length > 0 &&
  typeof v.typeOnly === "boolean";

const isRoute = (v: unknown): v is Route =>
  isRecord(v) && isString(v.method) && isString(v.path) && v.path.startsWith("/") && isString(v.file);

const isSkipped = (v: unknown): v is SkippedFile =>
  isRecord(v) && isString(v.path) && isOneOf(SKIP_REASONS, v.reason);

const isUnresolved = (v: unknown): v is UnresolvedImport =>
  isRecord(v) &&
  isString(v.file) &&
  isCount(v.line) &&
  isString(v.specifier) &&
  isKind(v.kind) &&
  isOneOf(UNRESOLVED_REASONS, v.reason);

const isProblem = (v: unknown): v is ConfigProblem =>
  isRecord(v) && isString(v.path) && isString(v.message);

const isTally = (v: unknown): v is ImportTally =>
  isRecord(v) &&
  isCount(v.seen) &&
  isCount(v.resolved) &&
  isCount(v.external) &&
  isCount(v.excluded) &&
  isCount(v.unresolved) &&
  v.seen === v.resolved + v.external + v.excluded + v.unresolved;

const isCoverage = (v: unknown): v is Coverage => {
  if (!isRecord(v) || !isRecord(v.imports) || !isRecord(v.excluded)) return false;
  const { imports, excluded } = v;
  return (
    isCount(v.filesFound) &&
    isCount(v.filesParsed) &&
    isCount(v.filesSkipped) &&
    v.filesFound === v.filesParsed + v.filesSkipped &&
    isListOf(v.skipped, isSkipped) &&
    v.skipped.length === v.filesSkipped &&
    isListOf(v.ignoredDirectories, isString) &&
    IMPORT_KINDS.every((kind) => isTally(imports[kind])) &&
    EXCLUDED_REASONS.every((reason) => isCount(excluded[reason])) &&
    isListOf(v.unresolved, isUnresolved) &&
    isListOf(v.configProblems, isProblem)
  );
};

/** Analyses stored before `require` was a kind have no tally for it, and saw none. */
export function withRequireTally(coverage: unknown): unknown {
  if (!isRecord(coverage) || !isRecord(coverage.imports) || coverage.imports.require !== undefined) {
    return coverage;
  }
  const require: ImportTally = { seen: 0, resolved: 0, external: 0, excluded: 0, unresolved: 0 };
  return { ...coverage, imports: { ...coverage.imports, require } };
}

/** Checks shape and the invariants: counts add up, every edge joins two real nodes. */
export function isParseResult(v: unknown): v is ParseResult {
  if (
    !isRecord(v) ||
    v.version !== 1 ||
    !isString(v.adapter) ||
    !isListOf(v.files, isFile) ||
    !isListOf(v.edges, isEdge) ||
    !isListOf(v.routes, isRoute) ||
    !isCoverage(v.coverage)
  ) {
    return false;
  }
  const paths = new Set(v.files.map((file) => file.path));
  return (
    paths.size === v.files.length &&
    v.files.length === v.coverage.filesParsed &&
    v.edges.every((edge) => paths.has(edge.source) && paths.has(edge.target)) &&
    v.routes.every((route) => paths.has(route.file))
  );
}
