import { describe, expect, it } from "vitest";

import { latestOf, latestOfOwn } from "./tally";

describe("the count where the server has had more than it keeps", () => {
  it("says the latest of the total", () => {
    expect(latestOf(500, 1912, "call", "why")).toEqual({
      text: "Latest 500 of 1,912 calls",
      tip: "why",
    });
  });

  it("says the latest of a session's own, and why in the tip", () => {
    expect(latestOfOwn(50, 58, "session", "call")).toEqual({
      text: "Latest 50 of this session's 58 calls",
      tip: "The server keeps only the most recent calls, of all sessions together.",
    });
    expect(latestOfOwn(1, 3, "sample", "call")?.text).toBe(
      "Latest 1 of this sample's 3 calls"
    );
  });

  it("leaves the total out where it isn't exact", () => {
    expect(latestOfOwn(50, 58, "session", "call", false)?.text).toBe(
      "Latest 50 of this session's calls"
    );
  });

  it("says nothing where the server holds them all", () => {
    expect(latestOf(4, 4, "call", "why")).toBeUndefined();
    expect(latestOfOwn(4, 4, "session", "call")).toBeUndefined();
  });
});
