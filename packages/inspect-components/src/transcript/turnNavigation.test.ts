import { describe, expect, it } from "vitest";

import {
  testChatCompletionChoice,
  testCompactionEvent,
  testErrorEvent,
  testInfoEvent,
  testModelEvent,
  testModelOutput,
  testSampleLimitEvent,
  testSandboxEvent,
  testScoreEvent,
  testSpanBeginEvent,
  testToolEvent,
} from "@tsmono/inspect-common/testing";
import type { Event } from "@tsmono/inspect-common/types";

import { makeTurns, type TurnInfo } from "./outline/tree-visitors";
import { flatTree } from "./transform/flatten";
import {
  anchorIndexForTurn,
  computeTranscriptTurns,
  computeTurnAnchorIds,
  focusedTurnNodes,
  resolveEventTurnAnchor,
} from "./turnNavigation";
import { EventNode, eventNodeOf } from "./types";

const node = (id: string): EventNode =>
  new EventNode(id, testInfoEvent({ uuid: id }), 0);

// The tree shapes below only care about an event's discriminant; these are the
// real builders for the types they use.
const kEventBuilders = {
  model: testModelEvent,
  tool: testToolEvent,
  span_begin: testSpanBeginEvent,
  sandbox: testSandboxEvent,
  score: testScoreEvent,
  error: testErrorEvent,
  sample_limit: testSampleLimitEvent,
} satisfies Partial<Record<Event["event"], () => Event>>;

const testEventOfType = (type: keyof typeof kEventBuilders): Event =>
  kEventBuilders[type]();

const treeNode = (
  id: string,
  type: keyof typeof kEventBuilders,
  depth: number,
  children: EventNode[] = []
): EventNode => {
  const n = new EventNode(id, testEventOfType(type), depth);
  n.children = children;
  return n;
};

const turnMap = (entries: Array<[string, number]>): Map<string, TurnInfo> =>
  new Map(
    entries.map(([id, turnNumber]) => [id, { turnNumber, totalTurns: 0 }])
  );

describe("computeTurnAnchorIds", () => {
  it("returns the first event of each turn, ignoring pre-turn chrome", () => {
    // init has no turn info; m1/m2 open turns 1/2, their tools inherit them.
    const nodes = [
      node("init"),
      node("m1"),
      node("t1"),
      node("m2"),
      node("t2"),
    ];
    const map = turnMap([
      ["m1", 1],
      ["t1", 1],
      ["m2", 2],
      ["t2", 2],
    ]);
    expect(computeTurnAnchorIds(nodes, map)).toEqual(["m1", "m2"]);
  });

  it("skips turns whose opening event is hidden (collapsed), keeping order", () => {
    // Turn 2's anchor isn't in the flattened list; turn 3 still resolves.
    const map = turnMap([
      ["m1", 1],
      ["m3", 3],
    ]);
    expect(computeTurnAnchorIds([node("m1"), node("m3")], map)).toEqual([
      "m1",
      "m3",
    ]);
  });

  it("returns an empty list when there are no turns", () => {
    expect(computeTurnAnchorIds([node("a")], turnMap([]))).toEqual([]);
  });
});

describe("anchorIndexForTurn", () => {
  it("is turnNumber - 1 while no turns are hidden", () => {
    const map = turnMap([
      ["m1", 1],
      ["m2", 2],
      ["m3", 3],
    ]);
    const anchors = ["m1", "m2", "m3"];
    expect(anchorIndexForTurn(anchors, map, 1)).toBe(0);
    expect(anchorIndexForTurn(anchors, map, 3)).toBe(2);
  });

  it("maps a turn number across hidden turns to its anchor position", () => {
    // Turns 2 and 3 are collapsed away: anchors are [turn 1, turn 4, turn 5].
    const map = turnMap([
      ["m1", 1],
      ["m4", 4],
      ["m5", 5],
    ]);
    const anchors = ["m1", "m4", "m5"];
    expect(anchorIndexForTurn(anchors, map, 4)).toBe(1);
    expect(anchorIndexForTurn(anchors, map, 5)).toBe(2);
    // A hidden turn resolves to the last visible anchor before it.
    expect(anchorIndexForTurn(anchors, map, 3)).toBe(0);
  });

  it("clamps to the first anchor when the turn precedes all anchors", () => {
    const map = turnMap([["m2", 2]]);
    expect(anchorIndexForTurn(["m2"], map, 1)).toBe(0);
  });
});

