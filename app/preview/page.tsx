import analysis from "@/data/preview-analysis.json";
import { categoriesOf } from "@/lib/map/categories";
import { isParseResult } from "@/parser/result";
import { MapCanvas } from "./map-canvas";

// The parser's output doesn't name its repository. This is the one the preview
// data was generated from.
const REPOSITORY = "honojs/hono";

// Column widths are fixed so later phases fill the shell without moving it.
export default function PreviewPage() {
  const result: unknown = analysis;
  if (!isParseResult(result)) throw new Error("data/preview-analysis.json does not match the parser contract");

  return (
    <div className="grid h-dvh grid-cols-[176px_minmax(0,1fr)_320px] grid-rows-[minmax(0,1fr)] overflow-hidden text-xs">
      <aside aria-label="File categories" className="min-h-0 overflow-y-auto border-r border-border bg-surface">
        <h2 className="flex h-8 items-center border-b border-border px-3 font-medium">Categories</h2>
        <ul className="py-1">
          {categoriesOf(result.files).map(({ name, count, colour }) => (
            <li key={name} className="flex h-6 items-center gap-2 px-3">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-[1px]" style={{ background: colour }} />
              <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{name}</span>
              <span className="font-mono text-[11px] text-muted tabular-nums">{count}</span>
            </li>
          ))}
        </ul>
      </aside>
      <MapCanvas repository={REPOSITORY} adapter={result.adapter} files={result.files} edges={result.edges} />
    </div>
  );
}
