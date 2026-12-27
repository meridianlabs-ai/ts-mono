import { describe, expect, it } from "vitest";

import { refusedCall, sampleCall, sessionCall } from "../../test/fixtures";

import {
  outcomeOf,
  outcomeOrder,
  outcomeText,
  REASONS,
  reasonText,
  stageText,
  stepOf,
} from "./ended";

const stepRejected = (rejected: number) =>
  sessionCall({
    outcome: "proceed",
    mark: "reject",
    rejected_steps: rejected,
    stopped_at: "tool_call",
  });

describe("how a call ended", () => {
  it("is one of six outcomes", () => {
    expect(outcomeOf(sampleCall())).toBe("proceed");
    expect(outcomeOf(sessionCall())).toBe("reject");
    expect(outcomeOf(refusedCall())).toBe("error");
    expect(outcomeOf(refusedCall({ reason: "cut_off", mark: null }))).toBe(
      "not judged"
    );
    expect(
      outcomeOf(sessionCall({ outcome: "terminate", mark: "terminate" }))
    ).toBe("terminate");
    expect(outcomeOf(stepRejected(1))).toBe("step rejected");
  });

  it("counts the rejected steps of a call that continued where more than one", () => {
    expect(outcomeText(stepRejected(1))).toBe("step rejected");
    expect(outcomeText(stepRejected(2))).toBe("2 steps rejected");
    expect(outcomeOf(stepRejected(2))).toBe("step rejected");
    expect(outcomeText(sessionCall({ rejected_steps: 2 }))).toBe("reject");
  });

  it("sorts from a call that continued to one that was not judged", () => {
    const calls = [
      refusedCall({ reason: "cut_off", mark: null }),
      refusedCall(),
      sessionCall({ outcome: "terminate", mark: "terminate" }),
      sessionCall(),
      stepRejected(1),
      sampleCall(),
    ];
    expect(
      [...calls]
        .sort((a, b) => outcomeOrder(a) - outcomeOrder(b))
        .map(outcomeOf)
    ).toEqual([
      "proceed",
      "step rejected",
      "reject",
      "terminate",
      "error",
      "not judged",
    ]);
  });
});

describe("why a call was not judged", () => {
  it("is in words, and only for a call that was not judged", () => {
    expect(reasonText(refusedCall({ reason: "judging_timeout" }))).toBe(
      "judging timed out"
    );
    expect(reasonText(refusedCall({ reason: "other", mark: null }))).toBeNull();
    expect(reasonText(sampleCall())).toBeNull();
  });

  it("has no raw identifier among the reasons to pick from", () => {
    expect(REASONS).toHaveLength(14);
    expect(REASONS.filter((reason) => reason.includes("_"))).toEqual([]);
    expect(new Set(REASONS).size).toBe(REASONS.length);
  });
});

describe("the step a call's row names", () => {
  it("is the step that stopped it, or the last started where it was not judged", () => {
    expect(stepOf(sessionCall())).toBe("tool_call");
    expect(stepOf(sampleCall())).toBeNull();
    expect(stepOf(refusedCall({ stage: "model_input" }))).toBe("model_input");
    expect(stepOf(refusedCall({ stage: null }))).toBeNull();
  });

  it("is named as the call's page names it", () => {
    expect(stageText("tool_call")).toBe("Tool calls");
    expect(stageText("model_input")).toBe("Model input");
    expect(stageText(null)).toBeNull();
  });
});
