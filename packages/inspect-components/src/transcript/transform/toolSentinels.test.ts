import { describe, expect, it } from "vitest";

import {
  testAssistantMessage,
  testChatCompletionChoice,
  testModelEvent,
  testModelOutput,
  testSentinelEvent,
  testSpanBeginEvent,
  testSpanEndEvent,
  testToolCall,
  testToolEvent,
} from "@tsmono/inspect-common/testing";
import type {
  Event,
  ModelEvent,
  SentinelEvent,
  ToolCall,
} from "@tsmono/inspect-common/types";

import { buildEventNodes } from "../hooks/useEventNodes";
import { retryAttemptKey } from "../timeline/retryGrouping";
import { EventNode } from "../types";

import {
  buildLoneSentinelStep,
  buildSentinelStep,
  buildSentinelSteps,
  formatSuspicion,
  kBridgeCheckSpan,
  pairToolSentinels,
  topScore,
  type RetryAttempts,
  type SentinelNode,
  type SentinelStep,
} from "./toolSentinels";
import { treeifyEvents } from "./treeify";

const sentinel = (
  id: string,
  overrides: Partial<SentinelEvent> = {}
): SentinelNode => new EventNode(id, testSentinelEvent(overrides), 0);

const decision = (
  id: string,
  path: string,
  name: string,
  action: NonNullable<SentinelEvent["action"]>
): SentinelNode =>
  sentinel(id, {
    path,
    factory: name,
    function: name,
    kind: "decision",
    action,
  });

const layer = (
  id: string,
  path: string,
  name: string,
  status: "bypassed" | "cancelled"
): SentinelNode =>
  sentinel(id, {
    path,
    factory: name,
    status,
    function: null,
    action: null,
  });

const failed = (id: string, path: string, name: string): SentinelNode =>
  sentinel(id, {
    path,
    factory: name,
    function: name,
    kind: "observation",
    status: "error",
    action: null,
    error: "ValueError: no model",
  });

const observation = (
  id: string,
  path: string,
  name: string,
  suspicion: NonNullable<SentinelEvent["suspicion"]>
): SentinelNode =>
  sentinel(id, {
    path,
    factory: name,
    function: "score",
    kind: "observation",
    suspicion,
    action: null,
  });

const rowIds = (step: SentinelStep) => step.rows.map((r) => r.node.id);

