import { describe, expect, it } from "vitest";

import {
  testInfoEvent,
  testModelEvent,
  testSandboxEvent,
  testScoreEvent,
  testSpanBeginEvent,
  testSpanEndEvent,
} from "@tsmono/inspect-common/testing";
import type { Event } from "@tsmono/inspect-common/types";

import { kSandboxSignalName } from "../transform/fixups";
import type { EventNode } from "../types";

import { buildEventNodes } from "./useEventNodes";

const at = (second: number) =>
  `2025-01-15T10:00:${String(second).padStart(2, "0")}Z`;

// Nothing here has a uuid, as in logs written before events carried one.
const events: Event[] = [
  testInfoEvent({ timestamp: at(1), data: "first note" }),
  testInfoEvent({ timestamp: at(2), data: "second note" }),
  testSandboxEvent({ timestamp: at(3), cmd: "ls first" }),
  testModelEvent({ timestamp: at(4) }),
  testSandboxEvent({ timestamp: at(5), cmd: "ls second" }),
];

// Each sandbox group's id, labelled by the command inside it.
const groupIds = (nodes: EventNode[]): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const node of nodes) {
    const isGroup =
      (node.event.event === "span_begin" || node.event.event === "step") &&
      node.event.name === kSandboxSignalName;
    const child = node.children[0]?.event;
    if (isGroup && child?.event === "sandbox") {
      result[child.cmd ?? ""] = node.id;
    }
  }
  return result;
};

describe("buildEventNodes ids", () => {
  it("keeps a generated group's id when a filter removes events before it", () => {
    const all = groupIds(buildEventNodes(events, false).eventNodes);
    const withoutInfo = groupIds(
      buildEventNodes(
        events.filter((e) => e.event !== "info"),
        false,
        undefined,
        events
      ).eventNodes
    );

    expect(Object.keys(all)).toEqual(["ls first", "ls second"]);
    expect(new Set(Object.values(all)).size).toBe(2);
    expect(withoutInfo).toEqual(all);
  });

  it("leaves the id of a span from the log alone", () => {
    // Uuid-less, span-based, model-graded: the pipeline copies this span.
    const scored: Event[] = [
      testSpanBeginEvent({
        id: "scorer-1",
        span_id: "scorer-1",
        name: "match",
        type: "scorer",
        timestamp: at(1),
      }),
      testModelEvent({ span_id: "scorer-1", timestamp: at(2) }),
      testScoreEvent({ span_id: "scorer-1", timestamp: at(3) }),
      testSpanEndEvent({
        id: "scorer-1",
        span_id: "scorer-1",
        timestamp: at(4),
      }),
    ];
    const scorerId = (nodes: EventNode[]) =>
      nodes.find((n) => n.event.event === "span_begin")?.id;

    const all = scorerId(buildEventNodes(scored, false).eventNodes);
    const withoutModel = scorerId(
      buildEventNodes(
        scored.filter((e) => e.event !== "model"),
        false,
        undefined,
        scored
      ).eventNodes
    );

    expect(all).toBeDefined();
    expect(withoutModel).toBe(all);
  });
});