describe("resolveEventTurnAnchor", () => {
  const flatNode = (id: string, event: Event, depth: number): EventNode =>
    new EventNode(id, event, depth);
  const agentSpan = (id: string, name: string, depth: number): EventNode =>
    flatNode(id, testSpanBeginEvent({ type: "agent", name }), depth);
  const model = (id: string, depth: number): EventNode =>
    flatNode(id, testModelEvent(), depth);
  const tool = (id: string, depth: number): EventNode =>
    flatNode(id, testToolEvent(), depth);

  // main turn m1 spawns a subagent (with its own turns) and CONTINUES with a
  // tool afterwards — the regression case: a document-order back-scan from t1
  // would land on the subagent's last turn (m3) instead of m1.
  const nodes = [
    model("m1", 0),
    agentSpan("a1", "worker", 0),
    model("m2", 1),
    model("m3", 1),
    tool("t-sub", 1),
    model("m4", 0),
    tool("t1", 0),
  ];

  it("resolves a tool to its own lane's enclosing turn, skipping subagents", () => {
    // t1 follows the worker span AND m4 in main; nearest main anchor is m4.
    expect(resolveEventTurnAnchor(nodes, "t1")).toBe("m4");
    // Variant without m4: main tool right after the span resolves to m1.
    const withoutM4 = nodes.filter((n) => n.id !== "m4");
    expect(resolveEventTurnAnchor(withoutM4, "t1")).toBe("m1");
  });

  it("resolves a subagent tool within the subagent lane", () => {
    expect(resolveEventTurnAnchor(nodes, "t-sub")).toBe("m3");
  });

  it("skips the model calls inside a sentinel span", () => {
    const sentinelSpan = flatNode(
      "sen",
      testSpanBeginEvent({ type: "sentinel", name: "sentinel" }),
      0
    );
    const flat = [
      model("m1", 0),
      sentinelSpan,
      model("monitor", 1),
      tool("t1", 0),
    ];
    expect(resolveEventTurnAnchor(flat, "t1")).toBe("m1");
  });

  it("resolves a model to itself and unknown/pre-turn ids to undefined", () => {
    expect(resolveEventTurnAnchor(nodes, "m3")).toBe("m3");
    expect(resolveEventTurnAnchor(nodes, "nope")).toBeUndefined();
    expect(
      resolveEventTurnAnchor([tool("t0", 0), model("m1", 0)], "t0")
    ).toBeUndefined();
  });
});

describe("computeTranscriptTurns", () => {
  const agentSpan = (id: string, children: EventNode[]): EventNode => {
    const n = new EventNode(
      id,
      testSpanBeginEvent({ type: "agent", name: "sub" }),
      0
    );
    n.children = children;
    return n;
  };

  it("anchorIdByTurn maps every turn number to its anchor even when live collapse hides it", () => {
    const eventNodes = [
      treeNode("m1", "model", 0),
      agentSpan("s1", [treeNode("m3", "model", 1)]),
      treeNode("m4", "model", 0),
    ];
    // Live collapse hides m3; numbering is collapse-independent.
    const live = flatTree(eventNodes, { s1: true });
    const { anchorIds, anchorIdByTurn } = computeTranscriptTurns(
      eventNodes,
      live,
      null
    );
    expect(anchorIds).toEqual(["m1", "m4"]);
    expect(anchorIdByTurn.get(1)).toBe("m1");
    expect(anchorIdByTurn.get(2)).toBe("m3");
    expect(anchorIdByTurn.get(3)).toBe("m4");
    expect(anchorIdByTurn.size).toBe(3);
  });
});

describe("computeTranscriptTurns with sentinel spans", () => {
  it("does not count a sentinel's model calls as turns", () => {
    const span = new EventNode(
      "sen",
      testSpanBeginEvent({ type: "sentinel", name: "sentinel" }),
      0
    );
    span.children = [treeNode("monitor", "model", 1)];
    const eventNodes = [
      treeNode("m1", "model", 0),
      span,
      treeNode("t1", "tool", 0),
      treeNode("m2", "model", 0),
    ];
    const { turnMap, anchorIds } = computeTranscriptTurns(
      eventNodes,
      flatTree(eventNodes, null),
      null
    );
    expect(anchorIds).toEqual(["m1", "m2"]);
    expect(turnMap.get("t1")?.turnNumber).toBe(1);
    expect(turnMap.get("m2")).toEqual({ turnNumber: 2, totalTurns: 2 });
  });
});