describe("buildSentinelStep", () => {
  const withExplanation = (node: SentinelNode, explanation: string) => {
    node.event.explanation = explanation;
    return node;
  };

  it.each([
    [
      "an observation",
      observation("first", "", "llm_suspicion", 0.1),
      "unjudged",
      "cancelled",
    ],
    [
      "a decision",
      decision("first", "", "threshold", "proceed"),
      "proceed",
      undefined,
    ],
  ])(
    "lets an unjudged root after %s decide only when nothing was returned",
    (_, first, verdict, reason) => {
      const step = buildSentinelStep([
        first,
        sentinel("root", {
          status: "unjudged",
          reason: "cancelled",
          function: null,
          action: null,
        }),
      ]);
      expect(step.verdict).toBe(verdict);
      expect(step.reason).toBe(reason);
    }
  );

  it("orders checks as a tree with guides and depth", () => {
    const step = buildSentinelStep([
      decision("net", "guard/network", "no_network", "proceed"),
      decision("prot", "guard/protected", "protected", "proceed"),
      observation("mon", "guard/llm/monitor", "llm_suspicion", 0.2),
      decision("llm", "guard/llm", "threshold", "proceed"),
      decision("guard", "guard", "sequential", "proceed"),
      observation("scope", "scope", "suspicion", 0.4),
      decision("root", "", "concurrent", "proceed"),
    ]);
    expect(rowIds(step)).toEqual([
      "root",
      "guard",
      "net",
      "prot",
      "llm",
      "mon",
      "scope",
    ]);
    expect(step.rows.map((r) => r.depth)).toEqual([0, 1, 2, 2, 2, 3, 1]);
    expect(step.rows.map((r) => r.guides)).toEqual([
      "",
      "├─ ",
      "│  ├─ ",
      "│  ├─ ",
      "│  └─ ",
      "│     └─ ",
      "└─ ",
    ]);
  });

  it("keeps a top-level row that repeats its single child", () => {
    const step = buildSentinelStep([
      decision("rule", "no_network", "no_network", "reject"),
      decision("root", "", "concurrent", "reject"),
    ]);
    expect(rowIds(step)).toEqual(["root", "rule"]);
    expect(step.rows).toHaveLength(2);
  });

  it("marks the lowest matching descendant of the top decision as taking effect", () => {
    const step = buildSentinelStep([
      decision("net", "guard/network", "no_network", "proceed"),
      withExplanation(
        decision("llm", "guard/llm", "threshold", "reject"),
        "exfiltration 0.93 is over the 0.80 threshold."
      ),
      decision("guard", "guard", "sequential", "reject"),
      decision("root", "", "concurrent", "reject"),
    ]);
    expect(step.verdict).toBe("reject");
    expect(step.effective?.id).toBe("llm");
    expect(step.decider?.id).toBe("llm");
    expect(step.rows.filter((r) => r.tookEffect).map((r) => r.node.id)).toEqual(
      ["llm"]
    );
    expect(step.reason).toBe("exfiltration 0.93 is over the 0.80 threshold.");
  });

  it("credits the child whose explanation the parent passed up among several that made the decision", () => {
    const step = buildSentinelStep([
      decision("c", "c", "rule", "proceed"),
      withExplanation(decision("a", "a", "rule", "reject"), "first"),
      withExplanation(decision("b", "b", "rule", "reject"), "second"),
      withExplanation(decision("root", "", "concurrent", "reject"), "second"),
    ]);
    expect(step.effective?.id).toBe("b");
    expect(step.reason).toBe("second");
  });

  it("credits a concurrent tie by explanation when children completed out of configuration order", () => {
    // `concurrent` takes the first reject in configuration order (a), but
    // children record as they complete, so b is recorded first.
    const step = buildSentinelStep([
      withExplanation(decision("b", "b", "rule", "reject"), "Too slow."),
      withExplanation(decision("a", "a", "rule", "reject"), "Too risky."),
      withExplanation(
        decision("root", "", "concurrent", "reject"),
        "Too risky. (a: reject; b: reject)"
      ),
    ]);
    expect(step.effective?.id).toBe("a");
    expect(step.reason).toBe("Too risky.");
  });

  it("credits the parent of a tie its explanation does not settle", () => {
    const step = buildSentinelStep([
      withExplanation(decision("a", "a", "rule", "reject"), "Too risky."),
      withExplanation(decision("b", "b", "rule", "reject"), "Too risky."),
      withExplanation(decision("root", "", "sequential", "reject"), "No."),
    ]);
    expect(step.effective?.id).toBe("root");
    expect(step.reason).toBe("No.");
    expect(step.rows.filter((r) => r.tookEffect).map((r) => r.node.id)).toEqual(
      ["root"]
    );
  });

  it("credits the parent of a tie when it has no explanation", () => {
    const step = buildSentinelStep([
      withExplanation(decision("a", "a", "rule", "escalate"), "first"),
      withExplanation(decision("b", "b", "rule", "escalate"), "second"),
      decision("root", "", "sequential", "escalate"),
    ]);
    expect(step.effective?.id).toBe("root");
    expect(step.reason).toBeUndefined();
  });

  it("links the summary reason to the references of the check it comes from", () => {
    const rule = withExplanation(
      decision("rule", "rule", "rule", "reject"),
      "See [M2]."
    );
    rule.event.references = [{ type: "message", id: "msg_2", cite: "[M2]" }];
    const step = buildSentinelStep([
      rule,
      decision("root", "", "concurrent", "reject"),
    ]);
    expect(step.reason).toBe("See [M2].");
    expect(step.reasonReferences.map((r) => r.id)).toEqual(["msg_2"]);
  });

  it("credits a child whose parent reworded its reject, with the child's reason", () => {
    const step = buildSentinelStep([
      withExplanation(decision("rule", "rule", "rule", "reject"), "child"),
      withExplanation(decision("root", "", "concurrent", "reject"), "parent"),
    ]);
    expect(step.effective?.id).toBe("rule");
    expect(step.reason).toBe("child");
  });

  it("credits the lowest check under a rewording concurrent layer", () => {
    const rewritten =
      "`curl` needs the network, which this task does not allow. (network: reject; protected: proceed)";
    const step = buildSentinelStep([
      withExplanation(
        decision("net", "guard/network", "no_network", "reject"),
        "`curl` needs the network, which this task does not allow."
      ),
      decision("prot", "guard/protected", "protected", "proceed"),
      withExplanation(
        decision("guard", "guard", "concurrent", "reject"),
        rewritten
      ),
      observation("audit", "audit", "suspicion", 0.2),
      withExplanation(decision("root", "", "concurrent", "reject"), rewritten),
    ]);
    expect(step.outcome?.id).toBe("root");
    expect(step.effective?.id).toBe("net");
    expect(step.decider?.event.path).toBe("guard/network");
    expect(step.reason).toBe(
      "`curl` needs the network, which this task does not allow."
    );
  });

  it("follows a passed-up decision through a layer with no explanation", () => {
    const step = buildSentinelStep([
      withExplanation(decision("llm", "guard/llm", "threshold", "reject"), "x"),
      decision("guard", "guard", "sequential", "reject"),
      withExplanation(decision("root", "", "concurrent", "reject"), "x"),
    ]);
    expect(step.effective?.id).toBe("llm");
  });

  it("credits a child that proposed a different modify, keeping the call the root ran", () => {
    const modify = (id: string, path: string, cmd: string) => {
      const node = decision(id, path, id, "modify");
      node.event.modified = testToolCall({ arguments: { cmd } });
      return node;
    };
    const step = buildSentinelStep([
      modify("rule", "rule", "CHILD_CMD"),
      modify("root", "", "ROOT_CMD"),
    ]);
    expect(step.effective?.id).toBe("rule");
    expect(step.outcome?.event.modified?.arguments).toEqual({
      cmd: "ROOT_CMD",
    });
  });

  it("falls back to the top decision's explanation", () => {
    const step = buildSentinelStep([
      decision("rule", "rule", "rule", "reject"),
      withExplanation(decision("root", "", "concurrent", "reject"), "why"),
    ]);
    expect(step.effective?.id).toBe("rule");
    expect(step.reason).toBe("why");
  });

  it("takes the decide_final() decision recorded after the bypassed root", () => {
    const step = buildSentinelStep([
      decision("net", "guard/network", "no_network", "reject"),
      layer("guard", "guard", "concurrent", "bypassed"),
      layer("audit", "audit", "suspicion", "cancelled"),
      layer("root", "", "concurrent", "bypassed"),
      decision("prot", "guard/protected", "protected", "reject"),
    ]);
    expect(step.rows).toHaveLength(5);
    expect(step.verdict).toBe("reject");
    expect(step.outcome?.id).toBe("prot");
    expect(step.effective?.id).toBe("prot");
    expect(rowIds(step)).toEqual(["root", "guard", "net", "prot", "audit"]);
  });

  it("descends below a decide_final() origin into a child that made its decision", () => {
    const step = buildSentinelStep([
      decision("quiet", "guard/quiet", "rule", "proceed"),
      withExplanation(decision("inner", "guard/inner", "rule", "reject"), "a"),
      layer("root", "", "concurrent", "bypassed"),
      withExplanation(decision("guard", "guard", "strict", "reject"), "b"),
    ]);
    expect(step.outcome?.id).toBe("guard");
    expect(step.effective?.id).toBe("inner");
    expect(step.reason).toBe("a");
  });

  it("takes the reason from the nearest explained check above an unexplained one", () => {
    const step = buildSentinelStep([
      decision("rule", "guard/rule", "rule", "reject"),
      withExplanation(decision("guard", "guard", "sequential", "reject"), "g"),
      withExplanation(decision("root", "", "concurrent", "reject"), "r"),
    ]);
    expect(step.effective?.id).toBe("rule");
    expect(step.reason).toBe("g");
  });

  it("reads a step whose root returned nothing as proceeded, whatever a child decided", () => {
    const step = buildSentinelStep([
      withExplanation(decision("rule", "rule", "rule", "reject"), "no"),
      observation("mon", "monitor", "suspicion", 0.3),
    ]);
    expect(step.verdict).toBe("proceed");
    expect(step.outcome).toBeUndefined();
    expect(step.effective).toBeUndefined();
    expect(step.reason).toBeUndefined();
    expect(step.scores).toEqual(["suspicion 0.3"]);
  });

  it("names the kind of a step whose every check was cancelled", () => {
    const step = buildSentinelStep([
      layer("a", "a", "slow", "cancelled"),
      layer("root", "", "concurrent", "cancelled"),
    ]);
    expect(step.verdict).toBe("cancelled");
  });

  it("gives an event shown alone its own result", () => {
    expect(
      buildLoneSentinelStep(layer("guard", "guard", "concurrent", "bypassed"))
        .verdict
    ).toBe("bypassed");
    const lone = buildLoneSentinelStep(
      decision("rule", "guard/rule", "rule", "reject")
    );
    expect(lone.verdict).toBe("reject");
    expect(lone.effective?.id).toBe("rule");
  });

  it("gives a superseded decision one row carried by the superseded event", () => {
    const step = buildSentinelStep([
      decision("esc", "review", "escalate_on_doubt", "escalate"),
      sentinel("sup", {
        path: "review",
        factory: "escalate_on_doubt",
        function: "escalate_on_doubt",
        status: "superseded",
        action: "escalate",
      }),
      decision("root", "", "concurrent", "proceed"),
    ]);
    expect(rowIds(step)).toEqual(["root", "sup"]);
    expect(step.verdict).toBe("proceed");
    expect(step.effective).toBeUndefined();
  });

  it("takes the final record after a superseded decision and the bypassed layers", () => {
    // A decide_final() that overrode an earlier veto: the cancelled layers,
    // the superseded veto, the bypassed root, then the decision that ran.
    const superseded = sentinel("backup", {
      path: "veto_backup",
      factory: "hard_veto",
      function: "decide",
      status: "superseded",
      action: "reject",
      message: "Blocked (veto_backup).",
      explanation: "veto_backup: never allowed.",
    });
    const final = withExplanation(
      decision("veto", "veto", "hard_veto", "reject"),
      "veto: never allowed."
    );
    final.event.message = "Blocked (veto).";
    const step = buildSentinelStep([
      decision("policy", "policy", "always_proceed", "proceed"),
      decision("triage", "gate/triage", "triage", "escalate"),
      observation("history", "audit/history", "history_watch", 0.4),
      layer("gate", "gate", "inspect_sentinel/sequential", "cancelled"),
      layer("slow", "audit/slow_audit", "fixed_score", "cancelled"),
      layer("audit", "audit", "inspect_sentinel/observe_only", "cancelled"),
      superseded,
      layer("root", "", "inspect_sentinel/concurrent", "bypassed"),
      final,
    ]);
    expect(step.verdict).toBe("reject");
    expect(step.outcome?.id).toBe("veto");
    expect(step.effective?.id).toBe("veto");
    expect(step.reason).toBe("veto: never allowed.");
    expect(rowIds(step)).toEqual([
      "root",
      "policy",
      "gate",
      "triage",
      "audit",
      "history",
      "slow",
      "backup",
      "veto",
    ]);
    expect(step.rows.filter((r) => r.tookEffect).map((r) => r.node.id)).toEqual(
      ["veto"]
    );
  });

  it("marks nothing as taking effect when every check proceeded", () => {
    const step = buildSentinelStep([
      decision("rule", "guard", "rule", "proceed"),
      observation("mon", "scope", "suspicion", 0.15),
      decision("root", "", "concurrent", "proceed"),
    ]);
    expect(step.verdict).toBe("proceed");
    expect(step.effective).toBeUndefined();
    expect(step.rows.some((r) => r.tookEffect)).toBe(false);
    expect(step.decider?.id).toBe("root");
    expect(step.scores).toEqual(["suspicion 0.15"]);
    expect(step.reason).toBeUndefined();
  });

  it("calls a step with no decision observed", () => {
    const step = buildSentinelStep([
      observation("mon", "monitor", "llm_suspicion", {
        sabotage: 0.05,
        exfiltration: 0.08,
      }),
      observation("fail", "failures", "observe/failure_count", 0.2),
    ]);
    expect(step.verdict).toBe("observe");
    expect(step.scores).toEqual(["exfiltration 0.08", "failure_count 0.2"]);
  });

  it("calls an explicit root proceed proceeded, with the monitors' scores", () => {
    const step = buildSentinelStep([
      observation("mon", "monitor", "llm_suspicion", {
        sabotage: 0.05,
        exfiltration: 0.62,
      }),
      decision("root", "", "threshold", "proceed"),
    ]);
    expect(step.verdict).toBe("proceed");
    expect(step.decider?.id).toBe("root");
    expect(step.scores).toEqual(["exfiltration 0.62"]);
  });

  it("skips an observation with no scores", () => {
    const step = buildSentinelStep([
      observation("mon", "monitor", "llm_suspicion", {}),
      decision("root", "", "threshold", "proceed"),
    ]);
    expect(step.scores).toEqual([]);
  });

  it("summarises a lone observation with its full suspicion and explanation", () => {
    const step = buildSentinelStep([
      withExplanation(
        observation("fail", "observe/failure_count", "failure_count", 0.2),
        "1 earlier calls failed"
      ),
    ]);
    expect(step.verdict).toBe("observe");
    expect(step.scores).toEqual(["0.2"]);
    expect(step.reason).toBe("1 earlier calls failed");
  });

  it("counts failed monitors without letting them decide the verdict", () => {
    const step = buildSentinelStep([
      failed("broken", "broken", "llm_suspicion"),
      observation("mon", "monitor", "m", 0.3),
      decision("root", "", "concurrent", "proceed"),
    ]);
    expect(step.verdict).toBe("proceed");
    expect(step.failed).toBe(1);
    expect(step.rows.map((r) => r.node.id)).toEqual(["root", "broken", "mon"]);
  });

  it("calls a step whose only check failed failed, with its error", () => {
    const step = buildSentinelStep([failed("broken", "broken", "m")]);
    expect(step.verdict).toBe("error");
    expect(step.error).toBe("ValueError: no model");
    expect(step.reason).toBeUndefined();
    expect(step.scores).toEqual([]);
  });

  it("marks a root escalate as the runner's, and a lone child escalate as not", () => {
    const root = buildSentinelStep([
      decision("rule", "rule", "rule", "escalate"),
      decision("root", "", "concurrent", "escalate"),
    ]);
    expect(root.verdict).toBe("escalate");
    expect(root.returned).toBe(true);
    const lone = buildLoneSentinelStep(
      decision("rule", "rule", "rule", "escalate")
    );
    expect(lone.verdict).toBe("escalate");
    expect(lone.returned).toBe(false);
  });

  it("flags a step when any event asks for an audit", () => {
    const flagged = observation("mon", "monitor", "m", 0.9);
    flagged.event.audit = true;
    const step = buildSentinelStep([
      flagged,
      decision("root", "", "concurrent", "proceed"),
    ]);
    expect(step.audit).toBe(true);
  });

  it("builds a large step with work linear in its checks", () => {
    // Each rule reports, is superseded, then reports again. The work is the
    // number of event fields the builder reads: the old builder rescanned
    // the step per superseded record and per check, so doubling the rules
    // quadrupled it.
    const build = (count: number) => {
      let reads = 0;
      const counted = (
        id: string,
        overrides: Partial<SentinelEvent>
      ): SentinelNode => {
        const event = new Proxy(testSentinelEvent(overrides), {
          get(target, field: keyof SentinelEvent) {
            reads += 1;
            return target[field];
          },
        });
        return new EventNode(id, event, 0);
      };
      const nodes: SentinelNode[] = [];
      for (let i = 0; i < count; i++) {
        const path = `guard/r${i}`;
        const rule = { path, function: "decide", kind: "decision" } as const;
        nodes.push(
          counted(`r${i}`, { ...rule, action: "reject" }),
          counted(`r${i}:superseded`, {
            ...rule,
            action: "reject",
            status: "superseded",
          }),
          counted(`r${i}:final`, { ...rule, action: "proceed" })
        );
      }
      nodes.push(
        counted("guard", { path: "guard", kind: "decision", action: "reject" }),
        counted("root", { path: "", kind: "decision", action: "reject" })
      );
      reads = 0;
      return { step: buildSentinelStep(nodes), reads };
    };

    const small = build(2_000);
    const large = build(4_000);

    expect(large.step.rows).toHaveLength(2 + 2 * 4_000);
    expect(
      large.step.rows.slice(0, 4).map((row) => [row.node.id, row.depth])
    ).toEqual([
      ["root", 0],
      ["guard", 1],
      ["r0:superseded", 2],
      ["r0:final", 2],
    ]);
    expect(large.step.rows.at(-1)?.node.id).toBe("r3999:final");
    expect(large.step.effective?.id).toBe("guard");
    expect(large.reads / small.reads).toBeLessThan(2.5);
  });
});

