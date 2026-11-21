import type { Coverage, UnresolvedImport } from "../../parser/result.ts";

const PARTIAL_BELOW = 0.95;

export type CoverageSummary = {
  /** Null when the repository has no imports of its own code to measure. */
  percent: number | null;
  partial: boolean;
  resolved: number;
  attempted: number;
  unresolved: { reason: string; count: number; examples: UnresolvedImport[] }[];
  skipped: { reason: string; count: number }[];
  configProblems: number;
};

function countBy<T>(items: readonly T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups].sort((a, b) => b[1].length - a[1].length);
}

// Packages and deliberately excluded files aren't missing from the graph, so
// only imports aimed at the repository's own code count. Rounded down so 94.9%
// can never display as 95%.
export function summariseCoverage(coverage: Coverage): CoverageSummary {
  const tallies = Object.values(coverage.imports);
  const resolved = tallies.reduce((sum, tally) => sum + tally.resolved, 0);
  const attempted = resolved + tallies.reduce((sum, tally) => sum + tally.unresolved, 0);
  return {
    percent: attempted === 0 ? null : Math.floor((resolved / attempted) * 100),
    partial: attempted > 0 && resolved / attempted < PARTIAL_BELOW,
    resolved,
    attempted,
    unresolved: countBy(coverage.unresolved, (item) => item.reason).map(([reason, items]) => ({
      reason,
      count: items.length,
      examples: items.slice(0, 3),
    })),
    skipped: countBy(coverage.skipped, (file) => file.reason).map(([reason, items]) => ({
      reason,
      count: items.length,
    })),
    configProblems: coverage.configProblems.length,
  };
}
