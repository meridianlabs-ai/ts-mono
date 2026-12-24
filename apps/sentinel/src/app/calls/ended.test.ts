import { describe, expect, it } from "vitest";

import { refusedCall, sampleCall, sessionCall } from "../../test/fixtures";

import { shown } from "./ended";

const CALLS = [
  sampleCall(),
  sampleCall({ number: 5, mark: "reject" }),
  sessionCall(),
  refusedCall(),
];

describe("the calls a filter shows", () => {
  it("shows every call, or those the chart marks one way", () => {
    expect(shown(CALLS, "all")).toEqual(CALLS);
    expect(shown(CALLS, "reject").map((call) => call.number)).toEqual([5, 3]);
    expect(shown(CALLS, "errors").map((call) => call.number)).toEqual([1]);
    expect(shown(CALLS, "terminate")).toEqual([]);
  });

  it("counts a call that went on with a tool call rejected as a reject", () => {
    expect(shown(CALLS, "reject")[0]?.outcome).toBe("proceed");
  });
});
