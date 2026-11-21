import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { Suspense } from "react";
import { listAnalyses } from "@/lib/analyses";
import { progressFromRow } from "@/lib/progress";
import { AnalysisState } from "./analysis-state";
import { AnalyzeForm } from "./analyze-form";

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
      <AnalyzeForm />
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
                    <Link href={`/analyses/${analysis.id}`}>
                      {analysis.projects.repo_url.replace("https://github.com/", "")}
                    </Link>
                  </td>
                  <td className="h-7 px-3">
                    <AnalysisState id={analysis.id} initial={progressFromRow(analysis)} />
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
