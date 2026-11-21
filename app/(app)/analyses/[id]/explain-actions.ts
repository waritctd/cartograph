"use server";

import { getAnalysis, getAnalysisGraph } from "@/lib/analyses";
import { explainTarget } from "@/lib/ai/explain";
import { checkFreshness, type Freshness } from "@/lib/freshness";

export type ExplainResult = { ok: true; text: string } | { ok: false; error: string };

// The policy decides whether this row comes back, so it is also the access check.
async function load(analysisId: string) {
  const analysis = await getAnalysis(analysisId);
  if (!analysis || analysis.status !== "complete" || !analysis.commit_sha) {
    throw new Error("This analysis isn't available");
  }
  return { analysis, commitSha: analysis.commit_sha, graph: await getAnalysisGraph(analysisId) };
}

// Returned rather than thrown, because production redacts thrown action errors.
export async function explain(analysisId: string, target: string): Promise<ExplainResult> {
  try {
    const { analysis, commitSha, graph } = await load(analysisId);
    const result = await explainTarget({
      graph,
      orgId: analysis.org_id,
      repoUrl: analysis.projects.repo_url,
      commitSha,
      target,
    });
    if (!result) return { ok: false, error: "That isn't a file or folder in this analysis" };
    return { ok: true, text: result.text };
  } catch (error) {
    console.error("Explain failed", error);
    return { ok: false, error: error instanceof Error ? error.message : "The explanation failed" };
  }
}

export async function freshnessOf(analysisId: string, target: string): Promise<Freshness> {
  try {
    const { analysis, commitSha, graph } = await load(analysisId);
    const file = graph.files.find(({ path }) => path === target);
    return await checkFreshness(analysis.projects.repo_url, commitSha, target, file?.sha256 ?? null);
  } catch (error) {
    return { state: "unknown", reason: error instanceof Error ? error.message : "The check failed" };
  }
}
