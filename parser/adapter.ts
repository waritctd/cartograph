import { join, posix } from "node:path";
import { conditionTargets, field, readJson } from "./resolve.ts";
import type { ConfigProblem } from "./result.ts";

/** All framework knowledge lives behind this. The parser only calls `classify`. */
export type FrameworkAdapter = {
  name: string;
  classify(path: string): string | null;
};

const TEST_FILE = /(?:\.(?:test|spec)\.[^./]+$|(?:^|\/)__tests__\/)/;
const CONFIG_FILE = /(?:^|\/)[^/]*\.config\.[^./]+$/;
const NEXT_APP_FILE =
  /^(?:src\/)?app\/(?:.*\/)?(page|layout|route|template|loading|error|global-error|not-found|default)\.[jt]sx?$/;
const NEXT_API_FILE = /^(?:src\/)?pages\/api\/.+\.[jt]sx?$/;
const NEXT_PAGE_FILE = /^(?:src\/)?pages\/.+\.[jt]sx?$/;
const NEXT_ROOT_FILE = /^(?:src\/)?(middleware|proxy|instrumentation)\.[jt]s$/;

// Manifests name build output, while the repository holds the source. A mapped
// path only counts when that exact source file was parsed, so this can't invent one.
const BUILD_OUTPUT = /^(?:dist|build|lib|out)\/(?:(?:cjs|esm|es|mjs)\/)?/;
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

function sourceCandidates(target: string): string[] {
  const unbuilt = target.replace(BUILD_OUTPUT, "src/");
  const stem = unbuilt.replace(/\.[^./]+$/, "");
  return [target, unbuilt, ...SOURCE_EXTENSIONS.map((extension) => `${stem}${extension}`)];
}

function declaredEntries(manifest: unknown, directory: string, parsed: ReadonlySet<string>) {
  const targets = ["main", "module", "bin", "exports"].flatMap((key) =>
    conditionTargets(field(manifest, key)),
  );
  const entries = new Set<string>();
  for (const target of targets) {
    const relative = posix.normalize(target);
    if (relative.startsWith("..")) continue;
    for (const candidate of sourceCandidates(relative)) {
      const path = posix.join(directory, candidate);
      if (!path.includes("*")) {
        if (parsed.has(path)) entries.add(path);
        continue;
      }
      const escaped = path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", "[^/]+");
      const pattern = new RegExp(`^${escaped}$`);
      for (const file of parsed) if (pattern.test(file)) entries.add(file);
    }
  }
  return entries;
}

const hasNext = (manifest: unknown) =>
  field(field(manifest, "dependencies"), "next") !== undefined ||
  field(field(manifest, "devDependencies"), "next") !== undefined;

function nextRole(path: string) {
  const app = NEXT_APP_FILE.exec(path);
  if (app) return app[1];
  if (NEXT_API_FILE.test(path)) return "route";
  if (NEXT_PAGE_FILE.test(path)) return "page";
  return NEXT_ROOT_FILE.exec(path)?.[1] ?? null;
}

/** Reads each package's manifest for the files a tool reaches without an import. */
export function detectAdapter(
  root: string,
  manifests: readonly string[],
  parsed: ReadonlySet<string>,
  problems: ConfigProblem[],
): FrameworkAdapter {
  const entries = new Set<string>();
  const nextDirectories: string[] = [];
  for (const path of manifests) {
    const manifest = readJson(join(root, path), path, problems);
    const directory = posix.dirname(path);
    for (const entry of declaredEntries(manifest, directory, parsed)) entries.add(entry);
    if (hasNext(manifest)) nextDirectories.push(directory);
  }

  const classifyNext = (path: string) => {
    for (const directory of nextDirectories) {
      const prefix = directory === "." ? "" : `${directory}/`;
      if (!path.startsWith(prefix)) continue;
      const role = nextRole(path.slice(prefix.length));
      if (role) return role;
    }
    return null;
  };

  return {
    name: nextDirectories.length > 0 ? "next" : "none",
    classify(path) {
      if (TEST_FILE.test(path)) return "test";
      if (CONFIG_FILE.test(path)) return "config";
      return classifyNext(path) ?? (entries.has(path) ? "package-entry" : null);
    },
  };
}
