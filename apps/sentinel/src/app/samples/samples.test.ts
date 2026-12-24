import { describe, expect, it } from "vitest";

import { heldNote, judgingTotal } from "./samples";

describe("judging time added up", () => {
  it.each([
    [0, "0s"],
    [0.45, "450ms"],
    [12.6, "12s"],
    [59.99, "59s"],
    [60, "1m 0s"],
    [91.4, "1m 31s"],
    [3599.9, "59m 59s"],
    [7_450, "2h 4m"],
  ])("writes %d seconds as %s", (seconds, written) => {
    expect(judgingTotal(seconds)).toBe(written);
  });
});

describe("the note under the rows", () => {
  it("says how many are listed of how many there have been", () => {
    expect(heldNote(500, 1234)).toBe(
      "The latest 500 of 1,234 samples and sessions. When the list is full, the one idle longest is dropped to make room."
    );
  });

  it("says nothing while every one is listed", () => {
    expect(heldNote(3, 3)).toBeUndefined();
  });
});
