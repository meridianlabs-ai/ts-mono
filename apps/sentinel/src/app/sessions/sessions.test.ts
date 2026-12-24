import { describe, expect, it } from "vitest";

import { agentSession, evalSession } from "../../test/fixtures";

import {
  heldNote,
  isActive,
  judgingTotal,
  ofSessionNote,
  sessionNumber,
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

describe("the note in the bar", () => {
  it("says how many sessions are listed of how many there have been", () => {
    expect(heldNote(500, 1234)).toBe(
      "The latest 500 of 1,234 sessions. When the list is full, a session that never made a call is dropped first, then the one idle longest."
    );
  });

  it("says how many of a session's rows the server still holds", () => {
    expect(ofSessionNote(1, 18, "call")).toBe(
      "The server still holds 1 of this session's 18 calls. It keeps the latest calls of all sessions together."
    );
    expect(ofSessionNote(2, 3, "sample")).toBe(
      "The server still holds 2 of this session's 3 samples. It keeps the latest samples of all sessions together."
    );
  });

  it("says nothing while every one is listed", () => {
    expect(heldNote(3, 3)).toBeUndefined();
    expect(ofSessionNote(3, 3, "call")).toBeUndefined();
  });
});

describe("a session page's address", () => {
  it.each([
    ["1", 1],
    ["42", 42],
    ["999999999999", 999_999_999_999],
  ])("reads %s as a session's number", (id, number) => {
    expect(sessionNumber(id)).toBe(number);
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
    expect(sessionNumber(id)).toBeNull();
  });

  it("is under the Sessions tab", () => {
    expect(sessionPath(7)).toBe("/sessions/7");
  });
});

describe("an active session", () => {
  it.each([
    [evalSession({ in_progress: 2 }), true],
    [evalSession({ in_progress: 0 }), false],
    [evalSession({ in_progress: null }), false],
    [agentSession({ in_progress: 1 }), true],
    [agentSession({ in_progress: 0 }), false],
  ])("is one with something in progress", (session, active) => {
    expect(isActive(session)).toBe(active);
  });
});
