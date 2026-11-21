"use client";

import type { Progress } from "@/lib/progress";
import { StateGlyph } from "./state-glyph";
import { useProgress } from "./use-progress";

export function AnalysisState({ id, initial }: { id: string; initial: Progress }) {
  const { progress, stale } = useProgress(id, initial);
  const label = stale
    ? `stale at ${progress.stage ?? progress.status}`
    : progress.status === "running"
      ? progress.stage
      : progress.status;
  return (
    <span role="status" className="flex items-center gap-1.5">
      <StateGlyph state={progress.status} />
      {label}
    </span>
  );
}
