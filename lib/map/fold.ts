import type { ParsedFile } from "../../parser/result.ts";

export type FoldedModule = { id: string; files: string[] };
export type Folding = { threshold: number; modules: FoldedModule[] };

const MAX_NODES = 24;

const depthOf = (dir: string) => (dir === "." ? 0 : dir.split("/").length);
const parentOf = (dir: string) => {
  const slash = dir.lastIndexOf("/");
  return slash === -1 ? "." : dir.slice(0, slash);
};

function foldAt(files: readonly ParsedFile[], threshold: number): Map<string, string[]> {
  const held = new Map<string, string[]>([[".", []]]);
  for (const { path, module } of files) {
    for (let dir = module; dir !== "."; dir = parentOf(dir)) {
      if (!held.has(dir)) held.set(dir, []);
    }
    held.get(module)?.push(path);
  }

  const deepest = Math.max(...[...held.keys()].map(depthOf));
  for (let depth = deepest; depth > 0; depth -= 1) {
    // Decided before any merge runs, so siblings at one depth can't see each
    // other's result. Merges only ever add to the depth above.
    const merging = [...held].filter(
      ([dir, paths]) => depthOf(dir) === depth && paths.length < threshold,
    );
    for (const [dir, paths] of merging) {
      held.get(parentOf(dir))?.push(...paths);
      held.delete(dir);
    }
  }
  return held;
}

/** The lowest threshold that lands under MAX_NODES. The repository decides it. */
export function foldModules(files: readonly ParsedFile[]): Folding {
  for (let threshold = 2; ; threshold += 1) {
    const held = foldAt(files, threshold);
    const kept = [...held].filter(([, paths]) => paths.length > 0);
    if (kept.length < MAX_NODES || threshold > files.length) {
      return {
        threshold,
        modules: kept
          .map(([id, paths]) => ({ id, files: [...paths].sort() }))
          .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      };
    }
  }
}
