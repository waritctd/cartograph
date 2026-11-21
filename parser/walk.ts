import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { SkippedFile } from "./result.ts";

// Dependencies and build output. Reported in coverage, never silently absent.
const IGNORED_DIRECTORIES = new Set([
  ".git",
  ".next",
  ".turbo",
  ".vercel",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "out",
]);

const SOURCE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const DECLARATION_FILE = /\.d\.[cm]?ts$|\.d\.[^/]+\.ts$/;
export const MAX_FILE_BYTES = 1_000_000;

export type Walk = {
  sources: string[];
  skipped: SkippedFile[];
  ignoredDirectories: string[];
  tsconfigs: string[];
  manifests: string[];
};

/** Keeps whole directories. There is deliberately no file cap: see the phase spec. */
export function walkRepository(root: string): Walk {
  const walk: Walk = {
    sources: [],
    skipped: [],
    ignoredDirectories: [],
    tsconfigs: [],
    manifests: [],
  };

  const visit = (directory: string) => {
    const absolute = directory ? join(root, directory) : root;
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      const path = directory ? `${directory}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (IGNORED_DIRECTORIES.has(entry.name)) walk.ignoredDirectories.push(path);
        else visit(path);
      } else if (entry.isSymbolicLink()) {
        walk.skipped.push({ path, reason: "symlink" });
      } else if (entry.isFile()) {
        if (entry.name === "tsconfig.json" || entry.name === "jsconfig.json") {
          walk.tsconfigs.push(path);
        }
        if (entry.name === "package.json") walk.manifests.push(path);
        classify(root, path, walk);
      }
    }
  };
  visit("");
  return walk;
}

function classify(root: string, path: string, walk: Walk) {
  if (!SOURCE_FILE.test(path)) {
    walk.skipped.push({ path, reason: "unsupported-extension" });
  } else if (DECLARATION_FILE.test(path)) {
    walk.skipped.push({ path, reason: "declaration-file" });
  } else if (statSync(join(root, path)).size > MAX_FILE_BYTES) {
    walk.skipped.push({ path, reason: "too-large" });
  } else {
    walk.sources.push(path);
  }
}
