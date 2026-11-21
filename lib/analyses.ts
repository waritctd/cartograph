import { compare } from "@/parser/graph";
import { isParseResult, withRequireTally, type ParseResult } from "@/parser/result";
import { createSupabaseServerClient } from "./supabase";

// No organization filter on purpose: the policy scopes this to the token's org.
export async function listAnalyses() {
  const { data } = await createSupabaseServerClient()
    .from("analyses")
    .select("id, status, stage, message, updated_at, created_at, projects(repo_url)")
    .order("created_at", { ascending: false })
    .limit(100)
    .throwOnError();
  return data;
}

// Null for another organization's analysis, because the policy hides the row.
export async function getAnalysis(id: string) {
  const { data } = await createSupabaseServerClient()
    .from("analyses")
    .select("id, status, stage, message, updated_at, commit_sha, projects(repo_url)")
    .eq("id", id)
    .maybeSingle()
    .throwOnError();
  return data;
}

/** Reads one consistent graph, and refuses one that doesn't add up. */
export async function getAnalysisGraph(id: string): Promise<ParseResult> {
  const { data } = await createSupabaseServerClient()
    .rpc("get_analysis_graph", { p_analysis_id: id })
    .throwOnError();
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error(`Analysis ${id} has no stored graph`);
  }
  const result: unknown = { ...data, coverage: withRequireTally(data.coverage) };
  if (!isParseResult(result)) throw new Error(`Stored graph for analysis ${id} does not match the parser contract`);
  result.files.sort((a, b) => compare(a.path, b.path));
  result.edges.sort((a, b) => compare(a.source, b.source) || compare(a.target, b.target));
  result.routes.sort((a, b) => compare(a.path, b.path) || compare(a.method, b.method) || compare(a.file, b.file));
  return result;
}