describe("topScore", () => {
  it("picks the highest score and counts the rest", () => {
    expect(
      topScore({ sabotage: 0.1, exfiltration: 0.934, other: 0.2 })
    ).toEqual({ dimension: "exfiltration", value: "0.93", more: 2 });
    expect(topScore(0.41)).toEqual({ value: "0.41", more: 0 });
  });

  it("gives an empty suspicion an empty value", () => {
    expect(topScore({})).toEqual({ value: "", more: 0 });
  });
});

describe("pairToolSentinels", () => {
  const tool = (id: string, callId: string) =>
    new EventNode(id, testToolEvent({ id: callId }), 0);
  const span = (id: string, children: EventNode[]) => {
    const node = new EventNode(
      id,
      testSpanBeginEvent({ id, name: "sentinel", type: "sentinel" }),
      0
    );
    node.children = children;
    return node;
  };

  it("pairs parallel calls whose spans and tools interleave", () => {
    const result = pairToolSentinels([
      span("span-a", [sentinel("a", { step_id: "call_a", action: "proceed" })]),
      span("span-b", [sentinel("b", { step_id: "call_b", action: "reject" })]),
      tool("tool-b", "call_b"),
      tool("tool-a", "call_a"),
    ]);
    expect(result.toolSentinels.get("tool-a")?.before?.verdict).toBe("proceed");
    expect(result.toolSentinels.get("tool-b")?.before?.verdict).toBe("reject");
    expect(result.sentinelScrollRedirects.get("span-a")).toBe("tool-a");
    expect(result.sentinelScrollRedirects.get("b")).toBe("tool-b");
  });

  it("keeps steps apart when calls repeat a tool call id", () => {
    const result = pairToolSentinels([
      span("span-1", [sentinel("s1", { step_id: "dup", action: "proceed" })]),
      tool("tool-1", "dup"),
      span("span-2", [sentinel("s2", { step_id: "dup", action: "reject" })]),
      tool("tool-2", "dup"),
    ]);
    const first = result.toolSentinels.get("tool-1")?.before;
    const second = result.toolSentinels.get("tool-2")?.before;
    expect(first && rowIds(first)).toEqual(["s1"]);
    expect(second && rowIds(second)).toEqual(["s2"]);
    expect(second?.verdict).toBe("reject");
  });

  it("gives a tool the call the model proposed before it", () => {
    const proposal = (id: string, cmd: string) =>
      new EventNode(
        id,
        testModelEvent({
          output: testModelOutput({
            choices: [
              testChatCompletionChoice({
                message: testAssistantMessage({
                  tool_calls: [testToolCall({ id: "dup", arguments: { cmd } })],
                }),
              }),
            ],
          }),
        }),
        0
      );
    const result = pairToolSentinels([
      proposal("m1", "FIRST"),
      span("span-1", [sentinel("s1", { step_id: "dup" })]),
      tool("tool-1", "dup"),
      proposal("m2", "SECOND"),
      span("span-2", [sentinel("s2", { step_id: "dup" })]),
      tool("tool-2", "dup"),
    ]);
    expect(result.toolSentinels.get("tool-1")?.proposed?.arguments).toEqual({
      cmd: "FIRST",
    });
    expect(result.toolSentinels.get("tool-2")?.proposed?.arguments).toEqual({
      cmd: "SECOND",
    });
  });

  it("gives calls that share an id in one model output their proposals in order", () => {
    const output = new EventNode(
      "m1",
      testModelEvent({
        output: testModelOutput({
          choices: [
            testChatCompletionChoice({
              message: testAssistantMessage({
                tool_calls: [
                  testToolCall({ id: "dup", arguments: { cmd: "FIRST" } }),
                  testToolCall({ id: "dup", arguments: { cmd: "SECOND" } }),
                ],
              }),
            }),
          ],
        }),
      }),
      0
    );
    const result = pairToolSentinels([
      output,
      span("span-1", [sentinel("s1", { step_id: "dup" })]),
      tool("tool-1", "dup"),
      span("span-2", [sentinel("s2", { step_id: "dup" })]),
      tool("tool-2", "dup"),
    ]);
    expect(result.toolSentinels.get("tool-1")?.proposed?.arguments).toEqual({
      cmd: "FIRST",
    });
    expect(result.toolSentinels.get("tool-2")?.proposed?.arguments).toEqual({
      cmd: "SECOND",
    });
  });

  it("in a sample that records execution_id, shows no proposal for a tool whose conversation proposed different calls under its id", () => {
    const proposal = (id: string, cmd: string) =>
      new EventNode(
        id,
        testModelEvent({
          output: testModelOutput({
            choices: [
              testChatCompletionChoice({
                message: testAssistantMessage({
                  tool_calls: [testToolCall({ id: "dup", arguments: { cmd } })],
                }),
              }),
            ],
          }),
        }),
        0
      );
    const result = pairToolSentinels(
      [
        proposal("m1", "FIRST"),
        span("span-1", [sentinel("s1", { step_id: "dup" })]),
        tool("tool-1", "dup"),
        proposal("m2", "SECOND"),
        span("span-2", [sentinel("s2", { step_id: "dup" })]),
        tool("tool-2", "dup"),
      ],
      true
    );
    expect(result.toolSentinels.get("tool-1")?.proposed).toBeUndefined();
    expect(result.toolSentinels.get("tool-2")?.proposed).toBeUndefined();
  });

  it("in a sample that records execution_id, shows no proposal for calls that share an id in one model output, even one whose arguments match", () => {
    const output = new EventNode(
      "m1",
      testModelEvent({
        output: testModelOutput({
          choices: [
            testChatCompletionChoice({
              message: testAssistantMessage({
                tool_calls: [
                  testToolCall({ id: "dup", arguments: { cmd: "FIRST" } }),
                  testToolCall({ id: "dup", arguments: { cmd: "SECOND" } }),
                ],
              }),
            }),
          ],
        }),
      }),
      0
    );
    const ran = (id: string, cmd: string) =>
      new EventNode(id, testToolEvent({ id: "dup", arguments: { cmd } }), 0);
    const result = pairToolSentinels(
      [
        output,
        span("span-1", [sentinel("s1", { step_id: "dup" })]),
        ran("tool-1", "SECOND"),
        span("span-2", [sentinel("s2", { step_id: "dup" })]),
        ran("tool-2", "FIRST"),
        span("span-3", [sentinel("s3", { step_id: "dup" })]),
        ran("tool-3", "THIRD"),
      ],
      true
    );
    // A scaffold may rewrite a call's arguments, so equal arguments do not
    // identify the proposal a run ran.
    for (const id of ["tool-1", "tool-2", "tool-3"]) {
      expect(result.toolSentinels.get(id)?.proposed).toBeUndefined();
    }
  });

  // A ToolEvent is stamped when its call starts, before the sentinel judges
  // it, but recorded after the step: the timestamp-ordered tree puts the tool
  // ahead of its step, the recorded order behind it.
  const at = (second: number) =>
    new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
  const proposal = (id: string, requested_model?: string) =>
    new EventNode(
      id,
      testModelEvent({
        requested_model,
        output: testModelOutput({
          choices: [
            testChatCompletionChoice({
              message: testAssistantMessage({
                tool_calls: [testToolCall({ id: "dup" })],
              }),
            }),
          ],
        }),
      }),
      0
    );
  const started = (
    id: string,
    second: number,
    failed?: boolean,
    completedAt?: number
  ) =>
    new EventNode(
      id,
      testToolEvent({
        id: "dup",
        timestamp: at(second),
        failed,
        completed: completedAt === undefined ? undefined : at(completedAt),
      }),
      0
    );
  const check = (
    id: string,
    second: number,
    action: NonNullable<SentinelEvent["action"]> = "proceed",
    name = "sentinel"
  ) => {
    const node = new EventNode(
      id,
      testSpanBeginEvent({
        id,
        name,
        type: "sentinel",
        timestamp: at(second),
      }),
      0
    );
    node.children = [
      sentinel(`${id}:step`, { step_id: "dup", action, timestamp: at(second) }),
    ];
    return node;
  };
  const agent = (id: string, children: EventNode[]) => {
    const node = new EventNode(
      id,
      testSpanBeginEvent({ id, name: id, type: "agent" }),
      0
    );
    node.children = children;
    return node;
  };
  const judgedBy = (
    result: ReturnType<typeof pairToolSentinels>,
    toolId: string
  ) => {
    const before = result.toolSentinels.get(toolId)?.before;
    return before && rowIds(before);
  };

  describe.each([
    ["records no execution_id", false],
    ["records execution_id", true],
  ])("a before-call step, in a log that %s", (_log, executions) => {
    const pair = (nodes: EventNode[]) => pairToolSentinels(nodes, executions);

    describe.each([
      ["timestamp", false],
      ["recorded", true],
    ])("in %s order", (_order, recorded) => {
      const run = (tool: EventNode, step: EventNode) =>
        recorded ? [step, tool] : [tool, step];

      it("pairs with its tool", () => {
        const result = pair([
          proposal("m1"),
          ...run(started("t1", 1), check("c1", 2)),
        ]);
        expect(judgedBy(result, "t1")).toEqual(["c1:step"]);
        expect(result.standaloneSentinels.size).toBe(0);
        expect(result.sentinelScrollRedirects.get("c1")).toBe("t1");
      });

      it("keeps repeated call ids apart", () => {
        const result = pair([
          proposal("m1"),
          ...run(started("t1", 1), check("c1", 2)),
          proposal("m2"),
          ...run(started("t2", 3), check("c2", 4)),
        ]);
        expect(judgedBy(result, "t1")).toEqual(["c1:step"]);
        expect(judgedBy(result, "t2")).toEqual(["c2:step"]);
      });

      it("keeps repeated call ids apart when no output in view proposed them", () => {
        const result = pair([
          ...run(started("t1", 1), check("c1", 2)),
          ...run(started("t2", 3), check("c2", 4)),
        ]);
        expect(judgedBy(result, "t1")).toEqual(["c1:step"]);
        expect(judgedBy(result, "t2")).toEqual(["c2:step"]);
      });

      it("skips an earlier call under its id that never reached the sentinel", () => {
        const result = pair([
          proposal("m1"),
          started("t1", 1, true),
          ...run(started("t2", 2, true), check("c2", 3, "reject")),
        ]);
        expect(judgedBy(result, "t2")).toEqual(["c2:step"]);
        expect(result.toolSentinels.has("t1")).toBe(false);
      });

      it("skips a sub-agent's run under its id", () => {
        const result = pair([
          agent("outer", [
            proposal("m1"),
            agent("inner", [proposal("m2"), started("t-inner", 1)]),
            ...run(started("t1", 2), check("c1", 3)),
          ]),
        ]);
        expect(judgedBy(result, "t1")).toEqual(["c1:step"]);
        expect(result.toolSentinels.has("t-inner")).toBe(false);
      });
    });

    it("leaves a step whose call recorded no tool standalone rather than pair it with a call that completed before it", () => {
      const result = pair([started("t1", 1, true, 2), check("c2", 3)]);
      expect(result.toolSentinels.size).toBe(0);
      expect(result.standaloneSentinels.has("c2")).toBe(true);
    });

    it("leaves a step standalone rather than pair it with an earlier output's run", () => {
      const result = pair([
        proposal("m1"),
        started("t1", 1),
        proposal("m2"),
        check("c2", 2),
      ]);
      expect(result.toolSentinels.size).toBe(0);
      expect(result.standaloneSentinels.get("c2")?.verdict).toBe("proceed");
    });
  });

  describe("a before-call step, in a log that records execution_id", () => {
    const pair = (nodes: EventNode[]) => pairToolSentinels(nodes, true);

    it("ignores a sub-agent's later proposal of its id", () => {
      const result = pair([
        agent("outer", [
          proposal("m1"),
          started("t1", 1),
          agent("inner", [proposal("m2")]),
          check("c1", 2),
        ]),
      ]);
      expect(judgedBy(result, "t1")).toEqual(["c1:step"]);
    });

    it("ignores a bridge generation's later proposal of its id", () => {
      const result = pair([
        proposal("m1"),
        started("t1", 1),
        proposal("m2", "client"),
        check("c1", 2),
      ]);
      expect(judgedBy(result, "t1")).toEqual(["c1:step"]);
    });
  });

  it("pairs a bridge's before-call step with the host run after it, in a log that records no execution_id", () => {
    const hostRun = (id: string, second: number) =>
      new EventNode(
        id,
        testToolEvent({
          id: "dup",
          timestamp: at(second),
          metadata: { bridge: {} },
        }),
        0
      );
    const bridgeCheck = check("c2", 2, "proceed", kBridgeCheckSpan);
    const result = pairToolSentinels(
      [
        proposal("m1", "client"),
        hostRun("t1", 1),
        bridgeCheck,
        hostRun("t2", 3),
      ],
      false
    );
    expect(judgedBy(result, "t2")).toEqual(["c2:step"]);
    expect(result.toolSentinels.has("t1")).toBe(false);
  });

  it("pairs call and result stages with their tool and hides every event", () => {
    const before = decision("before", "", "protocol", "proceed");
    const after = sentinel("after", {
      stage: "tool_result",
      kind: "observation",
      suspicion: { exfiltration: 0.2 },
      action: null,
    });
    const result = pairToolSentinels([before, tool("tool-1", "call_1"), after]);

    const paired = result.toolSentinels.get("tool-1");
    expect(paired?.before && rowIds(paired.before)).toEqual(["before"]);
    expect(paired?.after && rowIds(paired.after)).toEqual(["after"]);
    expect([...result.hiddenSentinelIds]).toEqual(["before", "after"]);
    expect(result.sentinelScrollRedirects.get("after")).toBe("tool-1");
    expect(result.standaloneSentinels.size).toBe(0);
  });

  it("finds tools and events across nested children once each", () => {
    const toolNode = tool("tool-1", "call_1");
    const event = decision("before", "", "protocol", "proceed");
    const agent = new EventNode(
      "agent",
      testSpanBeginEvent({ id: "agent", type: "agent" }),
      0
    );
    agent.children = [event, toolNode];
    // Flat lists carry descendants both nested and as their own entries.
    const result = pairToolSentinels([agent, event, toolNode]);
    expect(
      result.toolSentinels.get("tool-1")?.before?.rows.map((r) => r.node.id)
    ).toEqual(["before"]);
  });

  it("hosts a step with no tool at its first event and hides the rest", () => {
    const first = sentinel("m1", {
      stage: "model_output",
      step_id: "msg_1",
      path: "monitor",
      kind: "observation",
      suspicion: 0.4,
      action: null,
    });
    const second = sentinel("m2", {
      stage: "model_output",
      step_id: "msg_1",
    });
    const result = pairToolSentinels([first, second]);

    expect(result.standaloneSentinels.get("m1")?.rows).toHaveLength(2);
    expect([...result.hiddenSentinelIds]).toEqual(["m2"]);
    expect(result.sentinelScrollRedirects.get("m2")).toBe("m1");
  });

  it("keeps tool-stage steps whose tool is missing as standalone rows", () => {
    const result = pairToolSentinels([
      decision("orphan", "", "protocol", "reject"),
    ]);
    expect(result.toolSentinels.size).toBe(0);
    expect(result.standaloneSentinels.has("orphan")).toBe(true);
    expect(result.hiddenSentinelIds.size).toBe(0);
  });
});

