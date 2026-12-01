import { describe, expect, it, vi } from "vitest";

import { activities, visibleActivities } from "./activities";

vi.hoisted(() => vi.stubGlobal("__SCOUT_RUN_SCAN__", true));

describe("visibleActivities", () => {
  it("hides backend-dependent activities in static bundles", () => {
    expect(visibleActivities(true).map((a) => a.id)).toEqual([
      "transcripts",
      "scans",
    ]);
  });

  it("shows the full activity list outside static bundles", () => {
    expect(visibleActivities(false)).toEqual(activities);
    expect(visibleActivities(false).map((a) => a.id)).toEqual(
      expect.arrayContaining(["project", "validation"])
    );
  });
});
