import { compare } from "@/parser/graph";
import { isParseResult, withRequireTally, type ParseResult } from "@/parser/result";
import { createSupabaseServerClient } from "./supabase";

// PostgREST caps a response at 1000 rows, so a larger graph has to be paged or
// it would come back quietly truncated.
const PAGE_SIZE = 1000;

async function readAll<T extends { id: string }>(readPage: (after: string) => PromiseLike<T[]>) {
  const rows: T[] = [];
  let after = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const page = await readPage(after);
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
    after = page[page.length - 1].id;
  }
}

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

/** Rebuilds the parser's output from stored rows, and refuses a graph that doesn't add up. */
export async function getAnalysisGraph(id: string): Promise<ParseResult> {
  const db = createSupabaseServerClient();
  const [{ data: analysis }, fileRows, edgeRows, routeRows] = await Promise.all([
    db.from("analyses").select("adapter, coverage").eq("id", id).single().throwOnError(),
    readAll(async (after) => {
      const { data } = await db
        .from("files")
        .select("id, path, module, lines, sha256, fan_in, fan_out, commonjs_exports, file_roles(role, units)")
        .eq("analysis_id", id)
        .gt("id", after)
        .order("id")
        .limit(PAGE_SIZE)
        .throwOnError();
      return data;
    }),
    readAll(async (after) => {
      const { data } = await db
        .from("edges")
        .select("id, source_file_id, target_file_id, kinds, type_only")
        .eq("analysis_id", id)
        .gt("id", after)
        .order("id")
        .limit(PAGE_SIZE)
        .throwOnError();
      return data;
    }),
    readAll(async (after) => {
      const { data } = await db
        .from("routes")
        .select("id, method, path, file_id")
        .eq("analysis_id", id)
        .gt("id", after)
        .order("id")
        .limit(PAGE_SIZE)
        .throwOnError();
      return data;
    }),
  ]);

  const pathOf = new Map(fileRows.map((file) => [file.id, file.path]));
  const result: unknown = {
    version: 1,
    adapter: analysis.adapter,
    coverage: withRequireTally(analysis.coverage),
    files: fileRows
      .map((file) => ({
        path: file.path,
        module: file.module,
        lines: file.lines,
        sha256: file.sha256,
        fanIn: file.fan_in,
        fanOut: file.fan_out,
        role: file.file_roles?.role ?? null,
        roleUnits: file.file_roles?.units ?? 0,
        commonjsExports: file.commonjs_exports,
      }))
      .sort((a, b) => compare(a.path, b.path)),
    edges: edgeRows
      .map((edge) => ({
        source: pathOf.get(edge.source_file_id),
        target: pathOf.get(edge.target_file_id),
        kinds: edge.kinds,
        typeOnly: edge.type_only,
      }))
      .sort((a, b) => compare(a.source ?? "", b.source ?? "") || compare(a.target ?? "", b.target ?? "")),
    routes: routeRows
      .map((route) => ({ method: route.method, path: route.path, file: pathOf.get(route.file_id) }))
      .sort(
        (a, b) =>
          compare(a.path, b.path) || compare(a.method, b.method) || compare(a.file ?? "", b.file ?? ""),
      ),
  };
  if (!isParseResult(result)) throw new Error(`Stored graph for analysis ${id} does not match the parser contract`);
  return result;
}
