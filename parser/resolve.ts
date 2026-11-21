import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, matchesGlob, relative, resolve, sep } from "node:path";
import { ts } from "ts-morph";
import type {
  ConfigProblem,
  ExcludedReason,
  SkipReason,
  UnresolvedReason,
} from "./result.ts";

export type Resolution =
  | { outcome: "resolved"; target: string }
  | { outcome: "external" }
  | { outcome: "excluded"; reason: ExcludedReason }
  | { outcome: "unresolved"; reason: UnresolvedReason };

type Config = {
  options: ts.CompilerOptions;
  cache: ts.ModuleResolutionCache;
};

type RepositoryIndex = {
  root: string;
  parsed: ReadonlySet<string>;
  skipped: ReadonlyMap<string, SkipReason>;
  tsconfigs: readonly string[];
  manifests: readonly string[];
};

type Workspace = { directory: string; exports: unknown };

const NO_INPUTS_ERROR = 18003;
const NODE_MODULES = "/node_modules/";

const isFile = (path: string) => existsSync(path) && statSync(path).isFile();

const message = (diagnostic: ts.Diagnostic) =>
  ts.flattenDiagnosticMessageText(diagnostic.messageText, " ");

export function createResolver(index: RepositoryIndex) {
  const { root, parsed, skipped } = index;
  const problems: ConfigProblem[] = [];
  const { workspaces, members } = readWorkspaces(root, index.manifests, problems);
  const manifestDirectories = new Set(index.manifests.map(dirnamePosix));

  const configPaths = new Set(index.tsconfigs);
  const configs = new Map<string, Config>();
  const fallback = createConfig({}, root);

  const configFor = (directory: string): Config => {
    const cached = configs.get(directory);
    if (cached) return cached;
    const own = ["tsconfig.json", "jsconfig.json"]
      .map((name) => (directory === "." ? name : `${directory}/${name}`))
      .find((path) => configPaths.has(path));
    const config = own
      ? loadConfig(root, own, problems)
      : directory === "."
        ? fallback
        : configFor(dirnamePosix(directory));
    configs.set(directory, config);
    return config;
  };

  // A standalone app inside a monorepo (an example, say) installs a package
  // from npm even when a workspace shares its name. That is not an edge.
  const belongsToWorkspace = (directory: string): boolean => {
    if (directory === ".") return true;
    if (manifestDirectories.has(directory)) return members.has(directory);
    return belongsToWorkspace(dirnamePosix(directory));
  };

  const classify = (absolute: string, specifier: string): Resolution => {
    const path = toRepositoryPath(root, absolute);
    if (path === null) {
      return isRelative(specifier)
        ? { outcome: "unresolved", reason: "escapes-repository" }
        : { outcome: "external" };
    }
    if (`/${path}`.includes(NODE_MODULES)) return { outcome: "external" };
    const implementation = implementationOf(path, parsed);
    if (parsed.has(implementation)) return { outcome: "resolved", target: implementation };
    return { outcome: "excluded", reason: skipped.get(path) ?? "ignored-directory" };
  };

  const resolveWorkspaceImport = (
    specifier: string,
    name: string,
    workspace: Workspace,
    from: string,
    { options, cache }: Config,
  ): Resolution => {
    const subpath = `.${specifier.slice(name.length)}`;
    for (const target of exportTargets(workspace.exports, subpath)) {
      const absolute = resolve(workspace.directory, target);
      const found = ts.resolveModuleName(absolute, from, options, ts.sys, cache).resolvedModule;
      if (found) return classify(found.resolvedFileName, specifier);
      if (isFile(absolute)) return classify(absolute, specifier);
    }
    return { outcome: "unresolved", reason: "workspace-entry-not-found" };
  };

  const resolveImport = (specifier: string, fromPath: string): Resolution => {
    // Bundler suffixes like `./a.svg?url` name a file. A leading # is a subpath import.
    const clean = specifier.replace(/(?!^)[?#].*$/, "");
    const from = join(root, fromPath);
    const directory = dirnamePosix(fromPath);
    const config = configFor(directory);
    const { options, cache } = config;
    const aliased = aliasCandidates(clean, options);
    const name = packageName(clean);
    const workspace = workspaces.get(name);

    // Checked before TypeScript, whose answer would change with whether this
    // clone happens to have node_modules installed.
    if (workspace && aliased.length === 0 && belongsToWorkspace(directory)) {
      return resolveWorkspaceImport(clean, name, workspace, from, config);
    }

    const found = ts.resolveModuleName(clean, from, options, ts.sys, cache).resolvedModule;
    if (found) return classify(found.resolvedFileName, clean);

    // TypeScript does not resolve assets, so a literal file on disk is checked next.
    if (isRelative(clean) || clean.startsWith("/")) {
      const literal = clean.startsWith("/") ? clean : resolve(dirname(from), clean);
      if (toRepositoryPath(root, literal) === null) {
        return { outcome: "unresolved", reason: "escapes-repository" };
      }
      return isFile(literal)
        ? classify(literal, clean)
        : { outcome: "unresolved", reason: "file-not-found" };
    }

    if (aliased.length > 0) {
      const hit = aliased.find(isFile);
      return hit
        ? classify(hit, clean)
        : { outcome: "unresolved", reason: "alias-target-not-found" };
    }

    if (clean.startsWith("#")) {
      return { outcome: "unresolved", reason: "subpath-import-not-found" };
    }
    return { outcome: "external" };
  };

  return { resolveImport, problems };
}

const isRelative = (specifier: string) => /^\.\.?(?:\/|$)/.test(specifier);

const packageName = (specifier: string) =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

const dirnamePosix = (path: string) => {
  const at = path.lastIndexOf("/");
  return at === -1 ? "." : path.slice(0, at);
};

function toRepositoryPath(root: string, absolute: string): string | null {
  const path = relative(root, absolute);
  if (path === "" || path === ".." || path.startsWith(`..${sep}`)) return null;
  return path.split(sep).join("/");
}

// TypeScript prefers `a.d.ts` over `a.js`. The edge belongs to the code that runs.
function implementationOf(path: string, parsed: ReadonlySet<string>) {
  const siblings = path.endsWith(".d.ts")
    ? [path.replace(/\.d\.ts$/, ".js"), path.replace(/\.d\.ts$/, ".jsx")]
    : path.endsWith(".d.mts")
      ? [path.replace(/\.d\.mts$/, ".mjs")]
      : path.endsWith(".d.cts")
        ? [path.replace(/\.d\.cts$/, ".cjs")]
        : [];
  return siblings.find((sibling) => parsed.has(sibling)) ?? path;
}

function createConfig(compilerOptions: ts.CompilerOptions, root: string): Config {
  // One resolution mode for every repository, because a repo's own setting
  // describes its build output and can make valid source imports fail here.
  const options: ts.CompilerOptions = {
    ...compilerOptions,
    allowJs: true,
    resolveJsonModule: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  };
  return {
    options,
    cache: ts.createModuleResolutionCache(root, (name) => name, options),
  };
}

function loadConfig(root: string, path: string, problems: ConfigProblem[]): Config {
  const absolute = join(root, path);
  const directory = dirname(absolute);
  const read = ts.readConfigFile(absolute, ts.sys.readFile);
  if (read.error) problems.push({ path, message: message(read.error) });

  // Only compiler options are needed, so the file listing is left empty.
  const parsed = ts.parseJsonConfigFileContent(
    read.config ?? {},
    {
      useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
      readDirectory: () => [],
      fileExists: ts.sys.fileExists,
      readFile: ts.sys.readFile,
    },
    directory,
    undefined,
    absolute,
  );
  for (const error of parsed.errors) {
    if (error.code !== NO_INPUTS_ERROR) problems.push({ path, message: message(error) });
  }
  return createConfig(parsed.options, directory);
}

function aliasCandidates(specifier: string, options: ts.CompilerOptions): string[] {
  const { paths, baseUrl, pathsBasePath } = options;
  const base = baseUrl ?? (typeof pathsBasePath === "string" ? pathsBasePath : undefined);
  if (!paths || !base) return [];

  const candidates: string[] = [];
  for (const [pattern, targets] of Object.entries(paths)) {
    // A bare "*" pattern matches every package name, so it says nothing about aliases.
    if (pattern === "*") continue;
    const matched = matchStar(pattern, specifier);
    if (matched === null) continue;
    for (const target of targets) candidates.push(resolve(base, target.replace("*", matched)));
  }
  return candidates;
}

function matchStar(pattern: string, value: string): string | null {
  const star = pattern.indexOf("*");
  if (star === -1) return pattern === value ? "" : null;
  const prefix = pattern.slice(0, star);
  const suffix = pattern.slice(star + 1);
  const fits =
    value.length >= prefix.length + suffix.length &&
    value.startsWith(prefix) &&
    value.endsWith(suffix);
  return fits ? value.slice(prefix.length, value.length - suffix.length) : null;
}

function entriesOf(value: unknown): [string, unknown][] {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.entries(value)
    : [];
}

/** The files a package's manifest declares for a subpath, in its own condition order. */
function exportTargets(exports: unknown, subpath: string): string[] {
  if (exports === undefined) return [subpath];
  if (typeof exports === "string") return subpath === "." ? [exports] : [];
  const entries = entriesOf(exports);
  if (!entries.some(([key]) => key.startsWith("."))) {
    return subpath === "." ? conditionTargets(exports) : [];
  }
  const exact = entries.find(([key]) => key === subpath);
  if (exact) return conditionTargets(exact[1]);

  // Node picks the pattern with the longest prefix before the star.
  const patterns = entries
    .filter(([key]) => key.includes("*"))
    .sort(([a], [b]) => b.indexOf("*") - a.indexOf("*"));
  for (const [pattern, value] of patterns) {
    const matched = matchStar(pattern, subpath);
    if (matched !== null) {
      return conditionTargets(value).map((target) => target.replaceAll("*", matched));
    }
  }
  return [];
}

export function conditionTargets(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(conditionTargets);
  return entriesOf(value)
    .filter(([condition]) => condition !== "types")
    .flatMap(([, target]) => conditionTargets(target));
}

export function readJson(path: string, label: string, problems: ConfigProblem[]): unknown {
  if (!isFile(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    problems.push({ path: label, message: error instanceof Error ? error.message : String(error) });
    return undefined;
  }
}

export const field = (value: unknown, key: string) =>
  entriesOf(value).find(([name]) => name === key)?.[1];

const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];

function workspacePatterns(root: string, problems: ConfigProblem[]): string[] {
  const declared = field(readJson(join(root, "package.json"), "package.json", problems), "workspaces");
  const lerna = readJson(join(root, "lerna.json"), "lerna.json", problems);
  const patterns = [
    ...strings(declared),
    ...strings(field(declared, "packages")),
    ...strings(field(lerna, "packages")),
  ];

  // ponytail: reads only the `packages:` list, add a YAML parser if anchors show up.
  const pnpm = join(root, "pnpm-workspace.yaml");
  if (isFile(pnpm)) {
    let inPackages = false;
    for (const line of readFileSync(pnpm, "utf8").split(/\r?\n/)) {
      if (/^packages:/.test(line)) inPackages = true;
      else if (/^\S/.test(line)) inPackages = false;
      else if (inPackages) {
        const item = line.match(/^\s*-\s*['"]?([^'"#\s]+)/);
        if (item) patterns.push(item[1]);
      }
    }
  }
  return patterns.map((pattern) => pattern.replace(/^(!?)\.\//, "$1").replace(/\/$/, ""));
}

function readWorkspaces(root: string, manifests: readonly string[], problems: ConfigProblem[]) {
  const patterns = workspacePatterns(root, problems);
  const include = patterns.filter((pattern) => !pattern.startsWith("!"));
  const exclude = patterns.filter((pattern) => pattern.startsWith("!")).map((p) => p.slice(1));
  const isMember = (directory: string) =>
    include.some((pattern) => matchesGlob(directory, pattern)) &&
    !exclude.some((pattern) => matchesGlob(directory, pattern));

  const owners = new Map<string, { path: string; workspace: Workspace }[]>();
  const members = new Set<string>();
  for (const path of manifests) {
    const directory = dirnamePosix(path);
    if (directory === "." || !isMember(directory)) continue;
    members.add(directory);
    const manifest = readJson(join(root, path), path, problems);
    const name = field(manifest, "name");
    if (typeof name !== "string") continue;
    const workspace = { directory: join(root, directory), exports: field(manifest, "exports") };
    owners.set(name, [...(owners.get(name) ?? []), { path, workspace }]);
  }

  const workspaces = new Map<string, Workspace>();
  for (const [name, declared] of owners) {
    if (declared.length === 1) {
      workspaces.set(name, declared[0].workspace);
    } else {
      // Picking one would be guessing which package an import meant.
      const paths = declared.map((item) => item.path);
      problems.push({
        path: paths[0],
        message: `package name "${name}" is declared by ${paths.length} workspaces, so imports of it are not linked: ${paths.join(", ")}`,
      });
    }
  }
  return { workspaces, members };
}
