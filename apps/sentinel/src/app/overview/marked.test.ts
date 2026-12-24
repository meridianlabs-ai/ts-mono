import { describe, expect, it } from "vitest";

import { heldNote } from "./marked";

describe("what the Decisions and Calls pages say alike", () => {
  it("says how many rows are listed of how many there were", () => {
    expect(heldNote(500, 1234, "call")).toBe(
      "The latest 500 of 1,234 calls. Older ones are in the record log, where the server writes one."
    );
  });

  it("says nothing while every row is listed", () => {
    expect(heldNote(4, 4, "call")).toBeUndefined();
  });
});
