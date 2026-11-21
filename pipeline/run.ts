import { randomUUID } from "node:crypto";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types.ts";
import { assignRoles } from "../lib/ai/roles.ts";
import { STALE_AFTER_MS, type Stage } from "../lib/progress.ts";
import { parseRepository } from "../parser/parse.ts";
import { walkRepository } from "../parser/walk.ts";
import { fetchRepository, parseRepoUrl, type RepoRef } from "./fetch.ts";

// The secret key because a run outlives a Clerk session token. It bypasses
// row-level security, so callers must establish which organization is acting.
export function createPipelineClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!key || !url) throw new Error("SUPABASE_SECRET_KEY and NEXT_PUBLIC_SUPABASE_URL are required");
  return createClient<Database>(url, key, { auth: { persistSession: false } });
}

/** Returns the repository's one analysis, creating it only if this organization has none. */
export async function submitRepository(orgId: string, repo: RepoRef) {
  const db = createPipelineClient();
  await db.from("organizations").upsert({ id: orgId }, { ignoreDuplicates: true }).throwOnError();
  await db
    .from("projects")
    .upsert({ org_id: orgId, repo_url: repo.url }, { onConflict: "org_id,repo_url", ignoreDuplicates: true })
    .throwOnError();
  const { data: project } = await db
    .from("projects")
    .select("id")
    .eq("org_id", orgId)
    .eq("repo_url", repo.url)
    .single()
    .throwOnError();

  // The unique constraint decides, so two simultaneous submissions still make one row.
  const { data: inserted } = await db
    .from("analyses")
    .upsert({ org_id: orgId, project_id: project.id }, { onConflict: "org_id,project_id", ignoreDuplicates: true })
    .select("id")
    .throwOnError();
  if (inserted[0]) return { id: inserted[0].id, created: true };

  const { data: existing } = await db
    .from("analyses")
    .select("id")
    .eq("org_id", orgId)
    .eq("project_id", project.id)
    .single()
    .throwOnError();
  return { id: existing.id, created: false };
}

/** Atomically takes the run and returns its token. Null when a live run holds it; a stale one can be taken over. */
export async function claimAnalysis(analysisId: string) {
  const staleBefore = new Date(Date.now() - STALE_AFTER_MS).toISOString();
  const runId = randomUUID();
  const { data } = await createPipelineClient()
    .from("analyses")
    .update({
      run_id: runId,
      status: "running",
      stage: "fetching",
      message: "Downloading repository",
      updated_at: new Date().toISOString(),
    })
    .eq("id", analysisId)
    .or(`status.neq.running,updated_at.lt."${staleBefore}"`)
    .select("id")
    .throwOnError();
  return data.length > 0 ? runId : null;
}

/** Call after claimAnalysis. Any failure is written to the row rather than thrown. */
export async function executeAnalysis(analysisId: string, runId: string) {
  const db = createPipelineClient();
  let stage: Stage = "fetching";
  let directory: string | undefined;

  const advance = async (next: Stage, message: string) => {
    stage = next;
    const { data } = await db
      .from("analyses")
      .update({ stage: next, message, updated_at: new Date().toISOString() })
      .eq("id", analysisId)
      .eq("run_id", runId)
      .select("id")
      .throwOnError();
    // Stops the work. The failure write below is fenced too, so it changes nothing.
    if (data.length === 0) throw new Error("This run was replaced by a newer one");
  };

  try {
    const { data } = await db
      .from("analyses")
      .select("org_id, projects(repo_url)")
      .eq("id", analysisId)
      .single()
      .throwOnError();
    directory = await realpath(await mkdtemp(join(tmpdir(), "cartograph-")));
    const { commitSha } = await fetchRepository(parseRepoUrl(data.projects.repo_url), directory);

    await advance("selecting", "Selecting source files");
    const walk = walkRepository(directory);

    await advance("parsing", `Parsing ${walk.sources.length} source files`);
    // ponytail: parses on the server's main thread, so other requests wait. Use a worker if that hurts.
    const result = parseRepository(directory, walk);

    await advance("storing", `Storing ${result.files.length} files and ${result.edges.length} edges`);
    await db
      .rpc("store_analysis", { p_analysis_id: analysisId, p_run_id: runId, p_commit_sha: commitSha, p_result: result })
      .throwOnError();

    // After the store, so a labelling problem can never cost the analysis its graph.
    await assignRoles(db, { orgId: data.org_id, analysisId, runId, directory }, result.files);
  } catch (error) {
    await db
      .from("analyses")
      .update({
        status: "failed",
        stage,
        message: error instanceof Error ? error.message : String(error),
        updated_at: new Date().toISOString(),
      })
      .eq("id", analysisId)
      .eq("run_id", runId)
      .throwOnError();
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
  }
}
