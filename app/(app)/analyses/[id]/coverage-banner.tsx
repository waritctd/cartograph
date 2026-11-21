import { summariseCoverage } from "@/lib/map/coverage";
import type { Coverage } from "@/parser/result";

// Native details: collapsed, the summary line still names the figure.
export function CoverageBanner({ coverage }: { coverage: Coverage }) {
  const summary = summariseCoverage(coverage);
  const figure =
    summary.percent === null
      ? "No imports of the repository's own code to measure"
      : `${summary.percent}% of internal imports resolved (${summary.resolved} of ${summary.attempted})`;

  return (
    <details className="shrink-0 border-b border-border bg-surface">
      <summary className="flex h-6 cursor-pointer items-center gap-2 px-3 tabular-nums">
        {summary.partial && <span className="font-medium">Partial graph.</span>}
        <span className={summary.partial ? "" : "text-muted"}>{figure}</span>
        <span className="ml-auto text-muted">
          {coverage.filesParsed} of {coverage.filesFound} files parsed
        </span>
      </summary>
      <div className="grid max-h-48 grid-cols-2 gap-x-6 overflow-y-auto border-t border-border px-3 py-1.5">
        <section>
          <h2 className="font-medium">Unresolved imports</h2>
          {summary.unresolved.length === 0 && <p className="text-muted">None</p>}
          {summary.unresolved.map(({ reason, count, examples }) => (
            <div key={reason} className="mt-1">
              <p className="flex justify-between gap-2 font-mono text-[11px]">
                {reason} <span className="tabular-nums">{count}</span>
              </p>
              {examples.map((item) => (
                <p key={`${item.file}:${item.line}:${item.specifier}`} className="truncate font-mono text-[11px] text-muted">
                  {item.file}:{item.line} {item.specifier}
                </p>
              ))}
            </div>
          ))}
        </section>
        <section>
          <h2 className="font-medium">Files not parsed</h2>
          {summary.skipped.length === 0 && <p className="text-muted">None</p>}
          {summary.skipped.map(({ reason, count }) => (
            <p key={reason} className="mt-1 flex justify-between gap-2 font-mono text-[11px]">
              {reason} <span className="tabular-nums">{count}</span>
            </p>
          ))}
          {summary.configProblems > 0 && (
            <p className="mt-1 flex justify-between gap-2 font-mono text-[11px]">
              unreadable config <span className="tabular-nums">{summary.configProblems}</span>
            </p>
          )}
        </section>
      </div>
    </details>
  );
}