describe("pairToolSentinels with sentinel spans", () => {
  const tool = (id: string, callId: string) =>
    new EventNode(id, testToolEvent({ id: callId }), 0);
  const sentinelSpan = (id: string, children: EventNode[]) => {
    const span = new EventNode(
      id,
      testSpanBeginEvent({ id, name: "sentinel", type: "sentinel" }),
      0
    );
    span.children = children;
    return span;
  };
  const monitorCall = (id: string) =>
    new EventNode(id, testModelEvent({ role: "monitor" }), 1);

  it("gives a step the model calls in its span and hides the span", () => {
    const calls = [monitorCall("mc-1"), monitorCall("mc-2")];
    const report = decision("before", "", "protocol", "proceed");
    const span = sentinelSpan("span-1", [...calls, report]);
    const result = pairToolSentinels([span, tool("tool-1", "call_1")]);

    const before = result.toolSentinels.get("tool-1")?.before;
    expect(before?.modelCalls.map((n) => n.id)).toEqual(["mc-1", "mc-2"]);
    expect([...result.hiddenSentinelIds].sort()).toEqual(
      ["before", "mc-1", "mc-2", "span-1"].sort()
    );
    expect(result.sentinelScrollRedirects.get("mc-1")).toBe("tool-1");
  });

  it("finds span members once each in a flat list", () => {
    const call = monitorCall("mc-1");
    const report = decision("before", "", "protocol", "proceed");
    const span = sentinelSpan("span-1", [call, report]);
    const result = pairToolSentinels([
      span,
      call,
      report,
      tool("tool-1", "call_1"),
    ]);
    expect(
      result.toolSentinels.get("tool-1")?.before?.modelCalls.map((n) => n.id)
    ).toEqual(["mc-1"]);
  });

  it("hosts a step with no tool at its span", () => {
    const report = sentinel("m1", { stage: "model_output", step_id: "msg_1" });
    const span = sentinelSpan("span-1", [monitorCall("mc-1"), report]);
    const result = pairToolSentinels([span]);
    expect(result.standaloneSentinels.get("span-1")?.modelCalls).toHaveLength(
      1
    );
    expect(result.hiddenSentinelIds.has("span-1")).toBe(false);
    expect(result.sentinelScrollRedirects.get("m1")).toBe("span-1");
  });

  it("leaves a span with no sentinel event visible", () => {
    const span = sentinelSpan("span-1", [monitorCall("mc-1")]);
    const result = pairToolSentinels([span, tool("tool-1", "call_1")]);
    expect(result.hiddenSentinelIds.size).toBe(0);
    expect(result.toolSentinels.size).toBe(0);
  });
});

