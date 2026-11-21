import { createHash } from "node:crypto";
import { fetchFileAt, parseRepoUrl, resolveHeadCommit } from "@/pipeline/fetch";

export type Freshness =
  | { state: "current" | "repo-moved" | "file-changed" | "file-removed" }
  | { state: "unknown"; reason: string };

/** `sha256` is null for a folder, which can only be compared at the commit level. */
export async function checkFreshness(repoUrl: string, commitSha: string, path: string, sha256: string | null): Promise<Freshness> {
  try {
    const ref = parseRepoUrl(repoUrl);
    const head = await resolveHeadCommit(ref);
    if (head === commitSha) return { state: "current" };
    if (sha256 === null) return { state: "repo-moved" };
    const content = await fetchFileAt(ref, head, path);
    if (!content) return { state: "file-removed" };
    return { state: createHash("sha256").update(content).digest("hex") === sha256 ? "repo-moved" : "file-changed" };
  } catch (error) {
    return { state: "unknown", reason: error instanceof Error ? error.message : String(error) };
  }
}
