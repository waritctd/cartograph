import type { Edge, ImportKind } from "./result.ts";

export type RawEdge = {
  source: string;
  target: string;
  kind: ImportKind;
  typeOnly: boolean;
};

export function dedupeEdges(raw: readonly RawEdge[]): Edge[] {
  const edges = new Map<string, Edge>();
  for (const { source, target, kind, typeOnly } of raw) {
    const key = `${source}\0${target}`;
    const edge = edges.get(key);
    if (!edge) {
      edges.set(key, { source, target, kinds: [kind], typeOnly });
      continue;
    }
    if (!edge.kinds.includes(kind)) edge.kinds.push(kind);
    edge.typeOnly &&= typeOnly;
  }
  return [...edges.values()].sort(
    (a, b) => compare(a.source, b.source) || compare(a.target, b.target),
  );
}

export function computeFan(
  paths: readonly string[],
  edges: readonly Edge[],
): Map<string, { fanIn: number; fanOut: number }> {
  const fan = new Map(paths.map((path) => [path, { fanIn: 0, fanOut: 0 }]));
  for (const { source, target } of edges) {
    const from = fan.get(source);
    const to = fan.get(target);
    if (from) from.fanOut += 1;
    if (to) to.fanIn += 1;
  }
  return fan;
}

// Code-unit order, so output is byte-identical across machines and locales.
export const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