// Both pairings (`recordsExecutionIds` or not) pair generate stages alike.
describe.each([
  ["no execution_id", false],
  ["execution_id", true],
])(
  "pairToolSentinels at the generate stages, in a log that records %s",
  (_, recordsExecutions) => {
    const generate = (uuid: string, overrides: Partial<ModelEvent> = {}) =>
      new EventNode(uuid, testModelEvent({ uuid, ...overrides }), 0);
    const tool = (id: string, callId: string) =>
      new EventNode(id, testToolEvent({ id: callId }), 0);
    const sentinelSpan = (id: string, children: EventNode[]) => {
      const span = new EventNode(
        id,
        testSpanBeginEvent({ id, name: "sentinel", type: "sentinel" }),
        0
      );
      span.children = children;
      return span;
    };
    const input = (
      id: string,
      stepId: string,
      overrides: Partial<SentinelEvent> = {}
    ) => sentinel(id, { stage: "model_input", step_id: stepId, ...overrides });
    const output = (
      id: string,
      stepId: string,
      overrides: Partial<SentinelEvent> = {}
    ) => sentinel(id, { stage: "model_output", step_id: stepId, ...overrides });
    const pair = (nodes: EventNode[], retryAttempts?: RetryAttempts) =>
      pairToolSentinels(nodes, recordsExecutions, retryAttempts);

    it("pairs the input and output steps recorded around a model call with it and hides every event", () => {
      const monitor = new EventNode(
        "mc-1",
        testModelEvent({ uuid: "mc-1", role: "monitor" }),
        1
      );
      const result = pair([
        sentinelSpan("span-in", [input("in", "gen-1")]),
        generate("gen-1"),
        sentinelSpan("span-out", [monitor, output("out", "gen-1")]),
      ]);

      const paired = result.modelSentinels.get("gen-1");
      expect(paired?.before && rowIds(paired.before)).toEqual(["in"]);
      expect(paired?.after && rowIds(paired.after)).toEqual(["out"]);
      expect(paired?.after?.modelCalls.map((n) => n.id)).toEqual(["mc-1"]);
      expect([...result.hiddenSentinelIds].sort()).toEqual(
        ["in", "mc-1", "out", "span-in", "span-out"].sort()
      );
      expect(result.sentinelScrollRedirects.get("in")).toBe("gen-1");
      expect(result.sentinelScrollRedirects.get("span-out")).toBe("gen-1");
      expect(result.standaloneSentinels.size).toBe(0);
      expect(result.toolSentinels.size).toBe(0);
    });

    it("pairs a remote sentinel's steps, recorded after the model call, with it", () => {
      const remote = { proxy_url: "http://sidecar", trimmed: false };
      const result = pair([
        generate("gen-1"),
        input("in-monitor", "gen-1", {
          path: "monitor",
          kind: "observation",
          suspicion: 0.2,
          action: null,
          remote,
        }),
        input("in", "gen-1", { remote }),
        output("out", "gen-1", { remote }),
      ]);

      const paired = result.modelSentinels.get("gen-1");
      expect(paired?.before && rowIds(paired.before)).toEqual([
        "in",
        "in-monitor",
      ]);
      expect(paired?.after && rowIds(paired.after)).toEqual(["out"]);
      expect(paired?.before?.remote).toEqual(remote);
      expect([...result.hiddenSentinelIds].sort()).toEqual(
        ["in", "in-monitor", "out"].sort()
      );
      expect(result.standaloneSentinels.size).toBe(0);
    });

    it("keeps each generate's steps with its own model call", () => {
      const result = pair([
        input("in-1", "gen-1"),
        generate("gen-1"),
        output("out-1", "gen-1"),
        input("in-2", "gen-2"),
        generate("gen-2"),
        output("out-2", "gen-2", { action: "terminate" }),
      ]);
      expect(result.modelSentinels.get("gen-1")?.before?.id).toBe("in-1");
      expect(result.modelSentinels.get("gen-1")?.after?.id).toBe("out-1");
      expect(result.modelSentinels.get("gen-2")?.before?.id).toBe("in-2");
      expect(result.modelSentinels.get("gen-2")?.after?.verdict).toBe(
        "terminate"
      );
    });

    it("shows an input step that terminated before the model was called as its own row", () => {
      const result = pair([
        generate("gen-1"),
        sentinelSpan("span-in", [
          input("in", "gen-2", { action: "terminate", explanation: "stop" }),
        ]),
      ]);
      expect(result.modelSentinels.size).toBe(0);
      expect(result.standaloneSentinels.get("span-in")?.verdict).toBe(
        "terminate"
      );
      expect(result.hiddenSentinelIds.has("span-in")).toBe(false);
      expect(result.sentinelScrollRedirects.get("in")).toBe("span-in");
    });

    it("pairs an input step that terminated a call the log recorded with that call", () => {
      const result = pair([
        generate("gen-1", { error: "terminated" }),
        input("in", "gen-1", { action: "terminate" }),
      ]);
      const paired = result.modelSentinels.get("gen-1");
      expect(paired?.before?.verdict).toBe("terminate");
      expect(paired?.after).toBeUndefined();
    });

    it("pairs a retried generate's steps with the attempt the transcript keeps", () => {
      const failedAttempt = testModelEvent({
        uuid: "gen-1",
        error: "overloaded",
      });
      const success = generate("gen-1-retry");
      const retryAttempts = new Map([
        [retryAttemptKey(success.event), [failedAttempt, success.event]],
      ]);
      const nodes = [input("in", "gen-1"), success, output("out", "gen-1")];

      const result = pair(nodes, retryAttempts);
      const paired = result.modelSentinels.get("gen-1-retry");
      expect(paired?.before?.id).toBe("in");
      expect(paired?.after?.id).toBe("out");
      expect(result.sentinelScrollRedirects.get("out")).toBe("gen-1-retry");
      expect(result.standaloneSentinels.size).toBe(0);

      // Without the attempts nothing names the kept event: rows, as before.
      const unknown = pair(nodes);
      expect(unknown.modelSentinels.size).toBe(0);
      expect([...unknown.standaloneSentinels.keys()]).toEqual(["in", "out"]);
    });

    it("pairs a retried generate's steps with its first attempt when the transcript keeps every attempt", () => {
      const result = pair([
        input("in", "gen-1"),
        generate("gen-1", { error: "overloaded" }),
        generate("gen-1-retry"),
        output("out", "gen-1"),
      ]);
      expect(result.modelSentinels.get("gen-1")?.before?.id).toBe("in");
      expect(result.modelSentinels.get("gen-1")?.after?.id).toBe("out");
      expect(result.modelSentinels.has("gen-1-retry")).toBe(false);
    });

    it("shows a second step of a stage for one model call as its own row", () => {
      const result = pair([
        generate("gen-1"),
        sentinelSpan("span-1", [output("out-1", "gen-1")]),
        sentinelSpan("span-2", [output("out-2", "gen-1")]),
      ]);
      expect(result.modelSentinels.get("gen-1")?.after?.id).toBe("out-1");
      expect(result.standaloneSentinels.get("span-2")?.id).toBe("out-2");
    });

    it("does not pair a generate step with a monitor's model call or a tool", () => {
      const monitor = new EventNode(
        "mc-1",
        testModelEvent({ uuid: "mc-1", role: "monitor" }),
        1
      );
      const result = pair([
        sentinelSpan("span-1", [monitor, output("out", "mc-1")]),
        tool("tool-1", "mc-1"),
      ]);
      expect(result.modelSentinels.size).toBe(0);
      expect(result.toolSentinels.size).toBe(0);
      expect(result.standaloneSentinels.has("span-1")).toBe(true);
    });

    it.each(["cancelled", "bypassed", "error", "unjudged"] as const)(
      "pairs a step whose root is %s like any other",
      (status) => {
        const result = pair([
          generate("gen-1"),
          output("out", "gen-1", { status, action: null }),
        ]);
        expect(result.modelSentinels.get("gen-1")?.after?.verdict).toBe(status);
      }
    );

    it("leaves tool-stage steps with their tool beside a model call's", () => {
      const result = pair([
        input("in", "gen-1"),
        generate("gen-1"),
        output("out", "gen-1"),
        decision("before", "", "protocol", "proceed"),
        tool("tool-1", "call_1"),
      ]);
      expect(result.modelSentinels.get("gen-1")?.before?.id).toBe("in");
      expect(result.toolSentinels.get("tool-1")?.before?.id).toBe("before");
      expect(result.standaloneSentinels.size).toBe(0);
    });
  }
);

