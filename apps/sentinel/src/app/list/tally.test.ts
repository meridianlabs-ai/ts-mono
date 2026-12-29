import { describe, expect, it } from "vitest";

import { latestOf, latestOfOwn } from "./tally";

describe("the count where the server has had more than it keeps", () => {
  it("says the latest of the total", () => {
    expect(latestOf(500, 1912, "call", "why")).toEqual({
      text: "Latest 500 of 1,912 calls",
      tip: "why",
    });
  });

  it("says how many of a session's own are listed, and why in the tip", () => {
    expect(latestOfOwn(50, 58, "session", "call")).toEqual({
      text: "50 of this session's 58 calls",
      tip: "The server keeps the most recent calls across all sessions, and keeps the ones the sentinel rejected or stopped for longer. Others are in the record log, if the server writes one.",
    });
    expect(latestOfOwn(1, 3, "sample", "call")?.text).toBe(
      "1 of this sample's 3 calls"
    );
  });

  it("says nothing where the server holds them all", () => {
    expect(latestOf(4, 4, "call", "why")).toBeUndefined();
    expect(latestOfOwn(4, 4, "session", "call")).toBeUndefined();
  });
});
