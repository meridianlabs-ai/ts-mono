import { describe, expect, it } from "vitest";

import { createScanResultSummary } from "../../test/objectFactories";
import {
  kFilterAllResults,
  kFilterNegativeResults,
  kFilterPositiveResults,
} from "../scan/scanners/results/ScannerResultsFilter";

import {
  effectiveResultsFilter,
  kDefaultResultsSort,
  visibleScannerResults,
} from "./useVisibleScannerResults";

const result = (id: string, value: boolean, explanation = "") =>
  createScanResultSummary({
    identifier: id,
    transcriptSourceId: id,
    value,
    valueType: "boolean",
    explanation,
  });

// Supplied out of order so the sort has something to do.
const summaries = [
  result("c", true, "needle"),
  result("a", true),
  result("b", false, "needle"),
];

const ids = (filter: string, searchText?: string, sort = kDefaultResultsSort) =>
  visibleScannerResults(summaries, { filter, searchText, sort }).map(
    (s) => s.identifier
  );

describe("visibleScannerResults", () => {
  it.each([
    [kFilterPositiveResults, ["a", "c"]],
    [kFilterNegativeResults, ["b"]],
    [kFilterAllResults, ["a", "b", "c"]],
  ])("keeps the %s in sorted order", (filter, expected) => {
    expect(ids(filter)).toEqual(expected);
  });

  it("applies the search together with the filter", () => {
    expect(ids(kFilterAllResults, "NEEDLE")).toEqual(["b", "c"]);
    expect(ids(kFilterPositiveResults, "needle")).toEqual(["c"]);
  });

  it("follows the chosen sort", () => {
    expect(
      ids(kFilterAllResults, undefined, [
        { column: "Result", direction: "desc" },
      ])
    ).toEqual(["c", "b", "a"]);
  });
});

describe("effectiveResultsFilter", () => {
  it.each([
    [undefined, true, kFilterPositiveResults],
    [undefined, undefined, kFilterPositiveResults],
    [undefined, false, kFilterAllResults],
    [kFilterNegativeResults, false, kFilterNegativeResults],
  ])(
    "uses %s on a scan whose complete flag is %s as %s",
    (selected, complete, expected) => {
      expect(effectiveResultsFilter(selected, complete)).toBe(expected);
    }
  );
});