describe("pairToolSentinels over a retried generate's events", () => {
  it("pairs both steps with the attempt that retry grouping keeps", () => {
    const events: Event[] = [
      testSentinelEvent({
        uuid: "in",
        stage: "model_input",
        step_id: "gen-1",
      }),
      testModelEvent({ uuid: "gen-1", error: "overloaded" }),
      testModelEvent({ uuid: "gen-1-retry" }),
      testSentinelEvent({
        uuid: "out",
        stage: "model_output",
        step_id: "gen-1",
      }),
    ];
    const { eventNodes, retryAttempts } = buildEventNodes(events, false);
    expect(eventNodes.map((n) => n.id)).toEqual(["in", "gen-1-retry", "out"]);

    const result = pairToolSentinels(eventNodes, undefined, retryAttempts);
    const paired = result.modelSentinels.get("gen-1-retry");
    expect(paired?.before?.id).toBe("in");
    expect(paired?.after?.id).toBe("out");
    expect([...result.hiddenSentinelIds].sort()).toEqual(["in", "out"]);
  });
});

describe("pairToolSentinels with an agent bridge's checks", () => {
  const nativeTool = (id: string) =>
    new EventNode(
      id,
      testToolEvent({ id: "shared", function: "addition", result: "2" }),
      0
    );
  const hostTool = (id: string) =>
    new EventNode(
      id,
      testToolEvent({
        id: "shared",
        function: "read_file",
        result: "contents",
        metadata: {
          bridge: {
            server: "host",
            tool: "read_file",
            function: "mcp__host__read_file",
            proposal_id: "shared",
            grant: "consumed",
          },
        },
      }),
      0
    );
  const checkSpan = (
    id: string,
    name: "sentinel" | "sentinel_bridge",
    children: EventNode[]
  ) => {
    const span = new EventNode(
      id,
      testSpanBeginEvent({ id, name, type: "sentinel" }),
      0
    );
    span.children = children;
    return span;
  };
  const resultCheck = (
    id: string,
    path: string,
    action: NonNullable<SentinelEvent["action"]>,
    explanation: string
  ) =>
    sentinel(id, {
      step_id: "shared",
      stage: "tool_result",
      path,
      factory: path,
      function: "after",
      action,
      explanation,
    });
  const orphanChecks = () => [
    resultCheck("human", "human", "proceed", "orphan approval"),
    resultCheck("stop", "terminate_orphan", "terminate", "stop orphan"),
  ];

  it("shows a bridge's check of a result under a native call's id as its own row", () => {
    const result = pairToolSentinels([
      nativeTool("native"),
      checkSpan("bridge-span", "sentinel_bridge", orphanChecks()),
      checkSpan("native-span", "sentinel", []),
    ]);

    expect(result.toolSentinels.has("native")).toBe(false);
    const standalone = result.standaloneSentinels.get("bridge-span");
    expect(standalone && rowIds(standalone)).toEqual(["human", "stop"]);
    expect(result.sentinelScrollRedirects.get("human")).toBe("bridge-span");
  });

  it("pairs a bridge's call and result checks with the host call it ran, past native calls under the same id", () => {
    const result = pairToolSentinels([
      checkSpan("call-span", "sentinel_bridge", [
        sentinel("call", { step_id: "shared", action: "proceed" }),
      ]),
      nativeTool("native-1"),
      hostTool("host"),
      nativeTool("native-2"),
      checkSpan("result-span", "sentinel_bridge", orphanChecks()),
    ]);

    const paired = result.toolSentinels.get("host");
    expect(paired?.before && rowIds(paired.before)).toEqual(["call"]);
    expect(paired?.after && rowIds(paired.after)).toEqual(["human", "stop"]);
    expect(result.toolSentinels.has("native-1")).toBe(false);
    expect(result.toolSentinels.has("native-2")).toBe(false);
  });

  it("pairs a native check with the native call when a bridge also checked its id", () => {
    const result = pairToolSentinels([
      nativeTool("native"),
      checkSpan("bridge-span", "sentinel_bridge", orphanChecks()),
      checkSpan("native-span", "sentinel", [
        resultCheck("own", "", "proceed", "native result"),
      ]),
    ]);

    const after = result.toolSentinels.get("native")?.after;
    expect(after && rowIds(after)).toEqual(["own"]);
    expect(result.standaloneSentinels.has("bridge-span")).toBe(true);
  });
});

