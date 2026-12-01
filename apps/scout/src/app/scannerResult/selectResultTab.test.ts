import { describe, expect, it } from "vitest";

import { selectResultTab } from "./selectResultTab";

const passed = ["Result", "transcript", "Metadata", "Info", "JSON"];
const failed = ["Error", "Metadata", "Info", "JSON"];

describe("selectResultTab", () => {
  it.each([
    { query: "", item: "a result", tabs: passed, expected: "Result" },
    { query: "", item: "an errored result", tabs: failed, expected: "Error" },
    {
      query: "tab=Metadata",
      item: "an errored result",
      tabs: failed,
      expected: "Metadata",
    },
    {
      query: "tab=Result",
      item: "an errored result",
      tabs: failed,
      expected: "Error",
    },
    {
      query: "tab=transcript",
      item: "an errored result",
      tabs: failed,
      expected: "Error",
    },
    { query: "tab=Input", item: "a result", tabs: passed, expected: "Result" },
    {
      query: "tab=Info&message=m-1",
      item: "a result",
      tabs: passed,
      expected: "Result",
    },
  ])("?$query on $item shows $expected", ({ query, tabs, expected }) => {
    expect(
      selectResultTab(new URLSearchParams(query), tabs, tabs[0] ?? "")
    ).toBe(expected);
  });
});
