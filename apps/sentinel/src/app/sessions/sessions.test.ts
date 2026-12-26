import { describe, expect, it } from "vitest";

import { agentSession, evalSession } from "../../test/fixtures";

import {
  activity,
  heldTally,
  judgingTotal,
  pageNumber,
  samplesTally,
  sessionPath,
} from "./sessions";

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

describe("the count in the footer", () => {
  it("says how many sessions are listed of how many there have been", () => {
    expect(heldTally(500, 1234)?.text).toBe("Latest 500 of 1,234 sessions");
    expect(heldTally(3, 3)).toBeUndefined();
  });

  it.each([
    ["the runs seen of those to make", 2, {}, "2 of 40 sample runs"],
    [
      "nothing where the runs to make aren't known",
      2,
      { sample_runs: null },
      undefined,
    ],
    [
      "nothing where more were seen than were to be made",
      41,
      { samples_seen: 41 },
      undefined,
    ],
    [
      "the latest of the session's where older ones have made way",
      4,
      { samples_seen: 6 },
      "Latest 4 of this session's 6 samples",
    ],
    [
      "only how many it lists where the server's count may hold a run twice",
      4,
      { samples_seen: 5, recounted: true },
      "4 samples listed",
    ],
    [
      "the same where that count is far past what is listed",
      1,
      { samples_seen: 9, recounted: true },
      "1 sample listed",
    ],
  ])("says %s", (_, held, fields, text) => {
    expect(samplesTally(held, evalSession(fields))?.text).toBe(text);
  });

  it("never says what the server still holds", () => {
    const tally = samplesTally(4, evalSession({ samples_seen: 6 }));
    expect(`${tally?.text} ${tally?.tip}`).not.toMatch(/still holds/);
  });
});

describe("a session page's address", () => {
  it.each([
    ["1", 1],
    ["42", 42],
    ["999999999999", 999_999_999_999],
  ])("reads %s as a session's number", (id, number) => {
    expect(pageNumber(id)).toBe(number);
  });

  it.each([
    undefined,
    "",
    "0",
    "07",
    "-1",
    "1.5",
    "1e3",
    "abc",
    "1234567890123",
  ])("reads %s as no session's number", (id) => {
    expect(pageNumber(id)).toBeNull();
  });

  it("is under the Sessions tab", () => {
    expect(sessionPath(7)).toBe("/sessions/7");
  });
});

describe("an active session", () => {
  it.each([
    [evalSession({ in_progress: 2 }), "active"],
    [evalSession({ in_progress: 0 }), "idle"],
    [agentSession({ in_progress: 1 }), "active"],
    [agentSession({ in_progress: 0 }), "idle"],
  ])("is one with something in progress", (session, state) => {
    expect(activity(session)).toBe(state);
  });
});
