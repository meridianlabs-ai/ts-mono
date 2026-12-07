import { describe, expect, it } from "vitest";

import {
  testInfoEvent,
  testModelEvent,
  testSpanBeginEvent,
  testStateEvent,
  testStepEvent,
  testStoreEvent,
  testSubtaskEvent,
  testToolEvent,
} from "@tsmono/inspect-common/testing";

import { eventNode } from "../testHelpers";

import {
  bulkCollapseDefaults,
  collectAllCollapsibleIds,
  computeDefaultCollapsedIds,
  effectiveCollapsedIds,
} from "./collapse";
import { kSandboxSignalName } from "./fixups";

// =============================================================================
// computeDefaultCollapsedIds
// =============================================================================

describe("computeDefaultCollapsedIds", () => {
  it.each([
    {
      desc: "successful non-agent tool",
      event: testToolEvent({ agent: null, failed: null }),
      collapsed: true,
    },
    {
      desc: "agent tool",
      event: testToolEvent({ agent: "handoff", failed: null }),
      collapsed: false,
    },
    {
      desc: "failed tool",
      event: testToolEvent({ agent: null, failed: true }),
      collapsed: false,
    },
    {
      desc: "init span",
      event: testSpanBeginEvent({ name: "init", type: null }),
      collapsed: true,
    },
    {
      desc: "sample_init span",
      event: testSpanBeginEvent({ name: "sample_init", type: null }),
      collapsed: true,
    },
    {
      desc: "sandbox-signal span",
      event: testSpanBeginEvent({ name: kSandboxSignalName, type: null }),
      collapsed: true,
    },
    {
      desc: "system_message solver step",
      event: testStepEvent({ type: "solver", name: "system_message" }),
      collapsed: true,
    },
    {
      desc: "subtask",
      event: testSubtaskEvent(),
      collapsed: true,
    },
    {
      desc: "model event",
      event: testModelEvent(),
      collapsed: false,
    },
    {
      desc: "info event",
      event: testInfoEvent(),
      collapsed: false,
    },
    {
      desc: "plain agent span",
      event: testSpanBeginEvent({ name: "agent", type: "agent" }),
      collapsed: false,
    },
    {
      desc: "state event with only a JSON diff",
      event: testStateEvent({
        changes: [
          { op: "replace", path: "/completed", value: true, replaced: false },
        ],
      }),
      collapsed: true,
    },
    {
      desc: "state event previewed as a new user message",
      event: testStateEvent({
        changes: [
          {
            op: "add",
            path: "/messages/3",
            value: { role: "user", content: "next question" },
            replaced: null,
          },
        ],
      }),
      collapsed: false,
    },
    {
      desc: "store event with only a JSON diff",
      event: testStoreEvent({
        changes: [{ op: "add", path: "/count", value: 1, replaced: null }],
      }),
      collapsed: true,
    },
    {
      desc: "store event previewed as a human-baseline session",
      event: testStoreEvent({
        changes: [
          {
            op: "add",
            path: "/HumanAgentState:logs",
            value: {},
            replaced: null,
          },
          {
            op: "add",
            path: "/HumanAgentState:answer",
            value: "x",
            replaced: null,
          },
        ],
      }),
      collapsed: false,
    },
  ] as const)(
    "$desc → collapsed by default: $collapsed",
    ({ event, collapsed }) => {
      const node = eventNode(event);
      expect(computeDefaultCollapsedIds([node])).toEqual(
        collapsed ? { [node.id]: true } : {}
      );
    }
  );

  it("traverses children", () => {
    const subtask = eventNode(testSubtaskEvent());
    const span = eventNode(
      testSpanBeginEvent({ name: "agent", type: "agent" }),
      [subtask]
    );
    expect(computeDefaultCollapsedIds([span])).toEqual({
      [subtask.id]: true,
    });
  });
});

// =============================================================================
// collectAllCollapsibleIds
// =============================================================================

describe("collectAllCollapsibleIds", () => {
  it("collects tree-collapsible and content-collapsible nodes recursively", () => {
    const model = eventNode(testModelEvent());
    const state = eventNode(testStateEvent());
    const info = eventNode(testInfoEvent());
    const tool = eventNode(testToolEvent(), [model]);
    const span = eventNode(testSpanBeginEvent({ name: "s", type: null }), [
      tool,
      state,
      info,
    ]);

    expect(collectAllCollapsibleIds([span])).toEqual({
      [span.id]: true,
      [tool.id]: true,
      [model.id]: true,
      [state.id]: true,
    });
  });
});

// =============================================================================
// effectiveCollapsedIds
// =============================================================================

describe("effectiveCollapsedIds", () => {
  it("is the defaults while nothing is recorded", () => {
    const defaults = { a: true };
    expect(effectiveCollapsedIds(defaults, undefined)).toBe(defaults);
  });

  it("lets a recorded choice override its default", () => {
    expect(effectiveCollapsedIds({ a: true }, { a: false, b: true })).toEqual({
      a: false,
      b: true,
    });
  });

  it("applies a default for a node that appeared after a recorded choice", () => {
    // e.g. State turned on in the filter after the user toggled a tool call.
    expect(
      effectiveCollapsedIds({ tool: true, state: true }, { tool: false })
    ).toEqual({ tool: false, state: true });
  });
});

// =============================================================================
// bulkCollapseDefaults
// =============================================================================

describe("bulkCollapseDefaults", () => {
  const tool = eventNode(testToolEvent());
  const model = eventNode(testModelEvent());
  const info = eventNode(testInfoEvent());
  const defaults = { [info.id]: true };

  it("is the per-event defaults without a bulk mode", () => {
    expect(bulkCollapseDefaults([tool, model, info], defaults, undefined)).toBe(
      defaults
    );
  });

  it.each([
    ["collapse", true],
    ["expand", false],
  ] as const)(
    "sets every collapsible node on %s and keeps the rest's defaults",
    (bulk, collapsed) => {
      expect(bulkCollapseDefaults([tool, model, info], defaults, bulk)).toEqual(
        { [tool.id]: collapsed, [model.id]: collapsed, [info.id]: true }
      );
    }
  );

  it("still yields to a recorded choice", () => {
    const base = bulkCollapseDefaults([tool, model], {}, "collapse");
    expect(effectiveCollapsedIds(base, { [tool.id]: false })).toEqual({
      [tool.id]: false,
      [model.id]: true,
    });
  });
});
