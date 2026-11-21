import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { listAnalyses } from "@/lib/analyses";

// State is told apart by shape because colour is reserved for edge direction
// and file kind.
function StateGlyph({ state }: { state: string }) {
  return (
    <svg viewBox="0 0 10 10" aria-hidden="true" className="size-2.5 shrink-0">
      <circle
        cx="5"
        cy="5"
        r="4"
        fill={state === "complete" ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.25"
      />
      {state === "running" && <path d="M5 1a4 4 0 0 1 0 8z" fill="currentColor" />}
      {state === "failed" && (
        <path d="M3.4 3.4l3.2 3.2m0-3.2L3.4 6.6" stroke="currentColor" strokeWidth="1.25" />
      )}
    </svg>
  );
}

// orgId comes from the session token, so no Clerk API call and it is in the
// server HTML. It is only displayed; the policy decides which rows come back.
async function Dashboard() {
  const { orgId } = await auth();
  if (!orgId) {
    return (
      <p className="px-3 py-6 text-muted">Choose an organization to see its analyses.</p>
    );
  }

  const analyses = await listAnalyses();

  return (
    <>
      <div className="flex h-8 items-center justify-between gap-3 border-b border-border px-3">
        <h1 className="font-medium">
          Analyses <span className="ml-1 font-normal text-muted tabular-nums">{analyses.length}</span>
        </h1>
        <code className="truncate font-mono text-[11px] text-muted">{orgId}</code>
      </div>
      {analyses.length === 0 ? (
        <div className="px-3 py-6">
          <p className="font-medium">No analyses yet</p>
          <p className="mt-0.5 text-muted">
            Repositories this organization maps will be listed here.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] border-collapse text-left">
            <thead className="bg-surface text-[11px] text-muted">
              <tr className="border-b border-border">
                <th scope="col" className="h-6 px-3 font-normal">Repository</th>
                <th scope="col" className="h-6 w-28 px-3 font-normal">State</th>
                <th scope="col" className="h-6 w-40 px-3 text-right font-normal">Created (UTC)</th>
              </tr>
            </thead>
            <tbody>
              {analyses.map((analysis) => (
                <tr key={analysis.id} className="border-b border-border">
                  <td className="h-7 px-3 font-mono">
                    {analysis.projects.repo_url.replace("https://github.com/", "")}
                  </td>
                  <td className="h-7 px-3">
                    <span className="flex items-center gap-1.5">
                      <StateGlyph state={analysis.status} />
                      {analysis.status}
                    </span>
                  </td>
                  <td className="h-7 px-3 text-right font-mono text-muted tabular-nums">
                    {new Date(analysis.created_at).toISOString().slice(0, 16).replace("T", " ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function Home() {
  return (
    <Suspense fallback={null}>
      <Dashboard />
    </Suspense>
  );
}
