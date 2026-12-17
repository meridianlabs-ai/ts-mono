import { isRecord } from "@tsmono/util";

import type { EvalRetryError, EvalSample } from "../types";

import { normalizeMessagesContent } from "./content";
import { normalizeEvents, normalizeModelOutput } from "./events";
import { normalizeProvenance } from "./log";
import { normalizeSampleScores } from "./scores";
import { normalizeSentinelStats } from "./sentinelStats";
import {
  normalizeModelFallbacks,
  normalizeModelUsageMap,
  normalizeSampleInput,
} from "./summary";
import { isWireTimeline, normalizeTimelines } from "./timeline";

/**
 * Normalize a raw EvalSample of any vintage into the current shape:
 * legacy migrations (mirroring pydantic's `EvalSample.migrate_deprecated`),
 * then read-time defaults for fields the type declares required.
 *
 * Does NOT expand pool refs or resolve `attachment://` refs — that stays
 * with the caller (see `resolveSample` in apps/inspect), which runs it on
 * the normalized result.
 */
export const normalizeEvalSample = (raw: unknown): EvalSample => {
  if (!isRecord(raw)) {
    throw new Error("Invalid sample data: expected an object");
  }
  const sample: Record<string, unknown> = { ...raw };

  // Legacy migration: events + attachments were nested under `transcript`.
  const transcript = sample["transcript"];
  if (isRecord(transcript)) {
    sample["events"] = transcript["events"];
    sample["attachments"] = transcript["content"];
    delete sample["transcript"];
  }
  // Legacy migration: a single `score` predates the `scores` map. Python
  // keys the converted score under a placeholder scorer name; the v1
  // whole-log migration (static-http fetch) uses the real scorer name when
  // it has the results context, so this only catches samples read alone.
  if ("score" in sample && !("scores" in sample)) {
    sample["scores"] = { scorer: sample["score"] };
    delete sample["score"];
  }

  sample["input"] = normalizeMessagesContent(
    normalizeSampleInput(sample["input"])
  );
  if (
    typeof sample["target"] !== "string" &&
    !Array.isArray(sample["target"])
  ) {
    sample["target"] = "";
  }
  sample["messages"] = Array.isArray(sample["messages"])
    ? normalizeMessagesContent(sample["messages"])
    : [];
  sample["output"] = normalizeModelOutput(sample["output"]);
  sample["scores"] = normalizeSampleScores(sample["scores"]);
  for (const field of ["metadata", "store", "attachments"]) {
    if (!isRecord(sample[field])) sample[field] = {};
  }
  // Usage entries carry their own required-with-default token fields.
  for (const field of ["model_usage", "role_usage"]) {
    sample[field] = normalizeModelUsageMap(sample[field]);
  }
  if ("sentinel_stats" in sample) {
    sample["sentinel_stats"] = normalizeSentinelStats(sample["sentinel_stats"]);
  }
  sample["events"] = normalizeEvents(sample["events"]);
  // Timelines are optional on a sample — absent stays absent — but each span
  // present carries required-with-default fields the timeline renderers read
  // unguarded. Entries that aren't timeline-shaped are dropped, as pydantic
  // would refuse them.
  const timelines = sample["timelines"];
  if (Array.isArray(timelines)) {
    sample["timelines"] = normalizeTimelines(
      (timelines as unknown[]).filter(isWireTimeline)
    );
  }

  // `count` on fallbacks defaults upstream; fill it so the renderer can read
  // it unguarded.
  if ("model_fallbacks" in sample) {
    sample["model_fallbacks"] = normalizeModelFallbacks(
      sample["model_fallbacks"]
    );
  }
  const invalidation = sample["invalidation"];
  if (isRecord(invalidation)) {
    sample["invalidation"] = normalizeProvenance(invalidation);
  } else if (invalidation !== undefined) {
    sample["invalidation"] = null;
  }
  if ("error_retries" in sample) {
    sample["error_retries"] = normalizeEvalRetryErrors(sample["error_retries"]);
  }

  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- boundary lift (#555): required fields are filled above; the rest is wire data TypeScript can't verify
  return sample as unknown as EvalSample;
};

const stringOrEmpty = (raw: unknown): string =>
  typeof raw === "string" ? raw : "";

// A value that isn't a list clears to null, the field's default. In a list,
// entries that aren't objects are dropped, and a message or traceback field
// that isn't a string becomes "", so the Retries tab can map and read every
// entry.
const normalizeEvalRetryErrors = (
  raw: unknown
): EvalRetryError[] | null | undefined => {
  if (raw === undefined || raw === null) return raw;
  if (!Array.isArray(raw)) return null;
  const retries: EvalRetryError[] = [];
  for (const retry of raw as unknown[]) {
    if (!isRecord(retry)) continue;
    const filled: EvalRetryError = {
      ...retry,
      message: stringOrEmpty(retry["message"]),
      traceback: stringOrEmpty(retry["traceback"]),
      traceback_ansi: stringOrEmpty(retry["traceback_ansi"]),
    };
    // Retry events render through the same transcript components as the
    // main stream; normalize recursively. Absent stays absent.
    if (retry["events"] !== undefined) {
      filled.events = normalizeEvents(retry["events"]);
    }
    retries.push(filled);
  }
  return retries;
};