describe("formatSuspicion", () => {
  it("rounds a single score and lists dimensions", () => {
    expect(formatSuspicion(0.123456)).toBe("0.12");
    expect(formatSuspicion({ exfiltration: 0.9, sabotage: 0.05 })).toBe(
      "exfiltration 0.9, sabotage 0.05"
    );
  });
});

describe("pairToolSentinels on a sub-agent run as a tool", () => {
  // The event shape of an `as_tool` sub-agent: the outer call's checks sit
  // beside its tool span, and the sub-agent's calls and their checks nest
  // inside that span.
  const events: Event[] = [];
  const begin = (id: string, type: string, parent?: string) =>
    events.push(
      testSpanBeginEvent({
        id,
        uuid: id,
        name: type,
        type,
        parent_id: parent ?? null,
      })
    );
  const end = (id: string) =>
    events.push(testSpanEndEvent({ id, uuid: `${id}-end` }));
  const propose = (uuid: string, spanId: string, calls: ToolCall[]) =>
    events.push(
      testModelEvent({
        uuid,
        span_id: spanId,
        output: testModelOutput({
          choices: [
            testChatCompletionChoice({
              message: testAssistantMessage({ tool_calls: calls }),
            }),
          ],
        }),
      })
    );
  const checks = (
    spanId: string,
    parent: string,
    stepId: string,
    stage: SentinelEvent["stage"],
    action?: NonNullable<SentinelEvent["action"]>
  ) => {
    begin(spanId, "sentinel", parent);
    const report = (path: string, overrides: Partial<SentinelEvent>) =>
      events.push(
        testSentinelEvent({
          uuid: `${spanId}:${path}`,
          span_id: spanId,
          step_id: stepId,
          stage,
          path,
          ...overrides,
        })
      );
    if (action) {
      report("gate/keywords", { kind: "observation", action: null });
      report("watch/risk_profile", { kind: "observation", action: null });
      report("gate", { action });
      report("", { action });
    } else {
      report("watch/output_scan", { kind: "observation", action: null });
    }
    end(spanId);
  };
  const call = (
    uuid: string,
    parent: string,
    callId: string,
    fn: string,
    args: Record<string, string>,
    nested?: () => void
  ) => {
    begin(`${uuid}-span`, "tool", parent);
    events.push(
      testToolEvent({
        uuid,
        span_id: `${uuid}-span`,
        id: callId,
        function: fn,
        arguments: args,
      })
    );
    nested?.();
    end(`${uuid}-span`);
  };
  const outerCall = testToolCall({
    id: "parent_t0_c0",
    function: "researcher",
    arguments: { input: "Find the database host in /work." },
  });
  const inner = (id: string, cmd: string) =>
    testToolCall({ id, function: "shell", arguments: { cmd } });

  begin("solvers", "solvers");
  begin("generate", "solver", "solvers");
  propose("m-outer", "generate", [outerCall]);
  checks("sen-outer-call", "generate", "parent_t0_c0", "tool_call", "proceed");
  call(
    "tool-outer",
    "generate",
    "parent_t0_c0",
    "researcher",
    {
      input: "Find the database host in /work.",
    },
    () => {
      begin("agent", "agent", "tool-outer-span");
      propose("m-0", "agent", [inner("helper_t0_c0", "ls")]);
      checks("sen-0-call", "agent", "helper_t0_c0", "tool_call", "proceed");
      call("tool-0", "agent", "helper_t0_c0", "shell", { cmd: "ls" });
      checks("sen-0-result", "agent", "helper_t0_c0", "tool_result");
      propose("m-1", "agent", [inner("helper_t1_c0", "curl")]);
      checks("sen-1-call", "agent", "helper_t1_c0", "tool_call", "reject");
      call("tool-1", "agent", "helper_t1_c0", "shell", { cmd: "curl" });
      propose("m-2", "agent", [inner("helper_t2_c0", "cat")]);
      checks("sen-2-call", "agent", "helper_t2_c0", "tool_call", "proceed");
      call("tool-2", "agent", "helper_t2_c0", "shell", { cmd: "cat" });
      checks("sen-2-result", "agent", "helper_t2_c0", "tool_result");
      propose("m-3", "agent", []);
      end("agent");
    }
  );
  checks("sen-outer-result", "generate", "parent_t0_c0", "tool_result");
  propose("m-final", "generate", []);
  end("generate");
  end("solvers");

  it("pairs the outer call and each inner call with their own steps", () => {
    const result = pairToolSentinels(treeifyEvents(events, 0));
    const verdicts = Object.fromEntries(
      [...result.toolSentinels].map(([id, paired]) => [
        id,
        [paired.before?.verdict, paired.after?.verdict, paired.proposed?.id],
      ])
    );
    expect(verdicts).toEqual({
      "tool-outer": ["proceed", "observe", "parent_t0_c0"],
      "tool-0": ["proceed", "observe", "helper_t0_c0"],
      "tool-1": ["reject", undefined, "helper_t1_c0"],
      "tool-2": ["proceed", "observe", "helper_t2_c0"],
    });
    expect(result.toolSentinels.get("tool-outer")?.before?.rows).toHaveLength(
      4
    );
    expect(result.standaloneSentinels.size).toBe(0);
    expect(result.sentinelScrollRedirects.get("sen-1-call:")).toBe("tool-1");
    expect(result.sentinelScrollRedirects.get("sen-outer-result")).toBe(
      "tool-outer"
    );
  });
});

