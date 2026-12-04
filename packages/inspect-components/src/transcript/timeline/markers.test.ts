import { describe, expect, it } from "vitest";

import {
  testAssistantMessage,
  testChatCompletionChoice,
  testCompactionEvent,
  testModelEvent,
  testModelOutput,
  testModelUsage,
  testToolEvent,
} from "@tsmono/inspect-common/testing";
import type { ModelEvent, ToolEvent } from "@tsmono/inspect-common/types";

import { TimelineEvent, TimelineSpan } from "./core";
import { collectMarkers, isCompactionEvent, isErrorEvent } from "./markers";
import {
  getScenarioRoot,
  makeSpan,
  S5_MARKERS,
  S7_FLAT,
  S11A_BRANCHES,
  ts,
} from "./testHelpers";

// =============================================================================
// Test helpers
// =============================================================================

function makeBranchObj(
  branchedFrom: string,
  content: TimelineEvent[]
): TimelineSpan {
  return new TimelineSpan({
    id: `branch-${branchedFrom || "empty"}`,
    name: "branch",
    spanType: "branch",
    branchedFrom,
    content,
  });
}

// One assistant choice carrying a message id — built through the real builders
// so the shape is checked rather than asserted.
const messageChoices = (messageId: string): ModelEvent["output"]["choices"] => [
  testChatCompletionChoice({
    message: testAssistantMessage({ id: messageId }),
    stop_reason: "stop",
  }),
];

function makeModelEventNode(
  startSec: number,
  options?: {
    error?: string;
    outputError?: string;
    uuid?: string;
    messageId?: string;
  }
): TimelineEvent {
  const event = testModelEvent({
    model: "test",
    output: testModelOutput({
      model: "test",
      choices: options?.messageId ? messageChoices(options.messageId) : [],
      error: options?.outputError ?? null,
      usage: testModelUsage({
        input_tokens: 50,
        output_tokens: 50,
        total_tokens: 100,
      }),
    }),
    timestamp: ts(startSec).toISOString(),
    working_start: startSec,
    working_time: 1,
    completed: ts(startSec + 1).toISOString(),
    error: options?.error ?? null,
    uuid: options?.uuid ?? null,
  });
  return new TimelineEvent(event);
}

function makeToolEventNode(
  startSec: number,
  options?: {
    error?: NonNullable<ToolEvent["error"]>;
    uuid?: string;
  }
): TimelineEvent {
  const event = testToolEvent({
    function: "test_tool",
    id: `call-${startSec}`,
    result: "ok",
    timestamp: ts(startSec).toISOString(),
    working_start: startSec,
    working_time: 1,
    error: options?.error ?? null,
    failed: options?.error ? true : null,
    completed: ts(startSec + 1).toISOString(),
    uuid: options?.uuid ?? null,
  });
  return new TimelineEvent(event);
}

function makeCompactionEventNode(
  startSec: number,
  options?: { uuid?: string; error?: string }
): TimelineEvent {
  const event = testCompactionEvent({
    type: "summary",
    tokens_before: 10000,
    tokens_after: options?.error ? null : 5000,
    metadata: options?.error ? { error: options.error } : null,
    timestamp: ts(startSec).toISOString(),
    working_start: startSec,
    uuid: options?.uuid ?? null,
  });
  return new TimelineEvent(event);
}

// =============================================================================
// isErrorEvent
// =============================================================================

describe("isErrorEvent", () => {
  it("returns true for ToolEvent with error", () => {
    const node = makeToolEventNode(0, {
      error: { message: "fail", type: "timeout" },
    });
    expect(isErrorEvent(node.event)).toBe(true);
  });

  it("returns false for ToolEvent without error", () => {
    const node = makeToolEventNode(0);
    expect(isErrorEvent(node.event)).toBe(false);
  });

  it("returns true for ModelEvent with event.error", () => {
    const node = makeModelEventNode(0, { error: "Rate limit exceeded" });
    expect(isErrorEvent(node.event)).toBe(true);
  });

  it("returns false for ModelEvent with only output.error", () => {
    // output.error is a soft-refusal/content-filter channel that the
    // transcript's ModelEventView does not render, so it must not produce
    // an error marker on its own.
    const node = makeModelEventNode(0, { outputError: "API error" });
    expect(isErrorEvent(node.event)).toBe(false);
  });

  it("returns false for ModelEvent without error", () => {
    const node = makeModelEventNode(0);
    expect(isErrorEvent(node.event)).toBe(false);
  });

  it("returns false for CompactionEvent", () => {
    const node = makeCompactionEventNode(0);
    expect(isErrorEvent(node.event)).toBe(false);
  });

  it("returns true for a failed CompactionEvent", () => {
    const node = makeCompactionEventNode(0, { error: "provider failed" });
    expect(isErrorEvent(node.event)).toBe(true);
  });
});

// =============================================================================
// isCompactionEvent
// =============================================================================

