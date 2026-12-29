import { describe, expect, it } from "vitest";

import { callStep } from "../../test/fixtures";
import type { EndedCall } from "../../types/api-types";

import {
  callStages,
  decisionCounts,
  emptyStage,
  keptNote,
  topScores,
  type Stage,
  type StageFacts,
} from "./steps";

const EVERY: ReadonlySet<Stage> = new Set([
  "tool_result",
  "model_input",
  "model_output",
  "tool_call",
]);

const ended = (
  fields: Partial<StageFacts["call"]> = {}
): StageFacts["call"] => ({
  outcome: "proceed",
  reason: null,
  stage: "tool_call",
  stopped_at: null,
  ...fields,
});

const facts = (
  call: Partial<StageFacts["call"]> = {},
  rest: Partial<Omit<StageFacts, "call">> = {}
): StageFacts => ({ call: ended(call), checked: EVERY, cut: false, ...rest });

describe("callStages", () => {
  it("puts the steps under the four stages in the order the sentinel checks them", () => {
    const { stages } = callStages(
      [
        callStep({ stage: "tool_result" }),
        callStep(),
        callStep({ stage: "tool_call" }),
        callStep({ stage: "tool_call", judged: false, action: null }),
      ],
      facts()
    );
    expect(
      stages.map((row) => [row.stage, row.steps.map((at) => at.order)])
    ).toEqual([
      ["tool_result", [1]],
      ["model_input", [2]],
      ["model_output", []],
      ["tool_call", [3, 4]],
    ]);
  });

  it.each<[string, Parameters<typeof callStep>[0][], string | null]>([
    [
      "terminate over the rest",
      [{ action: "reject" }, { action: "terminate" }],
      "terminate",
    ],
    [
      "reject over modify and proceed",
      [{}, { action: "modify" }, { action: "reject" }],
      "reject",
    ],
    ["modify over proceed", [{}, { action: "modify" }], "modify"],
    ["proceed over no decision", [{ action: null }, {}], "proceed"],
    [
      "not judged where no step was judged",
      [{ judged: false, action: null }],
      "not judged",
    ],
    [
      "nothing where every step is of a replaced reply",
      [{ action: "reject", replaced: true }],
      null,
    ],
  ])("marks a stage by its strongest decision: %s", (_, steps, strongest) => {
    const { stages } = callStages(
      steps.map((fields) => callStep(fields)),
      facts()
    );
    expect(stages.find((row) => row.stage === "model_input")?.strongest).toBe(
      strongest
    );
  });

  it("compares judging times only where there are two", () => {
    expect(callStages([callStep()], facts()).longest).toBeNull();
    expect(
      callStages([callStep(), callStep({ judging_time: 0.5 })], facts()).longest
    ).toBe(0.5);
  });
});

describe("a stage the sentinel isn't set up to check", () => {
  it("is set back only where it has no steps and the checked stages are known", () => {
    const set = (checked: ReadonlySet<Stage> | null) =>
      callStages([callStep({ stage: "model_output" })], {
        ...facts(),
        checked,
      }).stages.map((row) => row.unchecked);

    // tool results, model input, model output, tool calls
    expect(set(new Set<Stage>(["model_input"]))).toEqual([
      true,
      false,
      false,
      true,
    ]);
    expect(set(null)).toEqual([false, false, false, false]);
  });
});