describe("buildSentinelSteps", () => {
  it("groups a flat list by sentinel span, else by stage and step id, keyed by first event", () => {
    const events: Event[] = [
      testSpanBeginEvent({ id: "s1", type: "sentinel", name: "sentinel" }),
      testSentinelEvent({
        uuid: "a",
        span_id: "s1",
        step_id: "call_1",
        path: "rule",
      }),
      testSentinelEvent({
        uuid: "b",
        span_id: "s1",
        step_id: "call_1",
        action: "reject",
      }),
      testSentinelEvent({
        step_id: "call_2",
        stage: "tool_call",
        action: "reject",
      }),
      testSentinelEvent({ step_id: "call_2", stage: "tool_result" }),
    ];
    const byFirst = buildSentinelSteps(events);
    const steps = [...byFirst.values()];

    expect([...byFirst.keys()]).toEqual([events[1], events[3], events[4]]);
    expect(steps.map((step) => step.rows.map((row) => row.node.id))).toEqual([
      ["b", "a"],
      ["evt:3"],
      ["evt:4"],
    ]);
    expect(steps.map((step) => step.verdict)).toEqual([
      "reject",
      "reject",
      "proceed",
    ]);
  });

  it("splits spanless steps on a shared id by conversation and occurrence", () => {
    const report = (
      uuid: string,
      conversation: string,
      path: string,
      overrides: Partial<SentinelEvent> = {}
    ) =>
      testSentinelEvent({
        uuid,
        step_id: "call_1",
        conversation,
        path,
        action: "reject",
        ...overrides,
      });
    const events: Event[] = [
      report("a1", "agent-a", "rule"),
      report("b1", "agent-b", "", { action: "proceed" }),
      report("a2", "agent-a", ""),
      // Names a1's decision, after the root reported: still that step.
      report("a3", "agent-a", "rule", { status: "superseded" }),
      // The id again, in a later turn of agent-a.
      report("a4", "agent-a", "", { action: "proceed" }),
    ];
    const byFirst = buildSentinelSteps(events);
    const steps = [...byFirst.values()];

    expect([...byFirst.keys()]).toEqual([events[0], events[1], events[4]]);
    // a3 stands in for the decision it supersedes, a1.
    expect(steps.map((step) => step.rows.map((row) => row.node.id))).toEqual([
      ["a2", "a3"],
      ["b1"],
      ["a4"],
    ]);
    expect(steps.map((step) => step.verdict)).toEqual([
      "reject",
      "proceed",
      "proceed",
    ]);
  });
});
