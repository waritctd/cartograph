import dagre from "@dagrejs/dagre";
import type { Edge, ParsedFile } from "../../parser/result.ts";
import type { Folding } from "./fold.ts";

export const MAX_ROWS = 12;
export const ROW_HEIGHT = 22;
export const HEADER_HEIGHT = 40;

const CHAR_WIDTH = 6.8;
const MIN_NODE_WIDTH = 124;
const MIN_PANEL_WIDTH = 240;
const MAX_FAN_HEIGHT = 64;
const ROW_CHROME_CHARS = 14;

export type ViewRow = { key: string; label: string; fanIn: number; fanOut: number };

export type LaidOutNode = {
  id: string;
  label: string;
  fileCount: number;
  fanIn: number;
  fanOut: number;
  open: boolean;
  /** Every file in an open panel, most depended-on first. */
  files: ViewRow[];
  overflows: boolean;
  width: number;
  height: number;
  x: number;
  y: number;
};

export type ViewNode = LaidOutNode & {
  offset: number;
  rows: ViewRow[];
  above: number;
  below: number;
};

export type ViewEdge = {
  id: string;
  sourceNode: string;
  sourceKey: string;
  sourcePort: string;
  targetNode: string;
  targetKey: string;
  targetPort: string;
  internal: boolean;
  /** The real imports this line stands for, as a file or a folded folder at each end. */
  ends: [string, string][];
};

export type Bounds = { x: number; y: number; width: number; height: number };
export type MapLayout = { nodes: LaidOutNode[]; moduleAt: Map<string, string>; bounds: Bounds };
export type MapView = { nodes: ViewNode[]; edges: ViewEdge[]; bounds: Bounds };

export type Focus = {
  selected: string;
  nodes: Set<string>;
  keys: Set<string>;
  ports: Set<string>;
  edges: Map<string, "in" | "out">;
};

export const slotPort = (id: string, slot: number) => `${id}#${slot}`;
export const abovePort = (id: string) => `${id}#above`;
export const belowPort = (id: string) => `${id}#below`;

/** Grows each label's path suffix only as far as it takes to stop colliding. */
function shortestLabels(paths: readonly string[]): Map<string, string> {
  const parts = new Map(paths.map((path) => [path, path.split("/")]));
  const taken = new Map(paths.map((path) => [path, 1]));
  const labelOf = (path: string) => (parts.get(path) ?? []).slice(-(taken.get(path) ?? 1)).join("/");

  for (;;) {
    const groups = Map.groupBy(paths, (path) => labelOf(path));
    const growing = [...groups.values()]
      .filter((group) => group.length > 1)
      .flat()
      .filter((path) => (taken.get(path) ?? 1) < (parts.get(path)?.length ?? 1));
    if (growing.length === 0) return new Map(paths.map((path) => [path, labelOf(path)]));
    for (const path of growing) taken.set(path, (taken.get(path) ?? 1) + 1);
  }
}

