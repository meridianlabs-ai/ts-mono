import type { CompactionEvent } from "../types";

/**
 * The error message of a compaction that failed, or undefined if it completed.
 *
 * Inspect logs a compaction that raised as a CompactionEvent with
 * `metadata.error`; the conversation was left as it was, so the event is not
 * a boundary in it.
 */
export const compactionError = (event: CompactionEvent): string | undefined => {
  const error = event.metadata?.error;
  if (error === undefined || error === null) return undefined;
  return typeof error === "string" ? error : JSON.stringify(error);
};
