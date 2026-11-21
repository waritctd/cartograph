export const STAGES = ["fetching", "selecting", "parsing", "storing"] as const;
export type Stage = (typeof STAGES)[number];

const STATUSES = ["queued", "running", "complete", "failed"] as const;
export type Status = (typeof STATUSES)[number];

export type Progress = {
  status: Status;
  stage: Stage | null;
  message: string | null;
  updatedAt: string;
};

export const STALE_AFTER_MS = 5 * 60 * 1000;

export const progressTopic = (analysisId: string) => `analysis:${analysisId}:progress`;
export const isUnfinished = (status: Status) => status === "queued" || status === "running";

const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  values.some((item) => item === value);

/** Broadcast payloads and database text columns are both unchecked at this boundary. */
export function parseProgress(value: unknown): Progress | null {
  if (typeof value !== "object" || value === null) return null;
  const { status, stage, message, updatedAt } = value as Record<string, unknown>;
  if (!isOneOf(STATUSES, status)) return null;
  if (stage !== null && !isOneOf(STAGES, stage)) return null;
  if (message !== null && typeof message !== "string") return null;
  if (typeof updatedAt !== "string" || Number.isNaN(Date.parse(updatedAt))) return null;
  return { status, stage, message, updatedAt };
}

export function progressFromRow(row: {
  status: string;
  stage: string | null;
  message: string | null;
  updated_at: string;
}): Progress {
  const progress = parseProgress({
    status: row.status,
    stage: row.stage,
    message: row.message,
    updatedAt: row.updated_at,
  });
  if (!progress) throw new Error(`Analysis row has an unknown state: ${row.status}/${row.stage}`);
  return progress;
}
