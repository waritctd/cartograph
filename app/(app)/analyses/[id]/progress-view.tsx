"use client";

import { STAGES, type Progress } from "@/lib/progress";
import { rerunAnalysis } from "../../actions";
import { StateGlyph } from "../../state-glyph";
import { useProgress } from "../../use-progress";

const STALE_NOTICE = "No progress for over five minutes. This run may have stopped.";
const DISCONNECTED_NOTICE = "Live updates are unavailable. Refresh to see the current stage.";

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
  const failed = progress.status === "failed";
  const canRerun = stale || failed;
  // Failures go to the alert below, so routine updates never compete with them.
  const announcement = [
    !failed && (progress.message ?? (progress.stage ? `${progress.stage} running` : progress.status)),
    stale && STALE_NOTICE,
    disconnected && DISCONNECTED_NOTICE,
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <div className="px-3 py-2">
      <ol>
        {STAGES.map((stage) => {
          const state = stageState(stage, progress);
          return (
            <li key={stage} className="flex h-6 items-center gap-1.5">
              <StateGlyph state={state} />
              {stage}
              <span className="sr-only">: {state}</span>
            </li>
          );
        })}
      </ol>
      <p role="status" className="sr-only">{announcement}</p>
      {progress.status === "complete" && <p className="mt-2">Loading the map.</p>}
      {progress.message && (
        <p role={failed ? "alert" : undefined} className="mt-2 font-mono">
          {failed && `Failed while ${progress.stage}: `}
          {progress.message}
        </p>
      )}
      {stale && <p className="mt-2">{STALE_NOTICE}</p>}
      {disconnected && <p className="mt-2">{DISCONNECTED_NOTICE}</p>}
      {canRerun && (
        <form action={rerunAnalysis.bind(null, id)} className="mt-2">
          <button type="submit" className="h-7 border border-border px-3">Re-run</button>
        </form>
      )}
    </div>
  );
}
