import { isRecord } from "@tsmono/util";

import type { EvalSample } from "../types";

import { normalizeMessagesContent } from "./content";
import {
  isOptionalNumber,
  normalizeEvents,
  normalizeModelOutput,
} from "./events";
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

  // `count` on fallbacks and the traceback pair on retry errors default
  // upstream; fill them so their renderers can read them unguarded.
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
  // Optional durations: a malformed one clears to null, its "absent" value,
  // rather than reaching the time formatters as a non-number.
  for (const field of ["total_time", "working_time"]) {
    if (!isOptionalNumber(sample[field])) sample[field] = null;
  }
  if (Array.isArray(sample["error_retries"])) {
    sample["error_retries"] = sample["error_retries"].map((retry: unknown) => {
      if (!isRecord(retry)) return retry;
      const fixed = { ...retry };
      for (const field of ["message", "traceback", "traceback_ansi"]) {
        if (typeof fixed[field] !== "string") fixed[field] = "";
      }
      // Retry events render through the same transcript components as the
      // main stream; normalize recursively. The field is optional — absent
      // stays absent.
      if (fixed["events"] !== undefined) {
        fixed["events"] = normalizeEvents(fixed["events"]);
      }
      return fixed;
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- boundary lift (#555): required fields are filled above; the rest is wire data TypeScript can't verify
  return sample as unknown as EvalSample;
};
