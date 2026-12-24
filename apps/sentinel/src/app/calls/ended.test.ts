import { describe, expect, it } from "vitest";

import { refusedCall, sampleCall, sessionCall } from "../../test/fixtures";

import { countedText, outcomeText } from "./ended";

describe("what the chart counts a call as", () => {
  it("is the chart's mark in a word, and nothing where it marks none", () => {
    expect(countedText(sampleCall())).toBeNull();
    expect(countedText(sessionCall())).toBe("reject");
    expect(countedText(refusedCall())).toBe("error");
  });

  it("counts a call that went on with a tool call rejected as a reject", () => {
    const call = sampleCall({ mark: "reject" });
    expect(outcomeText(call)).toBe("proceed");
    expect(countedText(call)).toBe("reject");
  });
});