describe("isCompactionEvent", () => {
  it("returns true for CompactionEvent", () => {
    const node = makeCompactionEventNode(0);
    expect(isCompactionEvent(node.event)).toBe(true);
  });

  it("returns false for ModelEvent", () => {
    const node = makeModelEventNode(0);
    expect(isCompactionEvent(node.event)).toBe(false);
  });

  it("returns false for ToolEvent", () => {
    const node = makeToolEventNode(0);
    expect(isCompactionEvent(node.event)).toBe(false);
  });
});

// =============================================================================
// collectMarkers
// =============================================================================

describe("collectMarkers", () => {
  // ---------------------------------------------------------------------------
  // S5 (inline markers)
  // ---------------------------------------------------------------------------
  describe("S5 inline markers", () => {
    it("collects error and compaction markers from child span", () => {
      const transcript = getScenarioRoot(S5_MARKERS);

      // The markers are in the Agent child, not in Transcript directly
      const agent = transcript.content.find(
        (c): c is TimelineSpan => c.type === "span" && c.name === "Agent"
      );
      expect(agent).toBeDefined();

      const markers = collectMarkers(agent!, "direct");

      // S5 Agent has: 1 model error (sec 20), 1 tool error (sec 31), 1 compaction (sec 39)
      const errors = markers.filter((m) => m.kind === "error");
      const compactions = markers.filter((m) => m.kind === "compaction");

      expect(errors).toHaveLength(2);
      expect(compactions).toHaveLength(1);
    });

    it("collects markers from children when depth=children", () => {
      const transcript = getScenarioRoot(S5_MARKERS);

      // Transcript → Agent; depth=children should find Agent's markers
      const markers = collectMarkers(transcript, "children");

      const errors = markers.filter((m) => m.kind === "error");
      const compactions = markers.filter((m) => m.kind === "compaction");

      expect(errors).toHaveLength(2);
      expect(compactions).toHaveLength(1);
    });
  });

  // ---------------------------------------------------------------------------
  // S7 (flat, no errors)
  // ---------------------------------------------------------------------------
  describe("S7 flat transcript", () => {
    it("returns empty markers when no errors or compactions", () => {
      const node = getScenarioRoot(S7_FLAT);
      const markers = collectMarkers(node, "direct");

      expect(markers).toHaveLength(0);
    });
  });

  // ---------------------------------------------------------------------------
  // Depth modes
  // ---------------------------------------------------------------------------
  describe("failed compaction", () => {
    it("is an error marker, not a compaction marker", () => {
      const span = makeSpan("Agent", 0, 30, 1000, [
        makeCompactionEventNode(5, { uuid: "done" }),
        makeCompactionEventNode(10, {
          uuid: "failed",
          error: "provider failed",
        }),
      ]);

      const markers = collectMarkers(span, "direct");

      expect(markers.map((m) => [m.kind, m.reference, m.tooltip])).toEqual([
        ["compaction", "done", "Context compaction: 10,000 → 5,000 tokens"],
        ["error", "failed", "Compaction failed: provider failed"],
      ]);
    });
  });

  describe("depth modes", () => {
    it("direct: collects only from own events", () => {
      const childSpan = makeSpan("Child", 10, 20, 1000, [
        makeToolEventNode(12, {
          error: { message: "child error", type: "unknown" },
        }),
      ]);
      const parent = makeSpan("Parent", 0, 30, 1000, [
        makeModelEventNode(2, { error: "parent error" }),
        childSpan,
      ]);

      const markers = collectMarkers(parent, "direct");

      expect(markers).toHaveLength(1);
      expect(markers[0]!.kind).toBe("error");
      expect(markers[0]!.timestamp).toEqual(ts(2));
    });

    it("children: collects from own events + direct child spans", () => {
      const grandchild = makeSpan("Grandchild", 15, 18, 1000, [
        makeCompactionEventNode(16),
      ]);
      const child = makeSpan("Child", 10, 20, 1000, [
        makeToolEventNode(12, {
          error: { message: "child error", type: "unknown" },
        }),
        grandchild,
      ]);
      const parent = makeSpan("Parent", 0, 30, 1000, [
        makeModelEventNode(2, { error: "parent error" }),
        child,
      ]);

      const markers = collectMarkers(parent, "children");

      // parent error + child error = 2 (grandchild compaction not included)
      expect(markers).toHaveLength(2);
      expect(markers.map((m) => m.kind)).toEqual(["error", "error"]);
    });

    it("recursive: collects from the full subtree", () => {
      const grandchild = makeSpan("Grandchild", 15, 18, 1000, [
        makeCompactionEventNode(16),
      ]);
      const child = makeSpan("Child", 10, 20, 1000, [
        makeToolEventNode(12, {
          error: { message: "child error", type: "unknown" },
        }),
        grandchild,
      ]);
      const parent = makeSpan("Parent", 0, 30, 1000, [
        makeModelEventNode(2, { error: "parent error" }),
        child,
      ]);

      const markers = collectMarkers(parent, "recursive");

      // parent error + child error + grandchild compaction = 3
      expect(markers).toHaveLength(3);
      expect(markers.map((m) => m.kind)).toEqual([
        "error",
        "error",
        "compaction",
      ]);
    });
  });

  // ---------------------------------------------------------------------------
  // Branch markers
  // ---------------------------------------------------------------------------
  describe("branch markers", () => {
    it("creates branch markers positioned at fork point event time", () => {
      const event1 = makeModelEventNode(0, { messageId: "msg-1" });
      const event2 = makeModelEventNode(5, { messageId: "msg-2" });
      const branch = makeBranchObj("msg-1", [makeModelEventNode(2)]);

      const parent = makeSpan("Root", 0, 20, 1000, [event1, event2], {
        branches: [branch],
      });

      const markers = collectMarkers(parent, "direct");

      expect(markers).toHaveLength(1);
      expect(markers[0]!.kind).toBe("branch");
      expect(markers[0]!.timestamp).toEqual(ts(0)); // fork event's timestamp
      expect(markers[0]!.reference).toBe("msg-1");
    });

    it("falls back to parent start time when branchedFrom UUID is not found", () => {
      const branch = makeBranchObj("nonexistent", [makeModelEventNode(2)]);

      const parent = makeSpan("Root", 0, 20, 1000, [makeModelEventNode(0)], {
        branches: [branch],
      });

      const markers = collectMarkers(parent, "direct");

      expect(markers).toHaveLength(1);
      expect(markers[0]!.kind).toBe("branch");
      expect(markers[0]!.timestamp).toEqual(ts(0)); // falls back to parent start
    });

    it("falls back to parent start time when branchedFrom is empty", () => {
      const branch = makeBranchObj("", [makeModelEventNode(2)]);

      const parent = makeSpan("Root", 0, 20, 1000, [makeModelEventNode(0)], {
        branches: [branch],
      });

      const markers = collectMarkers(parent, "direct");

      expect(markers).toHaveLength(1);
      expect(markers[0]!.kind).toBe("branch");
      expect(markers[0]!.timestamp).toEqual(ts(0)); // falls back to parent start
    });

    it("S11a: emits one marker per branch", () => {
      const transcript = getScenarioRoot(S11A_BRANCHES);
      const buildSpan = transcript.content.find(
        (c): c is TimelineSpan => c.type === "span" && c.name === "Build"
      );
      expect(buildSpan).toBeDefined();
      expect(buildSpan!.branches).toHaveLength(2);

      const markers = collectMarkers(buildSpan!, "direct");

      // Each branch gets its own marker positioned at the fork point event
      const branchMarkers = markers.filter((m) => m.kind === "branch");
      expect(branchMarkers).toHaveLength(2);
      expect(branchMarkers[0]!.reference).toBe("model-call-5");
      expect(branchMarkers[1]!.reference).toBe("model-call-5");
      expect(branchMarkers[0]!.tooltip).toContain("1 branch");
      expect(branchMarkers[1]!.tooltip).toContain("1 branch");
    });
  });

  // ---------------------------------------------------------------------------
  // Sort order
  // ---------------------------------------------------------------------------
  describe("sort order", () => {
    it("sorts markers by timestamp", () => {
      const parent = makeSpan("Root", 0, 30, 1000, [
        makeCompactionEventNode(20),
        makeToolEventNode(5, {
          error: { message: "early error", type: "unknown" },
        }),
        makeModelEventNode(10, { error: "mid error" }),
      ]);

      const markers = collectMarkers(parent, "direct");

      expect(markers).toHaveLength(3);
      expect(markers[0]!.timestamp).toEqual(ts(5));
      expect(markers[1]!.timestamp).toEqual(ts(10));
      expect(markers[2]!.timestamp).toEqual(ts(20));
    });

    it("sorts mixed error, compaction, and branch markers", () => {
      const event1 = makeModelEventNode(5, { uuid: "evt-fork" });
      const event2 = makeToolEventNode(15, {
        error: { message: "err", type: "unknown" },
      });
      const event3 = makeCompactionEventNode(25);

      const branch = makeBranchObj("evt-fork", [makeModelEventNode(6)]);

      const parent = makeSpan("Root", 0, 30, 1000, [event1, event2, event3], {
        branches: [branch],
      });

      const markers = collectMarkers(parent, "direct");

      expect(markers).toHaveLength(3);
      expect(markers[0]!.kind).toBe("branch"); // ts(5) — fork event timestamp
      expect(markers[1]!.kind).toBe("error"); // ts(15)
      expect(markers[2]!.kind).toBe("compaction"); // ts(25)
    });
  });

  // ---------------------------------------------------------------------------
  // Edge cases
  // ---------------------------------------------------------------------------
  describe("edge cases", () => {
    it("returns empty array for span with no events", () => {
      const parent = new TimelineSpan({
        id: "empty",
        name: "Empty",
        spanType: null,
        content: [],
        branches: [],
        utility: false,
      });
      const markers = collectMarkers(parent, "direct");

      expect(markers).toHaveLength(0);
    });

    it("returns empty array for span with only normal events", () => {
      const parent = makeSpan("Normal", 0, 10, 1000, [
        makeModelEventNode(2),
        makeToolEventNode(5),
      ]);
      const markers = collectMarkers(parent, "direct");

      expect(markers).toHaveLength(0);
    });
  });
});
