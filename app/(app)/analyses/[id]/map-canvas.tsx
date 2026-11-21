"use client";

import "@xyflow/react/dist/base.css";
import {
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge as FlowEdge,
  type Node as FlowNode,
  type NodeProps,
} from "@xyflow/react";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { railOf } from "@/lib/map/categories";
import { foldModules } from "@/lib/map/fold";
import {
  abovePort,
  belowPort,
  buildLayout,
  focusOn,
  HEADER_HEIGHT,
  MAX_ROWS,
  orderRows,
  ROW_HEIGHT,
  slotPort,
  windowView,
  type Bounds,
  type Focus,
  type ViewNode,
} from "@/lib/map/view";
import type { Edge, ParsedFile, Route } from "@/parser/result";
import { DetailPane } from "./detail-pane";
import { RoutesTable } from "./routes-table";

type MapNodeData = { node: ViewNode; focus: Focus | null };
type FolderFlowNode = FlowNode<MapNodeData, "folder">;
type PanelFlowNode = FlowNode<MapNodeData, "panel">;

type Actions = {
  openFolder: (id: string) => void;
  closeFolder: (id: string) => void;
  selectRow: (key: string) => void;
  scrollFolder: (id: string, offset: number) => void;
  hover: (key: string | null) => void;
};

type Hovered = { key: string | null; module: string | null };

const ActionsContext = createContext<Actions | null>(null);
// Separate from node data so a hover repaints the nodes without React Flow
// having to reconcile the whole graph.
const HoverContext = createContext<Hovered>({ key: null, module: null });

/** The active rail category. Null means nothing is filtered. */
type Matching = { paths: ReadonlySet<string>; perFolder: ReadonlyMap<string, number> } | null;
const MatchingContext = createContext<Matching>(null);

function useActions() {
  const actions = use(ActionsContext);
  if (!actions) throw new Error("Map nodes must render inside MapCanvas");
  return actions;
}

const FIT_PADDING = 24;
const MAX_FIT_ZOOM = 1;
const HIDDEN_HANDLE: CSSProperties = { opacity: 0, width: 1, height: 1, minWidth: 0, minHeight: 0, border: 0 };
const EDGE_COLOUR = { in: "var(--incoming)", out: "var(--outgoing)" };

function Ports({ port }: { port: string }) {
  return (
    <>
      <Handle id={`in:${port}`} type="target" position={Position.Left} isConnectable={false} style={HIDDEN_HANDLE} />
      <Handle id={`out:${port}`} type="source" position={Position.Right} isConnectable={false} style={HIDDEN_HANDLE} />
    </>
  );
}

function Fan({ fanIn, fanOut }: { fanIn: number; fanOut: number }) {
  return (
    <span className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums">
      <span className="text-incoming">in {fanIn}</span> <span className="text-outgoing">out {fanOut}</span>
    </span>
  );
}

function Heading({ node }: { node: ViewNode }) {
  const matching = use(MatchingContext);
  const matched = matching?.perFolder.get(node.id) ?? 0;
  // Folded nodes are narrow enough that the word would force them wider.
  const total = node.open ? `${node.fileCount} files` : `${node.fileCount}f`;
  return (
    <>
      <span className="block truncate font-mono text-[11px] leading-4 font-medium">{node.label}</span>
      <span className="flex items-center justify-between gap-2 text-[10px] leading-4 text-muted">
        <span className="tabular-nums">
          {matching ? <><span className="font-medium text-foreground">{matched}</span> of {total}</> : total}
        </span>
        <Fan fanIn={node.fanIn} fanOut={node.fanOut} />
      </span>
    </>
  );
}

function FolderNode({ data: { node, focus } }: NodeProps<FolderFlowNode>) {
  const { openFolder, hover } = useActions();
  const hovered = use(HoverContext);
  const matching = use(MatchingContext);
  const hot = hovered.key === node.id || hovered.module === node.id;
  const outsideCategory = matching !== null && !matching.perFolder.get(node.id);
  const dimmed = !hot && (outsideCategory || (focus !== null && !focus.nodes.has(node.id)));
  return (
    // The backing stays opaque when dimmed so edges behind the node can't show through.
    <div className="relative size-full rounded-[2px] bg-background">
      <Ports port={node.id} />
      <button
        type="button"
        aria-label={`Open ${node.id}, ${node.fileCount} files`}
        onClick={() => openFolder(node.id)}
        onMouseEnter={() => hover(node.id)}
        onMouseLeave={() => hover(null)}
        className={`flex size-full flex-col justify-center rounded-[2px] border bg-surface px-2 text-left ${
          hot ? "border-accent" : "border-border"
        } ${dimmed ? "opacity-20" : ""}`}
      >
        <Heading node={node} />
      </button>
    </div>
  );
}

