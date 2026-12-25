import { describe, expect, it } from "vitest";

import {
  AGENT_SESSION,
  CALL,
  EVAL_SESSION,
  NO_CALL,
  NO_SESSION,
  refusedCall,
  SAMPLE,
  sampleCall,
} from "../../test/fixtures";

import {
  arrivedFrom,
  callWhere,
  fromOf,
  nowhere,
  sampleWhere,
  sessionWhere,
  tabWhere,
  Where,
} from "./where";

const said = (where: Where): string =>
  where.parts
    .map((part) => (part.to === undefined ? part.label : `[${part.label}]`))
    .join(" › ");

describe("where a page is", () => {
  it("is the tab alone on a tab's own page, and no link", () => {
    expect(tabWhere("/overview")).toEqual({
      tab: "/overview",
      parts: [{ label: "Overview" }],
    });
    expect(tabWhere("/nowhere")).toEqual({ tab: null, parts: [] });
  });

  it.each([
    [
      "an eval's session",
      sessionWhere(EVAL_SESSION),
      "[Sessions] › weather_report",
    ],
    [
      "an agent's session",
      sessionWhere(AGENT_SESSION),
      "[Sessions] › opening:997d1260",
    ],
    ["a session not read yet", sessionWhere(undefined), "[Sessions] › Session"],
    ["a session not held", sessionWhere(NO_SESSION), "[Sessions] › Session"],
    [
      "a sample",
      sampleWhere(SAMPLE),
      "[Sessions] › [weather_report] › Sample 4",
    ],
    [
      "a sample whose session is not held",
      sampleWhere({ ...SAMPLE, session: null }),
      "[Sessions] › Sample 4",
    ],
    ["a sample not read yet", sampleWhere(undefined), "[Sessions] › Sample"],
    [
      "a sample's call",
      callWhere({ ...CALL, call: sampleCall() }, null),
      "[Sessions] › [weather_report] › [Sample 4] › Call",
    ],
    [
      "an agent's call",
      callWhere(CALL, null),
      "[Sessions] › [opening:997d1260] › Call",
    ],
    ["a call opened from Calls", callWhere(CALL, "calls"), "[Calls] › Call"],
    [
      "a call opened from Decisions",
      callWhere(CALL, "decisions"),
      "[Decisions] › Call",
    ],
    [
      "nobody's call",
      callWhere({ ...NO_CALL, call: refusedCall() }, null),
      "[Calls] › Call",
    ],
    ["a call not held", callWhere(NO_CALL, null), "[Calls] › Call"],
    ["an address that is no number", nowhere("sample"), "[Sessions] › Sample"],
  ])(
    "says the trail to %s, every part but the last a link",
    (_, where, trail) => {
      expect(said(where)).toBe(trail);
    }
  );

  it("lights the tab the trail starts at", () => {
    expect(callWhere(CALL, null).tab).toBe("/sessions");
    expect(callWhere(CALL, "calls").tab).toBe("/calls");
    expect(callWhere(CALL, "decisions").tab).toBe("/decisions");
  });
});

describe("how a call's page was arrived at", () => {
  it("is read back from what a list's row passed on", () => {
    expect(fromOf(arrivedFrom("calls").state)).toBe("calls");
    expect(fromOf(arrivedFrom("decisions").state)).toBe("decisions");
  });

  it.each([null, undefined, "calls", {}, { from: "sessions" }, { from: 3 }])(
    "is nothing for %j, as at an address opened afresh",
    (state) => {
      expect(fromOf(state)).toBeNull();
    }
  );
});
