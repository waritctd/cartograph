import type { Edge, ParsedFile } from "../../parser/result.ts";
import { ENTRY_ROLES } from "./taxonomy.ts";
import type { FileNeighbours } from "./details.ts";

export type Direction = keyof FileNeighbours;

const DEFAULT_DEPTH = 2;
const LONG_FILE_LINES = 500;

export const INSIGHT_SENTENCES = {
  unimported: "Nothing in this repository imports these files.",
  mostImported: "An unusual number of files import these.",
  cycles: "These files import each other in a loop.",
  long: `These files are over ${LONG_FILE_LINES} lines.`,
} as const;

export type ImportCycle = {
  /** A real walk through the edges. The last file imports the first. */
  walk: string[];
  /** Every file caught up in this loop, which can be more than one walk visits. */
  groupSize: number;
};

export type Insights = {
  unimported: ParsedFile[];
  mostImported: ParsedFile[];
  cycles: ImportCycle[];
  long: ParsedFile[];
};

/** Files reachable from `start`, one list per level. `start` itself never appears. */
export function reach(
  neighbours: ReadonlyMap<string, FileNeighbours>,
  start: string,
  direction: Direction,
  depth = DEFAULT_DEPTH,
): string[][] {
  const seen = new Set([start]);
  const levels: string[][] = [];
  let frontier = [start];
  for (let level = 0; level < depth && frontier.length > 0; level += 1) {
    const next: string[] = [];
    for (const path of frontier) {
      for (const neighbour of neighbours.get(path)?.[direction] ?? []) {
        if (seen.has(neighbour)) continue;
        seen.add(neighbour);
        next.push(neighbour);
      }
    }
    if (next.length > 0) levels.push(next.sort());
    frontier = next;
  }
  return levels;
}

/** Tarjan's algorithm on an explicit stack, because real import chains overflow the call stack. */
function loopGroups(paths: readonly string[], next: ReadonlyMap<string, string[]>): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const groups: string[][] = [];
  let counter = 0;

  const enter = (path: string) => {
    index.set(path, counter);
    low.set(path, counter);
    counter += 1;
    stack.push(path);
    onStack.add(path);
  };
  const lower = (path: string, value: number) => low.set(path, Math.min(low.get(path) ?? value, value));

  for (const root of paths) {
    if (index.has(root)) continue;
    enter(root);
    const work: { path: string; child: number }[] = [{ path: root, child: 0 }];
    while (work.length > 0) {
      const frame = work[work.length - 1];
      const children = next.get(frame.path) ?? [];
      if (frame.child < children.length) {
        const child = children[frame.child];
        frame.child += 1;
        if (!index.has(child)) {
          enter(child);
          work.push({ path: child, child: 0 });
        } else if (onStack.has(child)) {
          lower(frame.path, index.get(child) ?? 0);
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) lower(parent.path, low.get(frame.path) ?? 0);
      if (low.get(frame.path) !== index.get(frame.path)) continue;
      const group: string[] = [];
      for (;;) {
        const member = stack.pop();
        if (member === undefined) break;
        onStack.delete(member);
        group.push(member);
        if (member === frame.path) break;
      }
      // One file is a loop only when it imports itself.
      if (group.length > 1 || next.get(frame.path)?.includes(frame.path)) groups.push(group.sort());
    }
  }
  return groups;
}

/** The shortest loop through a group's first file, so it can be followed by hand. */
function shortestWalk(group: readonly string[], next: ReadonlyMap<string, string[]>): string[] {
  const members = new Set(group);
  const start = group[0];
  const cameFrom = new Map<string, string>();
  const queue = [start];
  for (let at = 0; at < queue.length; at += 1) {
    const path = queue[at];
    for (const child of next.get(path) ?? []) {
      if (!members.has(child)) continue;
      if (child === start) {
        const walk = [path];
        while (walk[walk.length - 1] !== start) walk.push(cameFrom.get(walk[walk.length - 1]) ?? start);
        return walk.reverse();
      }
      if (cameFrom.has(child)) continue;
      cameFrom.set(child, path);
      queue.push(child);
    }
  }
  return [...group];
}

function findCycles(files: readonly ParsedFile[], edges: readonly Edge[]): ImportCycle[] {
  const next = new Map<string, string[]>(files.map((file) => [file.path, []]));
  // Type-only imports are erased at compile time, so they can't form a loop at runtime.
  for (const { source, target, typeOnly } of edges) {
    if (!typeOnly) next.get(source)?.push(target);
  }
  for (const targets of next.values()) targets.sort();
  return loopGroups(files.map((file) => file.path), next)
    .map((group) => ({ walk: shortestWalk(group, next), groupSize: group.length }))
    .sort((a, b) => b.groupSize - a.groupSize || (a.walk[0] < b.walk[0] ? -1 : 1));
}

/** Tukey's outer fence, so "unusual" is measured against this repository. */
function unusualFanIn(files: readonly ParsedFile[]) {
  const counts = files.flatMap((file) => (file.fanIn > 0 ? [file.fanIn] : [])).sort((a, b) => a - b);
  if (counts.length === 0) return Infinity;
  const q1 = counts[Math.floor(counts.length * 0.25)];
  const q3 = counts[Math.floor(counts.length * 0.75)];
  return q3 + 3 * (q3 - q1);
}

const byPath = (a: ParsedFile, b: ParsedFile) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

export function findInsights(files: readonly ParsedFile[], edges: readonly Edge[]): Insights {
  const fence = unusualFanIn(files);
  return {
    // An entry role means something other than an import reaches this file.
    unimported: files
      .filter((file) => file.fanIn === 0 && (file.role === null || !ENTRY_ROLES.has(file.role)))
      .sort(byPath),
    mostImported: files
      .filter((file) => file.fanIn > fence)
      .sort((a, b) => b.fanIn - a.fanIn || byPath(a, b)),
    cycles: findCycles(files, edges),
    // Test files run long by nature, and their length says nothing about the code.
    long: files
      .filter((file) => file.lines > LONG_FILE_LINES && file.role !== "test")
      .sort((a, b) => b.lines - a.lines || byPath(a, b)),
  };
}
