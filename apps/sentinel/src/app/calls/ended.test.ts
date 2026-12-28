import { describe, expect, it } from "vitest";

import { refusedCall, sampleCall, sessionCall } from "../../test/fixtures";

import {
  failureText,
  outcomeOf,
  outcomeOrder,
  outcomeText,
  REASONS,
  reasonShown,
  reasonText,
  reasonWords,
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
  it("is one of seven outcomes", () => {
    expect(outcomeOf(sampleCall())).toBe("proceed");
    expect(outcomeOf(sessionCall())).toBe("reject");
    expect(outcomeOf(refusedCall())).toBe("refused");
    expect(outcomeOf(refusedCall({ reason: "judging_timeout" }))).toBe("error");
    expect(outcomeOf(refusedCall({ reason: "error" }))).toBe("error");
    expect(outcomeOf(refusedCall({ reason: "other" }))).toBe("refused");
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
      refusedCall({ reason: "error" }),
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
      "refused",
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

describe("a call that failed", () => {
  const unreadable = refusedCall({
    reason: "unreadable",
    unreadable_code: "system_content_kind",
    unreadable_detail: "tool_addition",
  });

  it("is shown with what exactly the server couldn't read, and filtered by the kind of reason", () => {
    expect(reasonShown(unreadable)).toBe(
      "unreadable: system prompt content of a kind the server doesn't read (tool_addition)"
    );
    expect(reasonText(unreadable)).toBe("request or reply unreadable");
    expect(
      reasonShown(refusedCall({ reason: "unreadable", unreadable_code: null }))
    ).toBe("request or reply unreadable");
    expect(reasonShown(refusedCall())).toBe("server busy");
    expect(reasonShown(sampleCall())).toBeNull();
  });

  it.each([
    [
      unreadable,
      "The server refused this call because it couldn't read the request: system prompt content of a kind the server doesn't read (tool_addition). The server told the proxy not to call the model.",
    ],
    [
      refusedCall({
        reason: "unreadable",
        unreadable_code: "stream_incomplete",
        request_passed: true,
      }),
      "The server refused this call because it couldn't read the reply: the reply's stream ended early. The model had been called. The server told the proxy to hold back the reply, or what was left of it.",
    ],
    [
      refusedCall({
        reason: "unreadable",
        unreadable_code: "unknown_request",
        request_passed: true,
      }),
      "The server refused this call because it couldn't read the reply: a reply to a request the server doesn't hold.",
    ],
    [
      refusedCall(),
      "The server refused this call at its request: the server was already judging as many calls as it takes at once. The server told the proxy not to call the model.",
    ],
    [
      refusedCall({ reason: "judging_timeout", request_passed: true }),
      "The sentinel didn't finish judging this call's reply in time. The model had been called. The server told the proxy to hold back the reply, or what was left of it.",
    ],
    [
      refusedCall({ reason: "error" }),
      "The sentinel raised an error while judging this call's request. The server told the proxy not to call the model.",
    ],
  ])("says plainly what happened to it", (call, said) => {
    expect(failureText(call)).toBe(said);
  });

  it("says nothing of a call that went on or ended elsewhere", () => {
    expect(failureText(sampleCall())).toBeNull();
    expect(
      failureText(
        refusedCall({ reason: "provider_error", mark: null, failure: false })
      )
    ).toBeNull();
  });

  it("names each reason the Overview counts", () => {
    expect(reasonWords("unreadable", "body_not_json")).toBe(
      "unreadable: the body is not a JSON object"
    );
    expect(reasonWords("unreadable", null)).toBe("request or reply unreadable");
    expect(reasonWords("client_timeout", null)).toBe("client timed out");
    expect(reasonWords("other", null)).toBe("no reason given");
  });
});
