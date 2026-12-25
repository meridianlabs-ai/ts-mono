import { describe, expect, it } from "vitest";

import { heldTally } from "./marked";

describe("what the Decisions and Calls pages say alike", () => {
  it("says how many rows are listed of how many there were", () => {
    expect(heldTally(500, 1234, "call")).toEqual({
      text: "Latest 500 of 1,234 calls",
      tip: "The server keeps only the most recent calls. Older ones are in the record log, where the server writes one.",
    });
  });

  it("says nothing while every row is listed", () => {
    expect(heldTally(4, 4, "call")).toBeUndefined();
  });
});
