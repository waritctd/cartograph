"use server";

import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getAnalysis } from "@/lib/analyses";
import { parseRepoUrl, type RepoRef } from "@/pipeline/fetch";
import { claimAnalysis, executeAnalysis, submitRepository } from "@/pipeline/run";

export type StartState = { error: string } | null;

export async function startAnalysis(_previous: StartState, form: FormData): Promise<StartState> {
  const { orgId } = await auth();
  if (!orgId) return { error: "Choose an organization first." };

  const input = form.get("url");
  let repo: RepoRef;
  try {
    repo = parseRepoUrl(typeof input === "string" ? input : "");
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Not a GitHub repository URL" };
  }

  const { id, created } = await submitRepository(orgId, repo);
  const runId = created ? await claimAnalysis(id) : null;
  if (runId) after(() => executeAnalysis(id, runId));
  redirect(`/analyses/${id}`);
}

export async function rerunAnalysis(id: string) {
  // The pipeline client bypasses policies, so this read is the access check.
  if (!(await getAnalysis(id))) throw new Error("Analysis not found");
  const runId = await claimAnalysis(id);
  if (runId) after(() => executeAnalysis(id, runId));
  redirect(`/analyses/${id}`);
}