describe("computeTranscriptTurns with native compaction requests", () => {
  // A request with no message outside the agent's turns: "compaction", or
  // the origin of the final scope it ran in.
  const request = (id: string, origin: string, depth = 0): EventNode =>
    new EventNode(
      id,
      testModelEvent({
        uuid: id,
        origin,
        output: testModelOutput({ choices: [] }),
      }),
      depth
    );
  const turn = (id: string, origin: string, depth = 0): EventNode =>
    new EventNode(
      id,
      testModelEvent({
        uuid: id,
        origin,
        output: testModelOutput({ choices: [testChatCompletionChoice()] }),
      }),
      depth
    );

  it.each(["compaction", "scorer"])(
    "does not count a request with origin %s as a turn",
    (origin) => {
      const eventNodes = [
        turn("m1", "agent"),
        treeNode("t1", "tool", 0),
        request("c1", origin),
        turn("m2", "agent"),
      ];
      const flat = flatTree(eventNodes, null);
      const { turnMap, anchorIds } = computeTranscriptTurns(
        eventNodes,
        flat,
        null
      );
      expect(anchorIds).toEqual(["m1", "m2"]);
      expect(turnMap.get("c1")).toEqual({ turnNumber: 1, totalTurns: 2 });
      expect(turnMap.get("m2")).toEqual({ turnNumber: 2, totalTurns: 2 });
      expect(resolveEventTurnAnchor(flat, "c1")).toBe("m1");
    }
  );

  it("keeps a request and the tools after it in the outline's turn", () => {
    // A scaffold can call Model.compact() between a tool proposal and its
    // tools, with no CompactionEvent.
    const turns = makeTurns([
      turn("m1", "agent"),
      request("c1", "compaction"),
      treeNode("t1", "tool", 0),
      turn("m2", "agent"),
    ]);
    expect(
      turns.map((node) => ({
        name: eventNodeOf(node, "span_begin").event.name,
        children: node.children.map((child) => child.id),
      }))
    ).toEqual([
      { name: "turn 1", children: ["m1", "c1", "t1"] },
      { name: "turn 2", children: ["m2"] },
    ]);
  });

  it("keeps a request and its compaction in the focus page of the turn before", () => {
    const flat = flatTree(
      [
        turn("m1", "agent"),
        treeNode("t1", "tool", 0),
        request("c1", "compaction"),
        new EventNode("ce", testCompactionEvent(), 0),
        turn("m2", "agent"),
      ],
      null
    );
    expect(focusedTurnNodes(flat, "m1").map((n) => n.id)).toEqual([
      "m1",
      "t1",
      "c1",
      "ce",
    ]);
    expect(focusedTurnNodes(flat, "m2").map((n) => n.id)).toEqual(["m2"]);
  });

  it("keeps the last turn's terminal events past a trailing request", () => {
    // The terminal event trails the turn span, outside the slice.
    const span = treeNode("turn1", "span_begin", 0, [
      turn("m1", "agent", 1),
      request("c1", "scorer", 1),
    ]);
    const flat = flatTree([span, treeNode("err", "error", 0)], null);
    expect(focusedTurnNodes(flat, "m1").map((n) => n.id)).toEqual([
      "m1",
      "c1",
      "err",
    ]);
  });

  it("counts an agent turn with no message", () => {
    const eventNodes = [turn("m1", "agent"), request("m2", "agent")];
    const { anchorIds } = computeTranscriptTurns(
      eventNodes,
      flatTree(eventNodes, null),
      null
    );
    expect(anchorIds).toEqual(["m1", "m2"]);
  });
});

describe("focusedTurnNodes", () => {
  // A realistic react turn: model and tool at the same depth under a turn span,
  // with a sandbox sub-span elevated between them — the structure that broke the
  // naive "next sibling" slice.
  const tree = (): EventNode[] => [
    treeNode("turn1", "span_begin", 0, [
      treeNode("model1", "model", 1),
      treeNode("sb1", "span_begin", 1, [treeNode("sbx1", "sandbox", 2)]),
      treeNode("tool1", "tool", 1),
      treeNode("model2", "model", 1),
      treeNode("sb2", "span_begin", 1, [treeNode("sbx2", "sandbox", 2)]),
      treeNode("tool2", "tool", 1),
    ]),
  ];

  it("slices a turn's model + tool, dropping interleaved sandbox spans", () => {
    expect(
      focusedTurnNodes(flatTree(tree(), null), "model1").map((n) => n.id)
    ).toEqual(["model1", "tool1"]);
  });

  it("stops at the next turn's model", () => {
    expect(
      focusedTurnNodes(flatTree(tree(), null), "model2").map((n) => n.id)
    ).toEqual(["model2", "tool2"]);
  });

  it("returns an empty list for an unknown event id", () => {
    expect(focusedTurnNodes(flatTree(tree(), null), "nope")).toEqual([]);
  });

  it("appends trailing sample-terminal events to the LAST turn only", () => {
    // A sample error (or limit) trails the last turn at top level, outside
    // every turn span — the transcript renders its card right after the last
    // turn, so the last turn's focus slice must keep it visible too.
    const nodes = [
      ...tree(),
      treeNode("err", "error", 0),
      treeNode("lim", "sample_limit", 0),
      treeNode("sc", "score", 0),
    ];
    expect(
      focusedTurnNodes(flatTree(nodes, null), "model2").map((n) => n.id)
    ).toEqual(["model2", "tool2", "err", "lim", "sc"]);
    // Earlier turns don't swallow it.
    expect(
      focusedTurnNodes(flatTree(nodes, null), "model1").map((n) => n.id)
    ).toEqual(["model1", "tool1"]);
  });

  it("does not append terminals to a non-model (tool) focus slice", () => {
    const nodes = [...tree(), treeNode("err", "error", 0)];
    expect(
      focusedTurnNodes(flatTree(nodes, null), "tool2").map((n) => n.id)
    ).toEqual(["tool2"]);
  });
});
