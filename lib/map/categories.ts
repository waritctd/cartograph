import type { ParsedFile } from "../../parser/result.ts";

export type Category = { name: string; count: number; colour: string };

const HUES = ["var(--kind-1)", "var(--kind-2)", "var(--kind-3)", "var(--kind-4)", "var(--kind-5)"];
const NO_HUE = "var(--muted)";

export const fileType = (path: string) => /\.[^./]+$/.exec(path)?.[0] ?? "No extension";

/** Groups by file extension, the one kind every parsed path states for itself. */
export function categoriesOf(files: readonly ParsedFile[]): Category[] {
  const counts = new Map<string, number>();
  for (const { path } of files) {
    const type = fileType(path);
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }

  // Colour follows name order, so a type keeps its hue when counts change.
  // Past the palette a type goes grey rather than reusing a hue.
  return [...counts]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, count], index) => ({ name, count, colour: HUES[index] ?? NO_HUE }))
    .sort((a, b) => b.count - a.count);
}

/** Counts a subset, keeping the colours its types have across the whole repository. */
export function categoriesWithin(
  all: readonly ParsedFile[],
  subset: readonly ParsedFile[],
): Category[] {
  const colours = new Map(categoriesOf(all).map(({ name, colour }) => [name, colour]));
  return categoriesOf(subset).map((category) => ({
    ...category,
    colour: colours.get(category.name) ?? NO_HUE,
  }));
}
