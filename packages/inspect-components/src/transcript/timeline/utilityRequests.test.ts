import { describe, expect, it } from "vitest";

import {
  testAnchorEvent,
  testAssistantMessage,
  testChatCompletionChoice,
  testModelEvent,
  testModelOutput,
  testSpanBeginEvent,
  testSpanEndEvent,
  testToolCall,
} from "@tsmono/inspect-common/testing";
import type {
  ChatMessageAssistant,
  Event,
  ModelEvent,
} from "@tsmono/inspect-common/types";

import {
  buildTimeline,
  spliceToTimeline,
  TimelineEvent,
  TimelineSpan,
  wrapUtilityRequests,
  type Timeline,
} from "./core";

/** A call's origin, or "utility" for an agent turn recorded with `utility` set. */
type Kind = ModelEvent["origin"];

const recorded = (kind: Kind): Partial<ModelEvent> =>
  kind === "utility" ? { origin: "agent", utility: true } : { origin: kind };

const text = testAssistantMessage({ content: "A summary." });
const callsTool = testAssistantMessage({
  content: "",
  tool_calls: [testToolCall()],
});
const usesServerTool = testAssistantMessage({
  content: [
    {
      type: "tool_use",
      tool_type: "web_search",
      id: "ws1",
      name: "web_search",
      arguments: "{}",
      result: "found",
    },
    { type: "text", text: "A summary." },
  ],
});

function call(
  uuid: string,
  kind: Kind,
  ...messages: ChatMessageAssistant[]
): TimelineEvent {
  return new TimelineEvent(
    testModelEvent({
      uuid,
      ...recorded(kind),
      output: testModelOutput({
        choices: (messages.length > 0 ? messages : [text]).map((message) =>
          testChatCompletionChoice({ message })
        ),
      }),
    })
  );
}

function span(
  id: string,
  content: (TimelineEvent | TimelineSpan)[],
  props: { utility?: boolean; branches?: TimelineSpan[] } = {}
): TimelineSpan {
  return new TimelineSpan({
    id,
    name: id,
    spanType: "agent",
    content,
    ...props,
  });
}

function timeline(root: TimelineSpan): Timeline {
  return { name: "Default", description: "", root };
}

/** A span's content: a call by uuid, a span as `[id, utility, content]`. */
function shape(node: TimelineSpan): unknown[] {
  return node.content.map((item) =>
    item.type === "event"
      ? item.event.uuid
      : [item.id, item.utility, shape(item)]
  );
}

