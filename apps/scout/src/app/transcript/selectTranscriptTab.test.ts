import { describe, expect, it } from "vitest";

import { selectTranscriptTab } from "./TranscriptBody";

describe("selectTranscriptTab", () => {
  it.each([
    { query: "", hasEvents: true, expected: "transcript-events" },
    { query: "", hasEvents: false, expected: "transcript-messages" },
    {
      query: "tab=transcript-info",
      hasEvents: true,
      expected: "transcript-info",
    },
    {
      query: "tab=transcript-events",
      hasEvents: false,
      expected: "transcript-messages",
    },
    { query: "message=m-1", hasEvents: true, expected: "transcript-messages" },
    {
      query: "tab=transcript-events&message=m-1",
      hasEvents: true,
      expected: "transcript-events",
    },
    {
      query: "tab=transcript-info&event=e-1",
      hasEvents: true,
      expected: "transcript-events",
    },
  ])(
    "?$query with events $hasEvents shows $expected",
    ({ query, hasEvents, expected }) => {
      expect(selectTranscriptTab(new URLSearchParams(query), hasEvents)).toBe(
        expected
      );
    }
  );
});
