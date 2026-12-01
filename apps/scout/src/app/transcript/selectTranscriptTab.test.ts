import { describe, expect, it } from "vitest";

import { selectTranscriptTab } from "./TranscriptBody";

const withEvents = [
  "transcript-events",
  "transcript-messages",
  "transcript-info",
];
const noEvents = [
  "transcript-messages",
  "transcript-metadata",
  "transcript-info",
];

describe("selectTranscriptTab", () => {
  it.each([
    {
      query: "",
      item: "a transcript with events",
      tabs: withEvents,
      expected: "transcript-events",
    },
    {
      query: "",
      item: "a transcript without events",
      tabs: noEvents,
      expected: "transcript-messages",
    },
    {
      query: "tab=transcript-info",
      item: "a transcript with events",
      tabs: withEvents,
      expected: "transcript-info",
    },
    {
      query: "tab=transcript-events",
      item: "a transcript without events",
      tabs: noEvents,
      expected: "transcript-messages",
    },
    {
      query: "tab=transcript-metadata",
      item: "a transcript with events",
      tabs: withEvents,
      expected: "transcript-events",
    },
    {
      query: "tab=&message=m-1",
      item: "a transcript with events",
      tabs: withEvents,
      expected: "transcript-messages",
    },
    {
      query: "message=m-1",
      item: "a transcript with events",
      tabs: withEvents,
      expected: "transcript-messages",
    },
    {
      query: "tab=transcript-events&message=m-1",
      item: "a transcript with events",
      tabs: withEvents,
      expected: "transcript-events",
    },
    {
      query: "tab=transcript-info&event=e-1",
      item: "a transcript with events",
      tabs: withEvents,
      expected: "transcript-events",
    },
  ])("?$query on $item shows $expected", ({ query, tabs, expected }) => {
    expect(
      selectTranscriptTab(new URLSearchParams(query), tabs, tabs[0] ?? "")
    ).toBe(expected);
  });
});
