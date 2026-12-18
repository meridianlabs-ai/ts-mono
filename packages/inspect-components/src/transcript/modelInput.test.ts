import { describe, expect, it } from "vitest";

import {
  testAssistantMessage,
  testChatCompletionChoice,
  testModelEvent,
  testModelOutput,
  testSystemMessage,
  testToolCall,
  testToolEvent,
  testToolMessage,
  testUserMessage,
} from "@tsmono/inspect-common/testing";

import { modelInput, PooledItems, withEventPools } from "./modelInput";
import { resolveMessageToEvent } from "./resolveMessageToEvent";
import { findAllMatches } from "./search/sampleSearch";
import { buildContentItems } from "./timeline/contentItems";
import { buildTimeline, TimelineEvent } from "./timeline/core";
import { groupRetryAttempts } from "./timeline/retryGrouping";
import { makeSpan, rawEventBuilders } from "./timeline/testHelpers";
import { collectRawEvents } from "./timeline/timelineEventNodes";
import { buildToolLabels, scopeMessageLabels } from "./transform/labels";

describe("pooled model events", () => {
  it("uses slice boundaries for both pages and message lookup", () => {
    const items = new PooledItems(
      ["A", "B", "C"],
      [null, [2], [-1, 3], [0, -1], [-20, -2], [2, 1]]
    );
    expect(items.length).toBe(4);
    expect(Array.from(items)).toEqual(["C", "A", "B", "A"]);
    expect(items.slice(1, 2)).toEqual(["A", "B"]);
  });

  it("stops at early matches in either direction even when ranges repeat", () => {
    const pool = Array.from({ length: 1000 }, (_, i) => i);
    const items = new PooledItems(pool, [
      [0, 0],
      [0, pool.length],
      [0, 1],
      [2, 1],
    ]);
    let reads = 0;
    const matches = (item: number) => {
      reads++;
      return item === 0;
    };
    expect(items.find(matches)).toBe(0);
    expect(items.findLast(matches)).toBe(0);
    expect(reads).toBe(2);

    const split = new PooledItems(pool, [
      [1, 2],
      [0, pool.length],
      [0, 1],
      [1, 2],
    ]);
    reads = 0;
    expect(split.find(matches)).toBe(0);
    expect(split.findLast(matches)).toBe(0);
    expect(reads).toBe(4);
  });

  it("skips overlapping ranges without losing late matches in either direction", () => {
    const pool = Array.from({ length: 10 }, (_, i) => i);
    const repeated = Array.from({ length: 100 }, () => [
      [1, 6],
      [4, 9],
    ]).flat();
    const items = new PooledItems(pool, [
      ...repeated,
      [9, 10],
      [0, 1],
      ...repeated,
    ]);
    let reads = 0;
    const match = (n: number) => {
      reads++;
      return n === 0 || n === 9;
    };
    expect(items.find(match)).toBe(9);
    expect(items.findLast(match)).toBe(0);
    expect(reads).toBeLessThanOrEqual(4 * pool.length);

    const shortTail = new PooledItems(pool, [
      [0, 9],
      [0, 1],
      [0, 1],
    ]);
    reads = 0;
    expect(
      shortTail.find((n) => {
        reads++;
        return n === 9;
      })
    ).toBeUndefined();
    expect(reads).toBeLessThanOrEqual(shortTail.length);
  });

  it("checks a repeated subset once even in a much larger pool", () => {
    const pool = Array.from({ length: 20_000 }, (_, i) => i);
    const items = new PooledItems(
      pool,
      Array.from({ length: 2000 }, () => [0, 20])
    );
    let reads = 0;
    const missing = (n: number) => {
      reads++;
      return n === 20;
    };
    expect(items.find(missing)).toBeUndefined();
    expect(items.findLast(missing)).toBeUndefined();
    expect(reads).toBe(40);
    expect(Array.from(items.inLastOccurrenceOrder())).toEqual(
      pool.slice(0, 20)
    );
    expect(items.length).toBe(40_000);
    expect(items.slice(19, 3)).toEqual([19, 0, 1]);
  });

  it("bounds timeline role lookups when input ranges repeat", () => {
    let reads = 0;
    const messages = Array.from({ length: 32 }, () => ({
      ...testAssistantMessage(),
      get role(): "assistant" {
        reads++;
        return "assistant";
      },
    }));
    const events = withEventPools(
      [
        testModelEvent({
          config: { max_tokens: 1 },
          input_refs: Array.from({ length: 1000 }, () => [0, messages.length]),
        }),
      ],
      { messages, calls: [] }
    );
    const { root } = buildTimeline(events);
    expect(root.content[0]?.type).toBe("event");
    expect(reads).toBeLessThanOrEqual(2 * messages.length);
  });

  it("classifies utility calls by the first system and last user in range order", () => {
    const messages = [
      testSystemMessage({ content: "helper" }),
      testUserMessage({ content: "warmup" }),
      testSystemMessage({ content: "main" }),
      testUserMessage({ content: "real question" }),
    ];
    const events = withEventPools(
      [
        testModelEvent({
          uuid: "primary",
          input_refs: [[2, 4]],
          output: testModelOutput({
            choices: [
              testChatCompletionChoice({
                message: testAssistantMessage({ tool_calls: [testToolCall()] }),
              }),
            ],
          }),
        }),
        testModelEvent({
          uuid: "same",
          input_refs: [
            [-2, 4],
            [0, 3],
            [3, 4],
          ],
          config: { max_tokens: 1 },
        }),
        testModelEvent({
          uuid: "warmup",
          input_refs: [
            [2, 4],
            [1, 3],
            [1, 2],
          ],
          config: { max_tokens: 1 },
        }),
        testModelEvent({
          uuid: "foreign",
          input_refs: [
            [3, 4],
            [0, 4],
          ],
        }),
      ],
      { messages, calls: [] }
    );
    const { root } = buildTimeline(events);
    expect(
      root.content.map((item) =>
        item.type === "span" ? item.id : item.event.uuid
      )
    ).toEqual(["primary", "same", "utility-warmup", "utility-foreign"]);
  });

  it("omits results already displayed in agent cards without expanding repeated ranges", () => {
    const agent = makeSpan("agent-cmd", 0, 1, 1, [], { spanType: "agent" });
    agent.agentResult = "done";
    const [model] = withEventPools(
      [
        testModelEvent({
          input_refs: [
            [0, 2],
            [1, 3],
          ],
        }),
      ],
      {
        messages: [
          testUserMessage({ id: "original" }),
          testToolMessage({ tool_call_id: "cmd" }),
          testUserMessage({ id: "next" }),
        ],
        calls: [],
      }
    );
    if (model?.event !== "model") throw new Error("model missing");
    const root = makeSpan("root", 0, 3, 2, [agent, new TimelineEvent(model)]);
    const filtered = collectRawEvents([root]).events.find(
      (e) => e.event === "model"
    );
    if (!filtered) throw new Error("model missing");
    expect(Array.from(modelInput(filtered), (m) => m.id)).toEqual([
      "original",
      "next",
    ]);
    expect(filtered).toMatchObject({ agentResultsFiltered: true });
    expect(modelInput(model).length).toBe(4);
  });

  it("bounds agent, citation, branch and label lookups while preserving range order", () => {
    const { base, spanBegin, spanEnd } = rawEventBuilders();
    let reads = 0;
    const messages = ["first", "last", ""].map((content) => ({
      ...testToolMessage({ content }),
      get tool_call_id() {
        reads++;
        return "cmd";
      },
      get id() {
        reads++;
        return content || "empty";
      },
    }));
    const events = withEventPools(
      [
        spanBegin("agent-cmd", "helper", "agent", null),
        testModelEvent({ ...base(), uuid: "inside", span_id: "agent-cmd" }),
        spanEnd("agent-cmd"),
        testModelEvent({
          ...base(),
          uuid: "outer",
          input_refs: [
            ...Array.from({ length: 1000 }, (): [number, number] => [0, 3]),
            [0, 1],
            [2, 3],
          ],
        }),
      ],
      { messages, calls: [] }
    );
    const { root } = buildTimeline(events);
    expect(root.content[0]).toMatchObject({
      id: "agent-cmd",
      agentResult: "first",
    });
    expect(resolveMessageToEvent("last", root)?.eventId).toBe("agent-cmd");
    expect(resolveMessageToEvent("absent", root)).toBeUndefined();
    const branch = makeSpan("branch", 0, 1, 0, []);
    branch.branchedFrom = "absent";
    root.branches.push(branch);
    expect(buildContentItems(root).at(-1)?.type).toBe("branch_card");
    const labels = scopeMessageLabels(events, {
      first: "1",
      last: "2",
      absent: "3",
    });
    expect(labels).toEqual({ first: "1", last: "2" });
    expect(buildToolLabels(events, labels)).toEqual({ cmd: "1" });
    expect(reads).toBeLessThan(100);
  });

  it("uses the first cited tool in range order unless an agent has the same message ID", () => {
    const events = withEventPools(
      [
        testToolEvent({ id: "first", uuid: "event-1" }),
        testToolEvent({ id: "second", uuid: "event-2" }),
        testModelEvent({
          uuid: "model",
          input_refs: [
            [1, 2],
            [0, 3],
          ],
        }),
      ],
      {
        messages: ["first", "second", "helper"].map((tool_call_id) =>
          testToolMessage({ id: "shared", tool_call_id })
        ),
        calls: [],
      }
    );
    const root = makeSpan(
      "root",
      0,
      1,
      0,
      events.map((event) => new TimelineEvent(event))
    );
    expect(resolveMessageToEvent("shared", root)?.eventId).toBe("event-2");
    root.content.unshift(
      makeSpan("agent-helper", 0, 1, 0, [], { spanType: "agent" })
    );
    expect(resolveMessageToEvent("shared", root)?.eventId).toBe("agent-helper");
  });

  it("finds an error shown in Summary even when the tool has no event", () => {
    const events = withEventPools(
      [testModelEvent({ uuid: "turn", input_refs: [[0, 501]] })],
      {
        messages: [
          ...Array.from({ length: 500 }, () => testUserMessage()),
          testToolMessage({
            tool_call_id: "no-event",
            content: "",
            error: { type: "timeout", message: "unique-timeout" },
          }),
        ],
        calls: [],
      }
    );
    expect(
      findAllMatches(events, "unique-timeout", new Map([["turn", "row"]]))
    ).toHaveLength(1);
  });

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

  it.each([
    [500, 1],
    [501, 0],
  ])(
    "searches the same summary shown for %i pooled messages",
    (length, matches) => {
      const events = withEventPools(
        [testModelEvent({ uuid: "turn", input_refs: [[0, length]] })],
        {
          messages: Array.from({ length }, (_, i) =>
            testUserMessage({ content: i === 0 ? "first question" : "more" })
          ),
          calls: [],
        }
      );
      expect(
        findAllMatches(events, "first question", new Map([["turn", "row"]]))
      ).toHaveLength(matches);
    }
  );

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