describe("wrapUtilityRequests", () => {
  it("shows an agent turn recorded as utility that used no tool as a utility span", () => {
    const root = span("main", [
      call("m1", "agent", callsTool),
      call("u1", "utility"),
      call("m2", "agent"),
    ]);
    const shown = wrapUtilityRequests(timeline(root)).root;
    expect(shape(shown)).toEqual([
      "m1",
      ["utility-request-u1", true, ["u1"]],
      "m2",
    ]);
    const [, wrapper] = shown.content;
    expect(wrapper).toMatchObject({ name: "utility", spanType: "agent" });
  });

  it.each([
    ["makes a tool call", [callsTool]],
    ["uses a provider-side tool", [usesServerTool]],
    ["makes a tool call in a later choice", [text, callsTool]],
    ["uses a provider-side tool in a later choice", [text, usesServerTool]],
  ])("keeps a call recorded as utility that %s as a turn", (_, messages) => {
    const root = span("main", [
      call("m1", "agent", callsTool),
      call("u1", "utility", ...messages),
      call("m2", "agent"),
    ]);
    expect(shape(wrapUtilityRequests(timeline(root)).root)).toEqual([
      "m1",
      "u1",
      "m2",
    ]);
  });

  it("leaves other calls and the given timeline as they are", () => {
    const root = span("main", [
      call("m1", "agent"),
      call("n1", null),
      call("u1", "utility"),
      call("s1", "scorer"),
      new TimelineEvent(
        testModelEvent({ uuid: "f1", origin: "agent", utility: false })
      ),
    ]);
    const given = timeline(root);
    const shown = wrapUtilityRequests(given);
    expect(shape(shown.root)).toEqual([
      "m1",
      "n1",
      ["utility-request-u1", true, ["u1"]],
      "s1",
      "f1",
    ]);
    expect(shape(given.root)).toEqual(["m1", "n1", "u1", "s1", "f1"]);
    expect(shown).toMatchObject({ name: "Default", description: "" });
  });

  it("keeps the last call of a span whose every call would be hidden", () => {
    const root = span("main", [
      call("m1", "agent"),
      span("child", [call("u1", "utility"), call("u2", "utility")]),
    ]);
    expect(shape(wrapUtilityRequests(timeline(root)).root)).toEqual([
      "m1",
      ["child", false, [["utility-request-u1", true, ["u1"]], "u2"]],
    ]);
  });

  it("wraps in child spans and branches, and not inside a utility span", () => {
    const root = span(
      "main",
      [
        call("m1", "agent"),
        span("child", [call("c1", "agent"), call("u1", "utility")]),
        span("helper", [call("h1", "agent"), call("u2", "utility")], {
          utility: true,
        }),
      ],
      {
        branches: [
          span("branch", [call("u3", "utility"), call("b1", "agent")]),
        ],
      }
    );
    const shown = wrapUtilityRequests(timeline(root)).root;
    expect(shape(shown)).toEqual([
      "m1",
      ["child", false, ["c1", ["utility-request-u1", true, ["u1"]]]],
      ["helper", true, ["h1", "u2"]],
    ]);
    expect(shown.branches.map(shape)).toEqual([
      [["utility-request-u3", true, ["u3"]], "b1"],
    ]);
  });

  it("gives the same timeline when applied again", () => {
    const root = span("main", [
      call("u1", "utility"),
      span("child", [call("u2", "utility"), call("u3", "utility")]),
      call("m1", "agent"),
    ]);
    const once = wrapUtilityRequests(timeline(root));
    expect(shape(wrapUtilityRequests(once).root)).toEqual(shape(once.root));
  });

  it("is not applied by buildTimeline, which does not read the classification", () => {
    const events: Event[] = [
      testSpanBeginEvent({ id: "main", name: "main", type: "agent" }),
      testModelEvent({ uuid: "m1", span_id: "main", origin: "agent" }),
      testModelEvent({
        uuid: "u1",
        span_id: "main",
        origin: "agent",
        utility: true,
      }),
      testModelEvent({ uuid: "m2", span_id: "main", origin: "agent" }),
      testSpanEndEvent({ id: "main" }),
    ];
    const built = buildTimeline(events);
    expect(shape(built.root)).toEqual([["main", false, ["m1", "u1", "m2"]]]);
    expect(shape(wrapUtilityRequests(built).root)).toEqual([
      ["main", false, ["m1", ["utility-request-u1", true, ["u1"]], "m2"]],
    ]);
  });

  it.each([
    [
      "wraps a call of the branch",
      ["m1", "anchor", "m2"],
      ["u1", "b1"],
      ["m1", "a1", ["utility-request-u1", true, ["u1"]], "b1"],
    ],
    [
      "rewraps a call shown wrapped before the fork",
      ["m1", "u0", "anchor", "m2"],
      ["b1"],
      ["m1", ["utility-request-u0", true, ["u0"]], "a1", "b1"],
    ],
    [
      "keeps the last call when the spliced span would show none",
      ["u0", "anchor", "u2"],
      [],
      ["u0", "a1"],
    ],
  ])("the timeline spliced for a branch %s", (_, before, after, expected) => {
    const item = (id: string) =>
      id === "anchor"
        ? new TimelineEvent(testAnchorEvent({ anchor_id: "A1", uuid: "a1" }))
        : call(id, id.startsWith("u") ? "utility" : "agent");
    const branch = new TimelineSpan({
      id: "branch",
      name: "branch",
      spanType: "branch",
      branchedFrom: "A1",
      content: [
        ...after.map(item),
        new TimelineEvent(testAnchorEvent({ anchor_id: "B1", uuid: "end" })),
      ],
    });
    const shown = wrapUtilityRequests(
      timeline(span("main", before.map(item), { branches: [branch] }))
    ).root;
    const [target] = shown.branches;
    const spliced = target && spliceToTimeline(shown, target);
    expect(spliced && shape(spliced.root)).toEqual([...expected, "end"]);
  });
});
