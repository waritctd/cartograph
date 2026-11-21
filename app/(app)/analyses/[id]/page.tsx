import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { tracingEnabled } from "@/lib/ai/client";
import { getAnalysis, getAnalysisGraph } from "@/lib/analyses";
import { progressFromRow } from "@/lib/progress";
import { rerunAnalysis } from "../../actions";
import { CoverageBanner } from "./coverage-banner";
import { MapCanvas } from "./map-canvas";
import { ProgressView } from "./progress-view";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function Explorer({ id, repository }: { id: string; repository: string }) {
  const graph = await getAnalysisGraph(id);
  return (
    <>
      <CoverageBanner coverage={graph.coverage} />
      {graph.files.length === 0 ? (
        <p className="px-3 py-2 text-muted">No source files were parsed, so there is nothing to map.</p>
      ) : (
        /* Column widths are fixed so later phases fill the shell without moving it. */
        <div className="grid min-h-0 flex-1 grid-cols-[176px_minmax(0,1fr)_320px] grid-rows-[minmax(0,1fr)] overflow-hidden">
          <MapCanvas
            analysisId={id}
            aiRoles={graph.aiRoles}
            tracing={tracingEnabled()}
            repository={repository}
            adapter={graph.adapter}
            files={graph.files}
            edges={graph.edges}
            routes={graph.routes}
          />
        </div>
      )}
    </>
  );
}

async function Analysis({ params }: { params: PageProps<"/analyses/[id]">["params"] }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const analysis = await getAnalysis(id);
  if (!analysis) notFound();
  const repository = analysis.projects.repo_url.replace("https://github.com/", "");
  const complete = analysis.status === "complete";

  return (
    <div className="flex h-[calc(100dvh-2.5rem)] flex-col">
      <div className="flex h-8 shrink-0 items-center gap-3 border-b border-border px-3">
        <Link href="/" className="text-muted">Analyses</Link>
        <h1 className="truncate font-mono font-medium">{repository}</h1>
        <div className="ml-auto flex items-center gap-3">
          {analysis.commit_sha && (
            <code className="font-mono text-[11px] text-muted">{analysis.commit_sha.slice(0, 7)}</code>
          )}
          {complete && (
            <form action={rerunAnalysis.bind(null, analysis.id)}>
              <button type="submit" className="h-6 border border-border px-2">Re-run</button>
            </form>
          )}
        </div>
      </div>
      {complete && analysis.message && (
        <p className="shrink-0 border-b border-border px-3 py-1 text-[11px] text-muted">{analysis.message}</p>
      )}
      {complete ? (
        <Explorer id={analysis.id} repository={repository} />
      ) : (
        <ProgressView id={analysis.id} initial={progressFromRow(analysis)} />
      )}
    </div>
  );
}

export default function AnalysisPage({ params }: PageProps<"/analyses/[id]">) {
  return (
    <Suspense fallback={null}>
      <Analysis params={params} />
    </Suspense>
  );
}