function OverflowLine({ count, word, lit, hot }: { count: number; word: string; lit: boolean; hot: boolean }) {
  return (
    <div
      className={`flex shrink-0 items-center px-2 text-[10px] text-muted tabular-nums ${hot ? "bg-accent/15" : ""} ${
        lit || hot ? "" : "opacity-20"
      }`}
      style={{ height: ROW_HEIGHT }}
    >
      {count} {word}
    </div>
  );
}

function PanelNode({ data: { node, focus } }: NodeProps<PanelFlowNode>) {
  const { closeFolder, selectRow, scrollFolder, hover } = useActions();
  const hovered = use(HoverContext);
  const matching = use(MatchingContext);
  const hot = hovered.key === node.id || hovered.module === node.id;
  const outsideCategory = matching !== null && !matching.perFolder.get(node.id);
  const dimmed = !hot && (outsideCategory || (focus !== null && !focus.nodes.has(node.id)));
  const wholePanel = focus === null || focus.selected === node.id;
  // A panel with no matches is already dimmed as a whole, and dimming its rows
  // again would multiply the opacity until they can't be read.
  const rowOutside = (key: string) => matching !== null && !outsideCategory && !matching.paths.has(key);
  const matchIn = (rows: ViewNode["files"]) => matching === null || rows.some((row) => matching.paths.has(row.key));
  const slots = Math.min(node.files.length, MAX_ROWS);
  const listTop = HEADER_HEIGHT + (node.overflows ? ROW_HEIGHT : 0);
  // A hovered file scrolled out of view lights the line that stands in for it.
  const hoveredIndex = node.files.findIndex((row) => row.key === hovered.key);
  const hotAbove = hoveredIndex >= 0 && hoveredIndex < node.offset;
  const hotBelow = hoveredIndex >= node.offset + MAX_ROWS;

  // Selecting from the detail pane moves the offset, so the list has to follow.
  // Comparing whole rows leaves a scroll the user is partway through alone.
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = list.current;
    if (element && Math.round(element.scrollTop / ROW_HEIGHT) !== node.offset) {
      element.scrollTop = node.offset * ROW_HEIGHT;
    }
  }, [node.offset]);

  return (
    <div className="size-full rounded-[2px] bg-background">
      <div
        className={`relative flex size-full flex-col rounded-[2px] border bg-background ${
          focus?.selected === node.id || hovered.key === node.id ? "border-accent" : "border-border"
        } ${dimmed ? "opacity-20" : ""}`}
      >
        {/* Ports sit in fixed slots outside the scroller. Rows pass through them,
            so scrolling never needs React Flow to remeasure a handle. */}
        {Array.from({ length: slots }, (_, slot) => (
          <div
            key={slot}
            className="pointer-events-none absolute inset-x-0"
            style={{ top: listTop + slot * ROW_HEIGHT, height: ROW_HEIGHT }}
          >
            <Ports port={slotPort(node.id, slot)} />
          </div>
        ))}
        {node.overflows && (
          <>
            <div
              className="pointer-events-none absolute inset-x-0"
              style={{ top: HEADER_HEIGHT, height: ROW_HEIGHT }}
            >
              <Ports port={abovePort(node.id)} />
            </div>
            <div
              className="pointer-events-none absolute inset-x-0"
              style={{ top: listTop + slots * ROW_HEIGHT, height: ROW_HEIGHT }}
            >
              <Ports port={belowPort(node.id)} />
            </div>
          </>
        )}

        <button
          type="button"
          aria-label={`Close ${node.id}`}
          onClick={() => closeFolder(node.id)}
          onMouseEnter={() => hover(node.id)}
          onMouseLeave={() => hover(null)}
          className="h-10 shrink-0 border-b border-border bg-surface px-2 text-left"
        >
          <Heading node={node} />
        </button>

        {node.overflows && (
          <OverflowLine
            count={node.above}
            word="above"
            hot={hotAbove}
            lit={(wholePanel || (focus?.ports.has(abovePort(node.id)) ?? false)) && matchIn(node.files.slice(0, node.offset))}
          />
        )}

        {/* nowheel keeps the wheel on this list instead of zooming the canvas. */}
        <div
          ref={list}
          tabIndex={node.overflows ? 0 : undefined}
          aria-label={`Files in ${node.id}`}
          onScroll={(event) => scrollFolder(node.id, Math.round(event.currentTarget.scrollTop / ROW_HEIGHT))}
          className="nowheel nopan shrink-0 overflow-y-auto overscroll-contain [scrollbar-width:thin]"
          style={{ height: slots * ROW_HEIGHT }}
        >
          <div style={{ height: node.files.length * ROW_HEIGHT }}>
            <div className="sticky top-0" style={{ height: slots * ROW_HEIGHT }}>
              {node.rows.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  title={row.key}
                  aria-pressed={focus?.selected === row.key}
                  onClick={() => selectRow(row.key)}
                  onMouseEnter={() => hover(row.key)}
                  onMouseLeave={() => hover(null)}
                  className={`flex w-full items-center justify-between gap-2 pl-2 text-left ${
                    hovered.key === row.key ? "bg-accent/15" : ""
                  } ${node.overflows ? "pr-4" : "pr-2"} ${
                    focus?.selected === row.key ? "bg-surface outline outline-1 -outline-offset-1 outline-accent" : ""
                  } ${
                    hovered.key === row.key || ((wholePanel || focus?.keys.has(row.key)) && !rowOutside(row.key))
                      ? ""
                      : "opacity-20"
                  }`}
                  style={{ height: ROW_HEIGHT }}
                >
                  <span className="truncate font-mono text-[11px]">{row.label}</span>
                  <Fan fanIn={row.fanIn} fanOut={row.fanOut} />
                </button>
              ))}
            </div>
          </div>
        </div>

        {node.overflows && (
          <OverflowLine
            count={node.below}
            word="below"
            hot={hotBelow}
            lit={(wholePanel || (focus?.ports.has(belowPort(node.id)) ?? false)) && matchIn(node.files.slice(node.offset + MAX_ROWS))}
          />
        )}
      </div>
    </div>
  );
}

