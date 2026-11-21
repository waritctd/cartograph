"use client";

import { STAGES, type Progress } from "@/lib/progress";
import { rerunAnalysis } from "../../actions";
import { StateGlyph } from "../../state-glyph";
import { useProgress } from "../../use-progress";

function stageState(stage: (typeof STAGES)[number], progress: Progress) {
  if (progress.status === "complete") return "complete";
  if (!progress.stage) return "queued";
  const at = STAGES.indexOf(progress.stage);
  const index = STAGES.indexOf(stage);
  if (index < at) return "complete";
  if (index > at) return "queued";
  return progress.status === "failed" ? "failed" : "running";
}

export function ProgressView({ id, initial }: { id: string; initial: Progress }) {
  const { progress, stale, disconnected } = useProgress(id, initial);
  const canRerun = stale || progress.status === "failed";

  return (
    <div className="px-3 py-2">
      <ol>
        {STAGES.map((stage) => (
          <li key={stage} className="flex h-6 items-center gap-1.5">
            <StateGlyph state={stageState(stage, progress)} />
            {stage}
          </li>
        ))}
      </ol>
      {progress.status === "complete" && <p className="mt-2">Loading the map.</p>}
      {progress.message && (
        <p role={progress.status === "failed" ? "alert" : "status"} className="mt-2 font-mono">
          {progress.status === "failed" && `Failed while ${progress.stage}: `}
          {progress.message}
        </p>
      )}
      {stale && <p className="mt-2">No progress for over five minutes. This run may have stopped.</p>}
      {disconnected && <p className="mt-2">Live updates are unavailable. Refresh to see the current stage.</p>}
      {canRerun && (
        <form action={rerunAnalysis.bind(null, id)} className="mt-2">
          <button type="submit" className="h-7 border border-border px-3">Re-run</button>
        </form>
      )}
    </div>
  );
}
