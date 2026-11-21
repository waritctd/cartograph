import type { Edge, ParsedFile } from "../../parser/result.ts";

const MOST_DEPENDED_ON = 10;
const TEST_FILE = /\.(test|spec|e2e-spec)\.[^./]+$/;

export type FileNeighbours = { imports: string[]; importedBy: string[] };

export type RepositorySummary = {
  fileCount: number;
  importCount: number;
  unidentifiedCount: number;
  mostDependedOn: ParsedFile[];
  startHere: ParsedFile[];
  testsNotListed: number;
};

const byPath = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function neighboursOf(
  files: readonly ParsedFile[],
  edges: readonly Edge[],
): Map<string, FileNeighbours> {
  const neighbours = new Map<string, FileNeighbours>(
    files.map((file) => [file.path, { imports: [], importedBy: [] }]),
  );
  for (const { source, target } of edges) {
    neighbours.get(source)?.imports.push(target);
    neighbours.get(target)?.importedBy.push(source);
  }
  for (const { imports, importedBy } of neighbours.values()) {
    imports.sort(byPath);
    importedBy.sort(byPath);
  }
  return neighbours;
}

export function summarise(files: readonly ParsedFile[], edges: readonly Edge[]): RepositorySummary {
  const unimported = files.filter((file) => file.fanIn === 0);
  // Tests are nearly always unimported, so they would bury the real starting
  // points. They're counted on screen so leaving them out stays visible.
  const startHere = unimported.filter((file) => !TEST_FILE.test(file.path));

  return {
    fileCount: files.length,
    importCount: edges.length,
    unidentifiedCount: files.filter((file) => file.role === null).length,
    mostDependedOn: files
      .filter((file) => file.fanIn > 0)
      .sort((a, b) => b.fanIn - a.fanIn || byPath(a.path, b.path))
      .slice(0, MOST_DEPENDED_ON),
    startHere: startHere.sort((a, b) => b.fanOut - a.fanOut || byPath(a.path, b.path)),
    testsNotListed: unimported.length - startHere.length,
  };
}
