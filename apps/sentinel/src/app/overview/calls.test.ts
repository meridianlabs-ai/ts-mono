import { describe, expect, it } from "vitest";

import { calls } from "../../test/fixtures";
import type { CallsWindow } from "../../types/api-types";

import { callsModel, niceTop, ticks, WINDOWS } from "./calls";

const model = (window: CallsWindow, now: string) =>
  callsModel(calls(window, { now: Date.parse(now) }));

// The plot's width at a 1280px window, and at a 390px phone.
const WIDE = 1130;
const NARROW = 258;

describe("niceTop", () => {
  it.each([
    [0, 1],
    [1, 1.2],
    [7, 8],
    [99, 120],
    [10000, 12000],
    [0.067, 0.08],
  ])("puts the axis top for a peak of %d at %d", (max, top) => {
    expect(niceTop(max)).toBe(top);
  });
});

describe("ticks", () => {
  const labels = (found: { label: string }[]) => found.map((t) => t.label);

  it.each(WINDOWS)(
    "gives the %s window about five labels when wide, and at least three when narrow",
    (window) => {
      // Across a day, so every alignment of the window is tried.
      for (let hour = 0; hour < 24; hour++) {
        const m = model(
          window,
          `2026-06-01T${String(hour).padStart(2, "0")}:07:30Z`
        );
        const wide = ticks(m, WIDE, "UTC");
        const narrow = ticks(m, NARROW, "UTC");
        expect(wide.length).toBeGreaterThanOrEqual(4);
        expect(wide.length).toBeLessThanOrEqual(6);
        expect(narrow.length).toBeGreaterThanOrEqual(3);
        expect(narrow.length).toBeLessThanOrEqual(wide.length);
      }
    }
  );

  it.each([
    ["6h", "2026-06-01T02:00:00Z", ["21:00", "22:30", "Jun 1", "01:30"]],
    ["24h", "2026-06-01T12:00:00Z", ["18:00", "Jun 1", "06:00", "12:00"]],
  ] as const)(
    "dates the midnight label on the %s window",
    (window, now, want) => {
      expect(labels(ticks(model(window, now), WIDE, "UTC"))).toEqual(want);
    }
  );

  it("labels the 1h window by the clock, midnight included", () => {
    expect(
      labels(ticks(model("1h", "2026-06-01T00:20:00Z"), WIDE, "UTC"))
    ).toEqual(["23:30", "23:45", "00:00", "00:15"]);
  });

  it("finds round local times in a zone half an hour off UTC", () => {
    expect(
      labels(ticks(model("6h", "2026-06-01T12:00:00Z"), WIDE, "Asia/Kolkata"))
    ).toEqual(["12:00", "13:30", "15:00", "16:30"]);
  });

  describe("on daylight-saving days in New York", () => {
    const zone = "America/New_York";
    const unique = (found: { ms: number }[]) =>
      new Set(found.map((t) => t.ms)).size === found.length;
    const gaps = (found: { ms: number }[]) =>
      found.slice(1).map((t, i) => (t.ms - (found[i]?.ms ?? 0)) / 60000);

    it("skips the hour the clocks jump over, without repeating a tick", () => {
      // 01:31 EST to 03:31 EDT: 02:00-03:00 never happens.
      const found = ticks(model("1h", "2026-03-08T07:30:00Z"), WIDE, zone);
      expect(unique(found)).toBe(true);
      expect(labels(found)).toEqual(["01:45", "03:00", "03:15", "03:30"]);
      expect(gaps(found)).toEqual([15, 15, 15]);
    });

    it("ticks through the hour the clocks repeat", () => {
      // 01:31 EDT to 01:31 EST: 01:00-02:00 happens twice.
      const found = ticks(model("1h", "2026-11-01T06:30:00Z"), WIDE, zone);
      expect(unique(found)).toBe(true);
      expect(labels(found)).toEqual(["01:45", "01:00", "01:15", "01:30"]);
      expect(gaps(found)).toEqual([15, 15, 15]);
    });

    it.each([
      ["spring", "2026-03-08T20:00:00Z", ["18:00", "Mar 8", "06:00", "12:00"]],
      ["autumn", "2026-11-01T20:00:00Z", ["18:00", "Nov 1", "06:00", "12:00"]],
    ])(
      "keeps the 24h window's ticks on round local hours in %s",
      (_, now, want) => {
        const found = ticks(model("24h", now), WIDE, zone);
        expect(unique(found)).toBe(true);
        expect(labels(found)).toEqual(want);
      }
    );
  });
});
