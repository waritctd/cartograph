import { spawn } from "node:child_process";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

// Counted after decompression: a small archive can expand without limit.
const MAX_UNPACKED_BYTES = 1_000_000_000;
const FETCH_TIMEOUT_MS = 120_000;

export type RepoRef = { owner: string; repo: string; url: string };

/** GitHub names are case-insensitive, so the url is lowercased to give one identity per repository. */
export function parseRepoUrl(input: string): RepoRef {
  const invalid = new Error(`Not a GitHub repository URL: ${input}`);
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw invalid;
  }
  if (url.protocol !== "https:" || !["github.com", "www.github.com"].includes(url.hostname)) {
    throw invalid;
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length !== 2) throw invalid;
  const owner = parts[0].toLowerCase();
  const repo = parts[1].replace(/\.git$/i, "").toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(owner)) throw invalid;
  if (!/^[a-z0-9._-]+$/.test(repo) || repo === "." || repo === "..") throw invalid;
  return { owner, repo, url: `https://github.com/${owner}/${repo}` };
}

/** Unauthenticated on purpose: no repository scope, no stored token. */
export async function resolveHeadCommit({ owner, repo }: RepoRef): Promise<string> {
  const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/commits/HEAD`, {
    headers: { Accept: "application/vnd.github.sha" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (response.status === 404) throw new Error(`${owner}/${repo} does not exist or is not public`);
  if (response.status === 409) throw new Error(`${owner}/${repo} is empty`);
  if (response.status === 403 || response.status === 429) {
    throw new Error("GitHub's rate limit for unauthenticated requests was reached. Try again later");
  }
  if (!response.ok) throw new Error(`GitHub returned ${response.status} for ${owner}/${repo}`);
  const sha = (await response.text()).trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`GitHub returned an invalid commit for ${owner}/${repo}`);
  return sha;
}

/** Null when the path does not exist at that commit. */
export async function fetchFileAt({ owner, repo }: RepoRef, sha: string, path: string): Promise<Buffer | null> {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${sha}/${encoded}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub returned ${response.status} for ${path}`);
  return Buffer.from(await response.arrayBuffer());
}

function limitBytes(max: number) {
  let total = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      total += chunk.length;
      if (total > max) done(new Error(`Repository is larger than ${max / 1_000_000} MB unpacked`));
      else done(null, chunk);
    },
  });
}

async function* chunks(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    await reader.cancel();
  }
}

/** Unpacks the repository into an existing empty directory and returns the exact commit it came from. */
export async function fetchRepository(ref: RepoRef, directory: string): Promise<{ commitSha: string }> {
  // Pinned to the sha so the recorded commit is the one downloaded, even if the branch moves.
  const commitSha = await resolveHeadCommit(ref);
  const response = await fetch(`https://codeload.github.com/${ref.owner}/${ref.repo}/tar.gz/${commitSha}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok || !response.body) {
    throw new Error(`Downloading ${ref.owner}/${ref.repo} failed with ${response.status}`);
  }

  const tar = spawn("tar", ["-xf", "-", "-C", directory, "--strip-components=1"], {
    stdio: ["pipe", "ignore", "pipe"],
  });
  let tarError = "";
  tar.stderr.on("data", (chunk: Buffer) => {
    tarError = (tarError + chunk.toString()).slice(-500);
  });
  const exited = new Promise<number | null>((resolve, reject) => {
    tar.once("error", reject);
    tar.once("close", resolve);
  });

  try {
    await pipeline(Readable.from(chunks(response.body)), createGunzip(), limitBytes(MAX_UNPACKED_BYTES), tar.stdin);
  } catch (error) {
    tar.kill();
    await exited.catch(() => null);
    throw error;
  }
  const code = await exited;
  if (code !== 0) throw new Error(`Unpacking failed: ${tarError.trim() || `tar exited ${code}`}`);
  return { commitSha };
}
