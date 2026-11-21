"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { categoriesWithin, type Category } from "@/lib/map/categories";
import { neighboursOf, summarise, type FileNeighbours } from "@/lib/map/details";
import { findInsights, INSIGHT_SENTENCES, reach, type Direction } from "@/lib/map/insights";
import type { Edge, ParsedFile } from "@/parser/result";
import { explain, freshnessOf } from "./explain-actions";
import { Explanation, type ExplanationEntry } from "./explanation";

type Tab = "structure" | "explanation";

type Links = {
  hovered: string | null;
  moduleAt: ReadonlyMap<string, string>;
  onHover: (key: string | null) => void;
  onSelectFile: (path: string) => void;
};

type DetailPaneProps = Links & {
  analysisId: string;
  aiRoles: Readonly<Record<string, string>>;
  tracing: boolean;
  onRevealFile: (path: string) => void;
  repository: string;
  adapter: string;
  routeCount: number;
  files: ParsedFile[];
  edges: Edge[];
  fileAt: ReadonlyMap<string, ParsedFile>;
  folderFiles: ReadonlyMap<string, string[]>;
  selected: string | null;
};

function PathRow({ path, value, links }: { path: string; value?: number; links: Links }) {
  const { hovered, moduleAt, onHover, onSelectFile } = links;
  const hot = hovered !== null && (hovered === path || moduleAt.get(path) === hovered);
  const name = path.lastIndexOf("/") + 1;
  return (
    <li>
      <button
        type="button"
        title={path}
        onClick={() => onSelectFile(path)}
        onMouseEnter={() => onHover(path)}
        onMouseLeave={() => onHover(null)}
        onFocus={() => onHover(path)}
        onBlur={() => onHover(null)}
        className={`flex h-6 w-full items-center gap-2 px-3 text-left font-mono text-[11px] ${
          hot ? "bg-accent/15" : "hover:bg-background"
        }`}
      >
        {/* The folder gives way first, so the filename is always readable. */}
        <span className="flex min-w-0 flex-1">
          <span className="truncate text-muted">{path.slice(0, name)}</span>
          <span className="shrink-0">{path.slice(name)}</span>
        </span>
        {value !== undefined && <span className="shrink-0 text-muted tabular-nums">{value}</span>}
      </button>
    </li>
  );
}

function Section({
  title,
  count,
  countClass = "text-muted",
  children,
}: {
  title: string;
  count?: number;
  countClass?: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-border py-1">
      <h3 className="flex h-6 items-center justify-between gap-2 px-3 font-medium">
        {title}
        {count !== undefined && <span className={`font-mono text-[11px] tabular-nums ${countClass}`}>{count}</span>}
      </h3>
      {children}
    </section>
  );
}

