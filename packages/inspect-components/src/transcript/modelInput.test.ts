import { describe, expect, it } from "vitest";

import {
  testModelEvent,
  testToolMessage,
  testUserMessage,
} from "@tsmono/inspect-common/testing";

import { withEventPools } from "./modelInput";
import { resolveMessageToEvent } from "./resolveMessageToEvent";
import { findAllMatches } from "./search/sampleSearch";
import { buildTimeline } from "./timeline/core";
import { groupRetryAttempts } from "./timeline/retryGrouping";
import { buildToolLabels, scopeMessageLabels } from "./transform/labels";

describe("pooled model events", () => {
  it("keeps message links, tool labels, and Find aligned through timeline copies", () => {
    const event = testModelEvent({
      uuid: "turn",
      input_refs: [
        [2, 3],
        [0, 1],
      ],
    });
    const events = withEventPools([event], {
      messages: [
        testUserMessage({ id: "question", content: "find me" }),
        testUserMessage({ id: "other", content: "not here" }),
        testToolMessage({ id: "tool", tool_call_id: "cmd" }),
      ],
      calls: [],
    }).map((item) => ({ ...item }));
    const { root } = buildTimeline(events);
    expect(resolveMessageToEvent("question", root)?.eventId).toBe("turn");
    expect(resolveMessageToEvent("other", root)).toBeUndefined();
    const labels = scopeMessageLabels(events, {
      tool: "1",
      question: "2",
      other: "3",
    });
    expect(labels).toEqual({ tool: "1", question: "2" });
    expect(buildToolLabels(events, labels)).toEqual({ cmd: "1" });
    expect(
      findAllMatches(events, "find me", new Map([["turn", "row"]]))
    ).toHaveLength(1);
    expect(JSON.stringify(events)).toBe(JSON.stringify([event]));
  });

  it("does not group calls with different pooled input lengths as retries", () => {
    const events = withEventPools(
      [
        testModelEvent({
          uuid: "failed",
          error: "timeout",
          input_refs: [[0, 1]],
        }),
        testModelEvent({ uuid: "success", input_refs: [[0, 2]] }),
      ],
      { messages: [testUserMessage(), testUserMessage()], calls: [] }
    );
    expect(groupRetryAttempts(events).events).toHaveLength(2);
  });
});
