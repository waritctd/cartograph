"use client";

import { useMemo } from "react";
import { parseProse, type Inline } from "@/lib/ai/prose";
import type { Freshness } from "@/lib/freshness";
import { rerunAnalysis } from "../../actions";

export type ExplanationEntry = {
  text: string | null;
  error: string | null;
  pending: boolean;
  freshness: Freshness | null;
};

const STALE: Partial<Record<Freshness["state"], string>> = {
  "file-changed": "This explanation is stale. The file has changed since the analysed commit.",
  "file-removed": "This explanation is stale. The file no longer exists in the repository.",
  "repo-moved": "This explanation may be stale. The repository has moved past the analysed commit.",
};

function Inlines({ inlines, onSelectFile }: { inlines: Inline[]; onSelectFile: (path: string) => void }) {
  return inlines.map((inline, index) => {
    const weight = inline.bold ? "font-medium" : "";
    if (inline.kind === "path") {
      return (
        <button
          key={index}
          type="button"
          title={inline.text}
          onClick={() => onSelectFile(inline.text)}
          className={`inline break-all text-left font-mono text-[11px] text-accent hover:underline ${weight}`}
        >
          {inline.text}
        </button>
      );
    }
    if (inline.kind === "code") {
      return <code key={index} className={`break-all font-mono text-[11px] ${weight}`}>{inline.text}</code>;
    }
    return <span key={index} className={weight}>{inline.text}</span>;
  });
}

export function Explanation({
  analysisId,
  subject,
  entry,
  tracing,
  isPath,
  onExplain,
  onSelectFile,
}: {
  analysisId: string;
  subject: "file" | "folder";
  entry: ExplanationEntry | undefined;
  tracing: boolean;
  isPath: (path: string) => boolean;
  onExplain: () => void;
  onSelectFile: (path: string) => void;
}) {
  const text = entry?.text ?? null;
  const blocks = useMemo(() => (text === null ? [] : parseProse(text, isPath)), [text, isPath]);
  const stale = entry?.freshness ? STALE[entry.freshness.state] : undefined;

  return (
    <div className="flex flex-col gap-2 px-3 py-2">
      <button
        type="button"
        onClick={onExplain}
        disabled={entry?.pending}
        className="h-6 self-start rounded-[2px] border border-border px-2 hover:bg-background disabled:text-muted"
      >
        {entry?.pending ? "Explaining" : "Explain"}
      </button>
      {!tracing && <p className="text-[11px] text-muted">Tracing is off. Calls work but are not recorded.</p>}
      {entry?.error && <p role="alert">{entry.error}</p>}
      {stale && (
        <div className="flex items-center justify-between gap-2 border border-border px-2 py-1">
          <p className="text-[11px]">{stale}</p>
          <form action={rerunAnalysis.bind(null, analysisId)}>
            <button type="submit" className="h-6 shrink-0 rounded-[2px] border border-border px-2 hover:bg-background">
              Re-analyse
            </button>
          </form>
        </div>
      )}
      {entry?.freshness?.state === "unknown" && (
        <p className="text-[11px] text-muted">Could not check for changes: {entry.freshness.reason}</p>
      )}
      {text === null && !entry?.error && !entry?.pending && (
        <p className="text-muted">No explanation has been written for this {subject}.</p>
      )}
      {blocks.map((block, index) =>
        block.kind === "paragraph" ? (
          <p key={index} className="leading-relaxed">
            <Inlines inlines={block.inlines} onSelectFile={onSelectFile} />
          </p>
        ) : (
          <ul key={index} className="flex list-disc flex-col gap-1 pl-4 leading-relaxed">
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>
                <Inlines inlines={item} onSelectFile={onSelectFile} />
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}
