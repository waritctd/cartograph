import { join, posix } from "node:path";
import type { ts } from "ts-morph";
import { compare } from "../graph.ts";
import { conditionTargets, field, readJson } from "../resolve.ts";
import type { ConfigProblem, Route } from "../result.ts";
import type { Classified, FrameworkDefinition } from "./framework.ts";
import { express } from "./express.ts";
import { nestjs } from "./nestjs.ts";
import { nextjs } from "./nextjs.ts";
import { react } from "./react.ts";

/** All framework knowledge lives behind this. The parser only calls these two. */
export type FrameworkAdapter = {
  name: string;
  inspect(path: string, source: ts.SourceFile): Classified | null;
  routes(): Route[];
};

// First match wins. React is last because every Next.js app depends on it too.
// Express follows the frameworks that can run on top of it.
const DETECTION_ORDER: readonly FrameworkDefinition[] = [nextjs, nestjs, express, react];

const TEST_FILE = /(?:\.(?:test|spec|e2e-spec)\.[^./]+$|(?:^|\/)__tests__\/)/;
const CONFIG_FILE = /(?:^|\/)[^/]*\.config\.[^./]+$/;

// Manifests name build output, while the repository holds the source. A mapped
// path only counts when that exact source file exists, so this can't invent one.
const BUILD_OUTPUT = /^(?:dist|build|lib|out)\/(?:(?:cjs|esm|es|mjs)\/)?/;
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

function sourceCandidates(target: string): string[] {
  const unbuilt = target.replace(BUILD_OUTPUT, "src/");
  const stem = unbuilt.replace(/\.[^./]+$/, "");
  return [target, unbuilt, ...SOURCE_EXTENSIONS.map((extension) => `${stem}${extension}`)];
}

function declaredEntries(manifest: unknown, directory: string, sources: ReadonlySet<string>) {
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
        if (sources.has(path)) entries.add(path);
        continue;
      }
      const escaped = path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".+"); // Node lets an export wildcard span folders.
      const pattern = new RegExp(`^${escaped}$`);
      for (const file of sources) if (pattern.test(file)) entries.add(file);
    }
  }
  return entries;
}

const dependsOn = (manifest: unknown, name: string) =>
  field(field(manifest, "dependencies"), name) !== undefined ||
  field(field(manifest, "devDependencies"), name) !== undefined;

/** Reads each package's manifest for the framework and the files a tool reaches without an import. */
export function detectAdapter(
  root: string,
  manifests: readonly string[],
  sources: readonly string[],
  problems: ConfigProblem[],
): FrameworkAdapter {
  const known = new Set(sources);
  const entries = new Set<string>();
  const packages = manifests.map((path) => {
    const manifest = readJson(join(root, path), path, problems);
    const directory = posix.dirname(path);
    for (const entry of declaredEntries(manifest, directory, known)) entries.add(entry);
    return { manifest, directory };
  });

  const directoriesFor = (definition: FrameworkDefinition) =>
    packages.filter(({ manifest }) => dependsOn(manifest, definition.dependency)).map(({ directory }) => directory);
  const definition = DETECTION_ORDER.find((candidate) => directoriesFor(candidate).length > 0);
  const framework = definition?.create(directoriesFor(definition), sources);

  return {
    name: definition?.name ?? "none",
    inspect(path, source) {
      // Before the framework sees it, so a controller inside a spec is never a route.
      if (TEST_FILE.test(path)) return { role: "test", units: 1 };
      // The framework still reads config files, which can change every route.
      const role = framework?.inspect(path, source) ?? null;
      if (CONFIG_FILE.test(path)) return { role: "config", units: 1 };
      return role ?? (entries.has(path) ? { role: "package-entry", units: 1 } : null);
    },
    routes() {
      // The table has one row per file, method and pattern.
      const unique = new Map((framework?.routes() ?? []).map((route) => [JSON.stringify(route), route]));
      return [...unique.values()].sort(
        (a, b) => compare(a.path, b.path) || compare(a.method, b.method) || compare(a.file, b.file),
      );
    },
  };
}