function PathList({ paths, links }: { paths: string[]; links: Links }) {
  if (paths.length === 0) return <p className="flex h-6 items-center px-3 text-muted">None</p>;
  return (
    <ul>
      {paths.map((path) => (
        <PathRow key={path} path={path} links={links} />
      ))}
    </ul>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="py-1">
      {rows.map(([name, value]) => (
        <div key={name} className="flex h-6 items-center justify-between gap-3 px-3">
          <dt className="text-muted">{name}</dt>
          <dd className="truncate font-mono text-[11px] tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Kind({ category }: { category: Category }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className="size-2 shrink-0 rounded-[1px]" style={{ background: category.colour }} />
      {category.name}
    </span>
  );
}

function Summary({
  repository,
  adapter,
  routeCount,
  files,
  edges,
  links,
}: {
  repository: string;
  adapter: string;
  routeCount: number;
  files: ParsedFile[];
  edges: Edge[];
  links: Links;
}) {
  const summary = useMemo(() => summarise(files, edges), [files, edges]);
  return (
    <>
      <h2 className="flex h-8 shrink-0 items-center truncate border-b border-border px-3 font-mono text-[11px] font-medium">
        {repository}
      </h2>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Facts
          rows={[
            ["Framework", adapter === "none" ? "None detected" : adapter],
            ["Files", summary.fileCount],
            ["Imports", summary.importCount],
            ["Routes", routeCount],
            ["No convention identified", summary.unidentifiedCount],
          ]}
        />
        <Section title="Most depended on" count={summary.mostDependedOn.length}>
          <ul>
            {summary.mostDependedOn.map((file) => (
              <PathRow key={file.path} path={file.path} value={file.fanIn} links={links} />
            ))}
          </ul>
        </Section>
        <Section title="Start reading here" count={summary.startHere.length}>
          <p className="px-3 pb-1 text-[11px] text-muted">
            Nothing imports these. {summary.testsNotListed} test files not listed.
          </p>
          <ul>
            {summary.startHere.map((file) => (
              <PathRow key={file.path} path={file.path} value={file.fanOut} links={links} />
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}

const WALKS: { direction: Direction; label: string; countClass: string }[] = [
  { direction: "importedBy", label: "Blast radius", countClass: "text-incoming" },
  { direction: "imports", label: "Dependency chain", countClass: "text-outgoing" },
];

function Walk({
  path,
  neighbours,
  links,
}: {
  path: string;
  neighbours: ReadonlyMap<string, FileNeighbours>;
  links: Links;
}) {
  const [active, setActive] = useState<Direction | null>(null);
  const walk = WALKS.find(({ direction }) => direction === active);
  const levels = walk ? reach(neighbours, path, walk.direction) : [];
  return (
    <>
      <div className="flex gap-1 border-t border-border px-3 py-1.5">
        {WALKS.map(({ direction, label }) => (
          <button
            key={direction}
            type="button"
            aria-pressed={active === direction}
            onClick={() => setActive((current) => (current === direction ? null : direction))}
            className={`h-6 flex-1 rounded-[2px] border px-2 ${
              active === direction ? "border-accent font-medium" : "border-border hover:bg-background"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {walk && levels.length === 0 && <p className="flex h-6 items-center px-3 text-muted">None</p>}
      {walk &&
        levels.map((level, index) => (
          <Section
            key={index}
            title={index === 0 ? "1 level away" : `${index + 1} levels away`}
            count={level.length}
            countClass={walk.countClass}
          >
            <PathList paths={level} links={links} />
          </Section>
        ))}
    </>
  );
}

function Insights({ files, edges, links }: { files: ParsedFile[]; edges: Edge[]; links: Links }) {
  const insights = useMemo(() => findInsights(files, edges), [files, edges]);
  const fileLists = [
    { title: "Nothing imports", sentence: INSIGHT_SENTENCES.unimported, rows: insights.unimported, value: "fanOut" },
    { title: "Most imported", sentence: INSIGHT_SENTENCES.mostImported, rows: insights.mostImported, value: "fanIn" },
  ] as const;
  return (
    // Native and closed by default, so insights are never the first thing on screen.
    <details className="shrink-0 border-t border-border">
      <summary className="flex h-7 cursor-pointer items-center px-3 font-medium">Insights</summary>
      <div className="max-h-[45dvh] overflow-y-auto">
        {fileLists.map(({ title, sentence, rows, value }) => (
          <Section key={title} title={title} count={rows.length}>
            <p className="px-3 pb-1 text-[11px] text-muted">{sentence}</p>
            <ul>
              {rows.map((file) => (
                <PathRow key={file.path} path={file.path} value={file[value]} links={links} />
              ))}
            </ul>
          </Section>
        ))}
        <Section title="Import cycles" count={insights.cycles.length}>
          <p className="px-3 pb-1 text-[11px] text-muted">{INSIGHT_SENTENCES.cycles}</p>
          {insights.cycles.map(({ walk, groupSize }) => (
            <div key={walk[0]} className="border-t border-border py-1 first:border-t-0">
              <ol>
                {[...walk, walk[0]].map((path, index) => (
                  <PathRow key={`${path}:${index}`} path={path} links={links} />
                ))}
              </ol>
              {groupSize > walk.length && (
                <p className="px-3 text-[11px] text-muted tabular-nums">{groupSize} files in this loop group</p>
              )}
            </div>
          ))}
        </Section>
        <Section title="Long files" count={insights.long.length}>
          <p className="px-3 pb-1 text-[11px] text-muted">{INSIGHT_SENTENCES.long}</p>
          <ul>
            {insights.long.map((file) => (
              <PathRow key={file.path} path={file.path} value={file.lines} links={links} />
            ))}
          </ul>
        </Section>
      </div>
    </details>
  );
}

function FileStructure({
  file,
  aiRole,
  category,
  imports,
  importedBy,
  neighbours,
  links,
}: {
  file: ParsedFile;
  aiRole: string | undefined;
  category: Category;
  imports: string[];
  importedBy: string[];
  neighbours: ReadonlyMap<string, FileNeighbours>;
  links: Links;
}) {
  return (
    <>
      <Facts
        rows={[
          ["Kind", <Kind key="kind" category={category} />],
          ...(file.role || aiRole ? [["Role", file.role ?? `${aiRole} (AI label)`] as [string, ReactNode]] : []),
          ["Lines", file.lines],
        ]}
      />
      {/* Keyed so an open walk closes when the selection moves to another file. */}
      <Walk key={file.path} path={file.path} neighbours={neighbours} links={links} />
      <Section title="Depends on" count={imports.length} countClass="text-outgoing">
        <PathList paths={imports} links={links} />
      </Section>
      <Section title="Depended on by" count={importedBy.length} countClass="text-incoming">
        <PathList paths={importedBy} links={links} />
      </Section>
    </>
  );
}

function FolderStructure({ count, categories }: { count: number; categories: Category[] }) {
  return (
    <>
      <Facts rows={[["Files", count]]} />
      <Section title="Kinds of file" count={categories.length}>
        <ul>
          {categories.map((category) => (
            <li key={category.name} className="flex h-6 items-center justify-between gap-2 px-3 font-mono text-[11px]">
              <Kind category={category} />
              <span className="text-muted tabular-nums">{category.count}</span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

function Tabs({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  const names: [Tab, string][] = [
    ["structure", "Structure"],
    ["explanation", "Explanation"],
  ];
  return (
    <div role="tablist" aria-label="Detail view" className="flex h-7 shrink-0 border-b border-border px-1">
      {names.map(([id, name]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={tab === id}
          onClick={() => onChange(id)}
          className={`-mb-px border-b px-2 ${
            tab === id ? "border-accent font-medium" : "border-transparent text-muted hover:text-foreground"
          }`}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

const NO_EXPLANATION: ExplanationEntry = { text: null, error: null, pending: false, freshness: null };

export function DetailPane(props: DetailPaneProps) {
  const { analysisId, aiRoles, tracing, onRevealFile, repository, adapter, routeCount, files, edges, fileAt, folderFiles, selected, hovered, moduleAt, onHover, onSelectFile } = props;
  // Lives here rather than per selection, so the open tab survives changing it.
  const [tab, setTab] = useState<Tab>("structure");
  // Keyed by target for the same reason: coming back shows what was fetched.
  const [entries, setEntries] = useState<Readonly<Record<string, ExplanationEntry>>>({});
  const neighbours = useMemo(() => neighboursOf(files, edges), [files, edges]);
  const links: Links = { hovered, moduleAt, onHover, onSelectFile };
  const isPath = useCallback((path: string) => fileAt.has(path), [fileAt]);

  const runExplain = async (target: string) => {
    const patch = (change: Partial<ExplanationEntry>) =>
      setEntries((current) => ({
        ...current,
        [target]: { ...NO_EXPLANATION, ...current[target], ...change },
      }));
    patch({ pending: true, error: null });
    // In sequence: the text must not wait on GitHub, and actions queue anyway.
    // The actions report their own failures, so a rejection here means the request itself failed.
    try {
      const result = await explain(analysisId, target);
      patch(result.ok ? { text: result.text, pending: false } : { error: result.error, pending: false });
      if (!result.ok) return;
    } catch {
      patch({ error: "The request failed. Try again.", pending: false });
      return;
    }
    try {
      patch({ freshness: await freshnessOf(analysisId, target) });
    } catch {
      patch({ freshness: { state: "unknown", reason: "the request failed" } });
    }
  };

  const file = selected === null ? undefined : fileAt.get(selected);
  const folder = selected === null ? undefined : folderFiles.get(selected);
  const subject = file ? "file" : "folder";

  let structure: ReactNode = null;
  if (file) {
    const { imports, importedBy } = neighbours.get(file.path) ?? { imports: [], importedBy: [] };
    const [category] = categoriesWithin(files, [file]);
    structure = <FileStructure file={file} aiRole={aiRoles[file.path]} category={category} imports={imports} importedBy={importedBy} neighbours={neighbours} links={links} />;
  } else if (folder) {
    const inside = folder.flatMap((path) => fileAt.get(path) ?? []);
    structure = <FolderStructure count={inside.length} categories={categoriesWithin(files, inside)} />;
  }

  return (
    <aside aria-label="Details" className="flex min-h-0 flex-col border-l border-border bg-surface">
      {selected === null || structure === null ? (
        <Summary repository={repository} adapter={adapter} routeCount={routeCount} files={files} edges={edges} links={links} />
      ) : (
        <>
          <h2 title={selected} className="flex min-h-8 shrink-0 items-center border-b border-border px-3 py-1 font-mono text-[11px] font-medium break-all">
            {selected}
          </h2>
          <Tabs tab={tab} onChange={setTab} />
          <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto">
            {tab === "structure" ? (
              structure
            ) : (
              <Explanation
                analysisId={analysisId}
                subject={subject}
                entry={entries[selected]}
                tracing={tracing}
                isPath={isPath}
                onExplain={() => void runExplain(selected)}
                onSelectFile={onRevealFile}
              />
            )}
          </div>
        </>
      )}
      <Insights files={files} edges={edges} links={links} />
    </aside>
  );
}