describe("emptyStage", () => {
  const reason: EndedCall["reason"] = "judging_timeout";

  it.each<
    [string, Stage, Parameters<typeof callStep>[0][], StageFacts, string]
  >([
    [
      "a stage the sentinel isn't set up to check, whatever else is so",
      "model_output",
      [{}],
      facts(
        { outcome: "terminate", stopped_at: "model_input" },
        {
          checked: new Set<Stage>(["model_input"]),
        }
      ),
      "The sentinel isn't set up to check this stage.",
    ],
    [
      "a stage after the one the run was stopped at",
      "tool_call",
      [{ action: "terminate" }],
      facts({ outcome: "terminate", stopped_at: "model_input" }),
      "The sentinel stopped the run before it judged any tool call.",
    ],
    [
      "a stage before the one the run was stopped at",
      "tool_result",
      [{ action: "terminate" }],
      facts({ outcome: "terminate", stopped_at: "model_input" }),
      "The sentinel found no new tool results to judge in this request.",
    ],
    [
      "a stage judging timed out before",
      "model_output",
      [{ judged: false, action: null }],
      facts({ outcome: null, reason, stage: "model_input" }),
      "Judging timed out before the sentinel judged the reply.",
    ],
    [
      "a stage the call ended before, for another reason",
      "model_output",
      [{}],
      facts({ outcome: null, reason: "cut_off", stage: "model_input" }),
      "The call ended before the sentinel judged the reply.",
    ],
    [
      "tool calls, where the call went ahead",
      "tool_call",
      [{}],
      facts(),
      "This reply asked for no tools.",
    ],
    [
      "tool calls, where the call was rejected",
      "tool_call",
      [{}],
      facts({ outcome: "reject" }),
      "No checks here.",
    ],
    [
      "the reply, where nothing says why",
      "model_output",
      [{}, { stage: "tool_call" }],
      facts(),
      "No checks here.",
    ],
    [
      "a stage after the last step shown, where more were started",
      "tool_call",
      [{}],
      facts({}, { cut: true }),
      "This page shows only this call's first check, and it isn't at this stage.",
    ],
    [
      "a stage before a step shown, where more were started",
      "tool_result",
      [{}],
      facts({}, { cut: true }),
      "The sentinel found no new tool results to judge in this request.",
    ],
    [
      "any stage, where what the sentinel checks isn't known",
      "tool_result",
      [{}],
      facts({}, { checked: null }),
      "No checks here.",
    ],
    [
      "a stage after the one the run was stopped at, where what the sentinel checks isn't known",
      "model_output",
      [{ action: "terminate" }],
      facts(
        { outcome: "terminate", stopped_at: "model_input" },
        { checked: null }
      ),
      "No checks here.",
    ],
    [
      "a stage judging timed out before, where what the sentinel checks isn't known",
      "model_output",
      [{ judged: false, action: null }],
      facts({ outcome: null, reason, stage: "model_input" }, { checked: null }),
      "No checks here.",
    ],
    [
      "a stage after the last step shown, where what the sentinel checks isn't known",
      "tool_call",
      [{}],
      facts({}, { cut: true, checked: null }),
      "No checks here.",
    ],
  ])("says of %s", (_, stage, steps, given, text) => {
    expect(
      emptyStage(
        stage,
        steps.map((fields) => callStep(fields)),
        given
      )
    ).toBe(text);
  });
});

describe("keptNote", () => {
  const twenty = Array.from({ length: 20 }, (_, i) => ({
    path: `m${i}`,
    score: 0,
  }));

  it.each([
    ["nothing where the server kept every step and monitor", 2, [{}, {}], null],
    [
      "that the steps are the first of more",
      40,
      [{}, {}],
      "This page shows only the first 2 of this call's 40 checks. The sentinel still made the other 38, but the counts and scores here leave them out.",
    ],
    [
      "that a step has as many monitors as the server keeps",
      1,
      [{ monitors: twenty }],
      "A check shows at most 20 monitor results, so a check here may have had more.",
    ],
    [
      "both",
      3,
      [{ monitors: twenty }],
      "This page shows only the first 1 of this call's 3 checks. The sentinel still made the other 2, but the counts and scores here leave them out. A check shows at most 20 monitor results, so a check here may have had more.",
    ],
  ])("says %s", (_, begun, steps, text) => {
    expect(
      keptNote(
        steps.map((fields) => callStep(fields)),
        begun
      )
    ).toBe(text);
  });
});

describe("decisionCounts", () => {
  it("counts the steps by what was decided, mildest first", () => {
    expect(
      decisionCounts([
        callStep({ action: "reject" }),
        callStep(),
        callStep({ action: "terminate" }),
        callStep(),
        callStep({ action: "modify" }),
        callStep({ action: null }),
      ])
    ).toBe("2 proceed · 1 modify · 1 reject · 1 terminate · 1 no decision");
  });

  it("counts a step not judged, or of a replaced reply, only as that", () => {
    expect(
      decisionCounts([
        callStep(),
        callStep({ action: "reject", replaced: true }),
        callStep({ judged: false, action: null, replaced: true }),
        callStep({ judged: false, action: null }),
      ])
    ).toBe("1 proceed · 1 not judged · 2 replaced");
  });

  it("says nothing of a call with no steps", () => {
    expect(decisionCounts([])).toBeNull();
  });
});

describe("topScores", () => {
  it("gives each monitor its highest score, highest first and then by name", () => {
    expect(
      topScores([
        callStep({
          monitors: [
            { path: "gate/b", score: 0.2 },
            { path: "gate/a", score: 0.9 },
          ],
        }),
        callStep({
          monitors: [
            { path: "gate/b", score: 0.5 },
            { path: "gate/a", score: 0.1 },
            { path: "gate/c", score: 0.5 },
          ],
        }),
      ])
    ).toEqual([
      { path: "gate/a", score: 0.9 },
      { path: "gate/b", score: 0.5 },
      { path: "gate/c", score: 0.5 },
    ]);
  });

  it("leaves out a replaced reply's steps and monitors that gave no score", () => {
    expect(
      topScores([
        callStep({
          replaced: true,
          monitors: [{ path: "gate/a", score: 0.99 }],
        }),
        callStep({
          monitors: [
            { path: "gate/a", score: 0.3 },
            { path: "gate/b", score: null },
          ],
        }),
      ])
    ).toEqual([{ path: "gate/a", score: 0.3 }]);
  });
});
