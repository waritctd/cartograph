import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { wrapAnthropic } from "langsmith/wrappers/anthropic";

// Exact versions, never aliases. Each is part of its own cache keys, so
// re-pinning one invalidates only that model's entries.
export const EXPLAIN_MODEL = "claude-opus-5-5";
export const ROLE_MODEL = "claude-haiku-5-5";

let client: ReturnType<typeof wrapAnthropic<Anthropic>> | undefined;

/** The only place the AI client is constructed, so no call can skip tracing. */
export function ai() {
  client ??= wrapAnthropic(new Anthropic());
  return client;
}

export const tracingEnabled = () =>
  process.env.LANGSMITH_TRACING === "true" && Boolean(process.env.LANGSMITH_API_KEY?.trim());

export const cacheKey = (parts: unknown) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
