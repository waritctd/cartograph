import analysis from "@/data/preview-analysis.json";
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
      <MapCanvas repository={REPOSITORY} adapter={result.adapter} files={result.files} edges={result.edges} />
    </div>
  );
}
