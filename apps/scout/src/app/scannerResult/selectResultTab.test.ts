import { describe, expect, it } from "vitest";

import { selectResultTab } from "./selectResultTab";

describe("selectResultTab", () => {
  it.each([
    { query: "", hasError: false, expected: "Result" },
    { query: "", hasError: true, expected: "Error" },
    { query: "tab=Result", hasError: true, expected: "Error" },
    { query: "tab=Error", hasError: false, expected: "Result" },
    { query: "tab=Metadata", hasError: true, expected: "Metadata" },
    { query: "tab=scan-detail-tabs-info", hasError: false, expected: "Result" },
    { query: "tab=Info&message=m-1", hasError: false, expected: "Result" },
  ])(
    "?$query with error $hasError shows $expected",
    ({ query, hasError, expected }) => {
      expect(selectResultTab(new URLSearchParams(query), hasError)).toBe(
        expected
      );
    }
  );
});
