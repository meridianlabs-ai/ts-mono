import { describe, expect, it } from "vitest";

import { refusedCall, sampleCall, sessionCall } from "../../test/fixtures";

import { filterLabel, heldNote, noneOf, shown } from "./ended";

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

  it("labels each choice with how many it shows", () => {
    expect(filterLabel("all", CALLS)).toBe("All 4");
    expect(filterLabel("reject", CALLS)).toBe("reject 2");
    expect(filterLabel("terminate", CALLS)).toBe("terminate 0");
  });

  it("says which kind there is none of", () => {
    expect(noneOf("terminate")).toBe("No terminates among these calls.");
  });
});

describe("the note under the calls", () => {
  it("says how many are listed of how many have ended", () => {
    expect(heldNote(500, 1234)).toBe(
      "The latest 500 of 1,234 calls. Older ones are in the record log, where the server writes one."
    );
  });

  it("says nothing while every call is listed", () => {
    expect(heldNote(4, 4)).toBeUndefined();
  });
});
