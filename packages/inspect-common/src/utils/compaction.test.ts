import { describe, expect, it } from "vitest";

import { testCompactionEvent } from "../testing";

import { compactionError } from "./compaction";

describe("compactionError", () => {
  it("returns the error of a failed compaction", () => {
    const event = testCompactionEvent({
      metadata: { error: "provider failed", model_events: ["m1"] },
    });
    expect(compactionError(event)).toBe("provider failed");
  });

  it("returns undefined for a completed compaction", () => {
    expect(compactionError(testCompactionEvent())).toBeUndefined();
    expect(
      compactionError(testCompactionEvent({ metadata: { model_events: [] } }))
    ).toBeUndefined();
  });
});