const nodeTypes = { folder: FolderNode, panel: PanelNode };

const MAP_TAB = "centre-tab-map";
const ROUTES_TAB = "centre-tab-routes";
const MAP_PANEL = "centre-panel-map";
const ROUTES_PANEL = "centre-panel-routes";

// Open and closed are different React Flow ids so a panel mounts fresh and its
// row handles are measured, rather than reusing the folded node's handle bounds.
const flowId = (id: string, open: ReadonlySet<string>) => (open.has(id) ? `panel:${id}` : id);

function fitted(bounds: Bounds, width: number, height: number, maxZoom: number) {
  const zoom = Math.min(
    maxZoom,
    (width - FIT_PADDING * 2) / bounds.width,
    (height - FIT_PADDING * 2) / bounds.height,
  );
  return {
    zoom,
    x: (width - bounds.width * zoom) / 2 - bounds.x * zoom,
    y: (height - bounds.height * zoom) / 2 - bounds.y * zoom,
  };
}

type MapCanvasProps = {
  analysisId: string;
  aiRoles: Readonly<Record<string, string>>;
  tracing: boolean;
  repository: string;
  adapter: string;
  files: ParsedFile[];
  edges: Edge[];
  routes: Route[];
};

function Canvas({ analysisId, aiRoles, tracing, repository, adapter, files, edges, routes }: MapCanvasProps) {
  const { getViewport, setViewport } = useReactFlow<FolderFlowNode | PanelFlowNode>();
  const container = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [offsets, setOffsets] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [showRoutes, setShowRoutes] = useState(false);

  const rail = useMemo(() => railOf(adapter, files), [adapter, files]);
  const folding = useMemo(() => foldModules(files), [files]);
  const matching = useMemo<Matching>(() => {
    const paths = rail.find(({ name }) => name === category)?.paths;
    if (!paths) return null;
    const perFolder = new Map(
      folding.modules.map((module) => [module.id, module.files.filter((path) => paths.has(path)).length]),
    );
    return { paths, perFolder };
  }, [category, rail, folding]);
  const fileAt = useMemo(() => new Map(files.map((file) => [file.path, file])), [files]);
  const folderFiles = useMemo(
    () => new Map(folding.modules.map((module) => [module.id, module.files])),
    [folding],
  );
  const moduleAt = useMemo(
    () => new Map(folding.modules.flatMap((module) => module.files.map((path) => [path, module.id] as const))),
    [folding],
  );
  const hoverValue = useMemo<Hovered>(
    () => ({ key: hovered, module: hovered === null ? null : (moduleAt.get(hovered) ?? null) }),
    [hovered, moduleAt],
  );
  const layout = useMemo(() => buildLayout(files, edges, folding, open), [files, edges, folding, open]);
  const view = useMemo(() => windowView(layout, edges, offsets, selected), [layout, edges, offsets, selected]);
  const focus = useMemo(() => (selected === null ? null : focusOn(view, selected)), [view, selected]);

  const actions = useMemo<Actions>(
    () => ({
      openFolder: (id) => {
        setOpen((current) => new Set(current).add(id));
        setSelected(id);
        setHovered(null);
      },
      closeFolder: (id) => {
        setOpen((current) => {
          const next = new Set(current);
          next.delete(id);
          return next;
        });
        setOffsets((current) => {
          const next = new Map(current);
          next.delete(id);
          return next;
        });
        setSelected(null);
        // The hovered row unmounts here, so it never gets its mouseleave.
        setHovered(null);
      },
      selectRow: setSelected,
      scrollFolder: (id, offset) => {
        setOffsets((current) => ((current.get(id) ?? 0) === offset ? current : new Map(current).set(id, offset)));
      },
      hover: setHovered,
    }),
    [],
  );

  // A path in the pane can point into a folded folder or at a row scrolled out
  // of view, so selecting it opens the folder and brings the row into the window.
  const selectFile = useCallback(
    (path: string) => {
      const folder = moduleAt.get(path);
      if (folder === undefined) return;
      const index = orderRows(folderFiles.get(folder) ?? [], fileAt).indexOf(path);
      setOpen((current) => (current.has(folder) ? current : new Set(current).add(folder)));
      setOffsets((current) => {
        const offset = current.get(folder) ?? 0;
        if (index >= offset && index < offset + MAX_ROWS) return current;
        return new Map(current).set(folder, index < offset ? index : index - MAX_ROWS + 1);
      });
      setSelected(path);
    },
    [moduleAt, folderFiles, fileAt],
  );

  // Runs after commit so it fits the layout that includes the change. Opening
  // may only zoom out; closing returns to the normal fit.
  const openCount = useRef(0);
  useEffect(() => {
    const previous = openCount.current;
    openCount.current = open.size;
    const box = container.current;
    if (previous === open.size || !box) return;
    const maxZoom = open.size > previous ? Math.min(getViewport().zoom, MAX_FIT_ZOOM) : MAX_FIT_ZOOM;
    void setViewport(fitted(layout.bounds, box.clientWidth, box.clientHeight, maxZoom));
  }, [open, layout.bounds, getViewport, setViewport]);

  const nodes = useMemo<(FolderFlowNode | PanelFlowNode)[]>(
    () =>
      view.nodes.map((node) => ({
        id: flowId(node.id, open),
        type: node.open ? "panel" : "folder",
        position: { x: node.x, y: node.y },
        width: node.width,
        height: node.height,
        // Nothing here is draggable or selectable, which makes React Flow turn
        // pointer events off and would leave every click dead.
        style: { pointerEvents: "all" },
        data: { node, focus },
      })),
    [view.nodes, open, focus],
  );

  const flowEdges = useMemo<FlowEdge[]>(() => {
    // Highlighted edges come last so they cross over dimmed edges, while every
    // edge stays beneath the nodes and never covers a label.
    const ordered = [...view.edges].sort(
      (a, b) => Number(focus?.edges.has(a.id) ?? false) - Number(focus?.edges.has(b.id) ?? false),
    );
    // An above/below line stands for several imports, and stays lit if any one matches.
    const inCategory = (key: string) =>
      matching === null || matching.paths.has(key) || (matching.perFolder.get(key) ?? 0) > 0;
    return ordered.flatMap((edge) => {
      const direction = focus?.edges.get(edge.id);
      // Lines inside one panel would wrap around it, so only a selection shows them.
      if (edge.internal && !direction) return [];
      const matches = edge.ends.some(([source, target]) => inCategory(source) && inCategory(target));
      const dimOpacity = focus || !matches ? 0.06 : 0.4;
      return [
        {
          id: edge.id,
          source: flowId(edge.sourceNode, open),
          sourceHandle: `out:${edge.sourcePort}`,
          target: flowId(edge.targetNode, open),
          targetHandle: `in:${edge.targetPort}`,
          selectable: false,
          focusable: false,
          style: {
            stroke: direction ? EDGE_COLOUR[direction] : "var(--muted)",
            strokeOpacity: direction ? 1 : dimOpacity,
            strokeWidth: direction ? 1.5 : 1,
          },
        },
      ];
    });
  }, [view.edges, focus, open, matching]);

  return (
    <>
    <aside aria-label="File categories" className="min-h-0 overflow-y-auto border-r border-border bg-surface">
      <h2 className="flex h-8 items-center border-b border-border px-3 font-medium">Categories</h2>
      <ul className="py-1">
        {rail.map(({ name, count }) => (
          <li key={name}>
            <button
              type="button"
              aria-pressed={category === name}
              onClick={() => setCategory((current) => (current === name ? null : name))}
              className={`flex h-6 w-full items-center gap-2 px-3 text-left ${
                category === name ? "bg-background outline outline-1 -outline-offset-1 outline-accent" : "hover:bg-background"
              }`}
            >
              <span className="min-w-0 flex-1 truncate text-[11px]">{name}</span>
              <span className="font-mono text-[11px] text-muted tabular-nums">{count}</span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
    <ActionsContext value={actions}>
    <HoverContext value={hoverValue}>
    <MatchingContext value={matching}>
    <section aria-label="Dependency map" className="flex min-h-0 min-w-0 flex-col bg-background">
      <div role="tablist" aria-label="Centre view" className="flex h-7 shrink-0 border-b border-border px-1">
        {[
          { id: MAP_TAB, panel: MAP_PANEL, label: "Map", active: !showRoutes, routesView: false },
          { id: ROUTES_TAB, panel: ROUTES_PANEL, label: `Routes ${routes.length}`, active: showRoutes, routesView: true },
        ].map(({ id, panel, label, active, routesView }) => (
          <button
            key={id}
            id={id}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={panel}
            tabIndex={active ? 0 : -1}
            onClick={() => setShowRoutes(routesView)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              setShowRoutes(!routesView);
              const other = event.currentTarget.nextElementSibling ?? event.currentTarget.previousElementSibling;
              if (other instanceof HTMLElement) other.focus();
            }}
            className={`px-2 text-[11px] ${active ? "font-medium text-foreground" : "text-muted"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {/* The table covers the map rather than replacing it, so the map keeps its viewport. */}
      <div ref={container} className="relative min-h-0 flex-1">
        {showRoutes && (
          <div id={ROUTES_PANEL} role="tabpanel" aria-labelledby={ROUTES_TAB} className="absolute inset-0 z-10 overflow-y-auto bg-background">
            <RoutesTable routes={routes} onSelectFile={selectFile} />
          </div>
        )}
        <div id={MAP_PANEL} role="tabpanel" aria-labelledby={MAP_TAB} inert={showRoutes} className="absolute inset-0">
        <ReactFlow
          nodes={nodes}
          edges={flowEdges}
          nodeTypes={nodeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          zoomOnDoubleClick={false}
          minZoom={0.1}
          maxZoom={2}
          onInit={() => {
            const box = container.current;
            if (box) void setViewport(fitted(layout.bounds, box.clientWidth, box.clientHeight, MAX_FIT_ZOOM));
          }}
          onPaneClick={() => setSelected(null)}
        />
        </div>
      </div>
    </section>
    </MatchingContext>
    </HoverContext>
    </ActionsContext>
    <DetailPane
      analysisId={analysisId}
      aiRoles={aiRoles}
      tracing={tracing}
      // Only explanation links leave the routes table, which stays open for its own clicks.
      onRevealFile={(path) => {
        setShowRoutes(false);
        selectFile(path);
      }}
      repository={repository}
      adapter={adapter}
      routeCount={routes.length}
      files={files}
      edges={edges}
      fileAt={fileAt}
      folderFiles={folderFiles}
      moduleAt={moduleAt}
      selected={selected}
      hovered={hovered}
      onHover={setHovered}
      onSelectFile={selectFile}
    />
    </>
  );
}

export function MapCanvas(props: MapCanvasProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}
