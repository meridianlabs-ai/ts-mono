import { describe, expect, it } from "vitest";

import {
  collapseScopes,
  kStandaloneTranscriptScopePrefix,
  resultCollapseKey,
  transcriptCollapseKey,
} from "./collapseScopes";

describe("collapse scopes", () => {
  it("puts every standalone transcript's event list under the cleared prefix", () => {
    const scope = collapseScopes(
      transcriptCollapseKey("/logs", "t1")
    ).transcript;
    expect(scope.startsWith(kStandaloneTranscriptScopePrefix)).toBe(true);
  });

  it("keeps result views and outlines out of it", () => {
    const result = collapseScopes(
      resultCollapseKey("/scans/s1", "r1", "input")
    );
    const standalone = collapseScopes(transcriptCollapseKey("/logs", "t1"));
    expect(result.transcript.startsWith(kStandaloneTranscriptScopePrefix)).toBe(
      false
    );
    expect(
      standalone.outline.startsWith(kStandaloneTranscriptScopePrefix)
    ).toBe(false);
  });
});