function positions(nodes: readonly Omit<LaidOutNode, "x" | "y">[], pairs: ReadonlySet<string>) {
  const graph = new dagre.graphlib.Graph();
  // Greedy cycle breaking and tight spacing took Hono from 9 ranks to 7, which
  // is the difference between labels readable at fit zoom and not.
  graph.setGraph({ rankdir: "LR", acyclicer: "greedy", nodesep: 8, ranksep: 28, marginx: 0, marginy: 0 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const { id, width, height } of nodes) graph.setNode(id, { width, height });
  // Sorted input is what keeps the picture identical between runs.
  for (const pair of [...pairs].sort()) {
    const [source, target] = pair.split("\0");
    graph.setEdge(source, target);
  }
  dagre.layout(graph);
  return graph;
}

/** A panel's row order: most depended-on first. */
export function orderRows(paths: readonly string[], fileAt: ReadonlyMap<string, ParsedFile>) {
  return [...paths].sort(
    (a, b) => (fileAt.get(b)?.fanIn ?? 0) - (fileAt.get(a)?.fanIn ?? 0) || (a < b ? -1 : 1),
  );
}

/** Depends on which folders are open but never on scroll, so scrolling can't move the map. */
export function buildLayout(
  files: readonly ParsedFile[],
  edges: readonly Edge[],
  folding: Folding,
  open: ReadonlySet<string>,
): MapLayout {
  const fileAt = new Map(files.map((file) => [file.path, file]));
  const moduleAt = new Map(
    folding.modules.flatMap((module) => module.files.map((path) => [path, module.id] as const)),
  );

  // A folder's fan counts only imports crossing its boundary. Imports between
  // its own files say nothing about what depends on the folder.
  const fan = new Map(folding.modules.map((module) => [module.id, { fanIn: 0, fanOut: 0 }]));
  const pairs = new Set<string>();
  for (const { source, target } of edges) {
    const from = moduleAt.get(source);
    const to = moduleAt.get(target);
    if (from === undefined || to === undefined || from === to) continue;
    pairs.add(`${from}\0${to}`);
    const fanFrom = fan.get(from);
    const fanTo = fan.get(to);
    if (fanFrom) fanFrom.fanOut += 1;
    if (fanTo) fanTo.fanIn += 1;
  }
  const maxFanIn = Math.max(1, ...[...fan.values()].map(({ fanIn }) => fanIn));

  const openPaths = new Map(
    folding.modules
      .filter((module) => open.has(module.id))
      .map((module) => [
        module.id,
        orderRows(module.files, fileAt),
      ]),
  );
  // Every file a panel can scroll to counts as on screen, so a label and the
  // panel's width stay put while its rows scroll.
  const labels = shortestLabels([
    ...folding.modules.map((module) => module.id),
    ...[...openPaths.values()].flat(),
  ]);

  const sized = folding.modules.map((module) => {
    const { fanIn, fanOut } = fan.get(module.id) ?? { fanIn: 0, fanOut: 0 };
    const label = labels.get(module.id) ?? module.id;
    const paths = openPaths.get(module.id);
    const base = { id: module.id, label, fileCount: module.files.length, fanIn, fanOut };

    if (!paths) {
      return {
        ...base,
        open: false,
        files: [],
        overflows: false,
        width: Math.max(MIN_NODE_WIDTH, Math.ceil(label.length * CHAR_WIDTH) + 20),
        // Square root so one heavily imported folder doesn't flatten the rest.
        height: HEADER_HEIGHT + Math.round(MAX_FAN_HEIGHT * Math.sqrt(fanIn / maxFanIn)),
      };
    }

    const rows = paths.map((path) => ({
      key: path,
      label: labels.get(path) ?? path,
      fanIn: fileAt.get(path)?.fanIn ?? 0,
      fanOut: fileAt.get(path)?.fanOut ?? 0,
    }));
    const overflows = rows.length > MAX_ROWS;
    const longest = Math.max(label.length, ...rows.map((row) => row.label.length + ROW_CHROME_CHARS));
    // The above and below lines are always there on a long panel, so reaching
    // either end of the list doesn't change its height.
    const lines = overflows ? MAX_ROWS + 2 : rows.length;
    return {
      ...base,
      open: true,
      files: rows,
      overflows,
      width: Math.max(MIN_PANEL_WIDTH, Math.ceil(longest * CHAR_WIDTH) + 20),
      height: HEADER_HEIGHT + lines * ROW_HEIGHT + 2,
    };
  });

  const graph = positions(sized, pairs);
  const nodes = sized.map((node) => {
    // dagre reports centres, React Flow wants top-left corners.
    const { x, y } = graph.node(node.id);
    return { ...node, x: x - node.width / 2, y: y - node.height / 2 };
  });
  const left = Math.min(...nodes.map((node) => node.x));
  const top = Math.min(...nodes.map((node) => node.y));
  const right = Math.max(...nodes.map((node) => node.x + node.width));
  const bottom = Math.max(...nodes.map((node) => node.y + node.height));

  return { nodes, moduleAt, bounds: { x: left, y: top, width: right - left, height: bottom - top } };
}

/** Applies each panel's scroll position and routes the real edges to what's showing. */
export function windowView(
  layout: MapLayout,
  edges: readonly Edge[],
  offsets: ReadonlyMap<string, number>,
  selected: string | null,
): MapView {
  const nodes: ViewNode[] = layout.nodes.map((node) => {
    const last = Math.max(0, node.files.length - MAX_ROWS);
    const offset = Math.min(last, Math.max(0, offsets.get(node.id) ?? 0));
    const rows = node.files.slice(offset, offset + MAX_ROWS);
    return { ...node, offset, rows, above: offset, below: node.files.length - offset - rows.length };
  });
  const nodeAt = new Map(nodes.map((node) => [node.id, node]));
  const indexAt = new Map(nodes.flatMap((node) => node.files.map((row, index) => [row.key, index] as const)));

  const endpoint = (path: string, module: string) => {
    const node = nodeAt.get(module);
    if (!node?.open) return { key: module, port: module, end: module };
    const slot = (indexAt.get(path) ?? 0) - node.offset;
    if (slot >= 0 && slot < MAX_ROWS) return { key: path, port: slotPort(module, slot), end: path };
    const port = slot < 0 ? abovePort(module) : belowPort(module);
    // A selected file keeps its own edges while scrolled out of view, drawn
    // from the line that says it's above or below.
    return { key: path === selected ? path : port, port, end: path };
  };

  const viewEdges = new Map<string, ViewEdge>();
  for (const { source, target } of edges) {
    const sourceNode = layout.moduleAt.get(source);
    const targetNode = layout.moduleAt.get(target);
    if (sourceNode === undefined || targetNode === undefined) continue;
    const from = endpoint(source, sourceNode);
    const to = endpoint(target, targetNode);
    if (from.port === to.port) continue;
    const id = `${from.key}->${to.key}`;
    const existing = viewEdges.get(id);
    if (existing) {
      existing.ends.push([from.end, to.end]);
      continue;
    }
    viewEdges.set(id, {
      id,
      sourceNode,
      sourceKey: from.key,
      sourcePort: from.port,
      targetNode,
      targetKey: to.key,
      targetPort: to.port,
      internal: sourceNode === targetNode,
      ends: [[from.end, to.end]],
    });
  }

  return {
    nodes,
    edges: [...viewEdges.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
    bounds: layout.bounds,
  };
}

/** What stays at full strength for a selected folder or file row. */
export function focusOn(view: MapView, selected: string): Focus {
  const isFolder = view.nodes.some((node) => node.id === selected);
  const focus: Focus = {
    selected,
    nodes: new Set(),
    keys: new Set([selected]),
    ports: new Set(),
    edges: new Map(),
  };

  for (const node of view.nodes) {
    if (node.id === selected || node.files.some((row) => row.key === selected)) {
      focus.nodes.add(node.id);
    }
  }
  for (const edge of view.edges) {
    if (isFolder && edge.internal) continue;
    const into = isFolder ? edge.targetNode === selected : edge.targetKey === selected;
    const outOf = isFolder ? edge.sourceNode === selected : edge.sourceKey === selected;
    if (!into && !outOf) continue;
    focus.edges.set(edge.id, into ? "in" : "out");
    focus.keys.add(edge.sourceKey).add(edge.targetKey);
    focus.ports.add(edge.sourcePort).add(edge.targetPort);
    focus.nodes.add(edge.sourceNode).add(edge.targetNode);
  }
  return focus;
}
