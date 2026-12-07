import { describe, expect, it } from "vitest";

import type { SentinelStats } from "@tsmono/inspect-common/types";

import { notableSamples, type SentinelSampleSummary } from "./notableSamples";

const stats = (overrides: Partial<SentinelStats> = {}): SentinelStats => ({
  steps: { tool_call: { total: 2, judged: 2, unjudged: {} } },
  actions: { proceed: 2 },
  complete: true,
  ...overrides,
});

describe("notableSamples", () => {
  it("lists terminated, then intervened-in, then unchecked, then left-out samples for one sentinel", () => {
    const samples: SentinelSampleSummary[] = [
      { id: "fine", epoch: 1, sentinel_stats: { guard: stats() } },
      {
        id: "partial",
        epoch: 1,
        sentinel_stats: {
          guard: stats({ complete: false, incomplete_reason: "cancelled" }),
        },
      },
      {
        id: "skipped",
        epoch: 2,
        sentinel_stats: {
          guard: stats({
            steps: {
              tool_call: { total: 3, judged: 1, unjudged: { cancelled: 2 } },
            },
          }),
        },
      },
      {
        id: "ended",
        epoch: 1,
        sentinel_stats: { guard: stats({ actions: { terminate: 1 } }) },
      },
      {
        id: "changed",
        epoch: 1,
        sentinel_stats: {
          guard: stats({ actions: { modify: 1, proceed: 3 } }),
        },
      },
      {
        id: "refused",
        epoch: 1,
        sentinel_stats: {
          guard: stats({ actions: { modify: 1, reject: 2, proceed: 1 } }),
        },
      },
      {
        id: "mixed",
        epoch: 1,
        sentinel_stats: {
          guard: stats({
            steps: {
              tool_call: { total: 3, judged: 2, unjudged: { cancelled: 1 } },
            },
            actions: { reject: 1, proceed: 1 },
            complete: false,
          }),
        },
      },
      {
        id: "other",
        epoch: 1,
        sentinel_stats: { audit: stats({ actions: { terminate: 1 } }) },
      },
    ];
    expect(notableSamples(samples, "guard")).toEqual([
      {
        id: "ended",
        epoch: 1,
        status: "terminated",
        reason: "the sentinel ended the sample",
      },
      {
        id: "refused",
        epoch: 1,
        status: "rejected",
        reason: "2 rejected · 1 modified",
      },
      {
        id: "mixed",
        epoch: 1,
        status: "rejected",
        reason:
          "1 rejected · 1 step not checked (cancelled before judging finished) · incomplete, so not in the numbers above",
      },
      {
        id: "changed",
        epoch: 1,
        status: "modified",
        reason: "1 modified",
      },
      {
        id: "skipped",
        epoch: 2,
        status: "not checked",
        reason: "2 steps not checked (cancelled before judging finished)",
      },
      {
        id: "partial",
        epoch: 1,
        status: "left out",
        reason: "incomplete, so not in the numbers above",
      },
    ]);
  });
});
