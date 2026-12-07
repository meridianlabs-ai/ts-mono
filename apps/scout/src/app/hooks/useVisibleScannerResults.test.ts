import { describe, expect, it } from "vitest";

import { createScanResultSummary } from "../../test/objectFactories";
import {
  kFilterAllResults,
  kFilterNegativeResults,
  kFilterPositiveResults,
} from "../scan/scanners/results/ScannerResultsFilter";

import {
  effectiveResultsFilter,
  isResultGroupHeader,
  kDefaultResultsSort,
  visibleScannerResults,
  withGroupHeaders,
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

describe("grouped results", () => {
  const labelled = [
    createScanResultSummary({
      identifier: "3",
      transcriptSourceId: "3",
      label: "odd",
    }),
    createScanResultSummary({
      identifier: "2",
      transcriptSourceId: "2",
      label: "even",
    }),
    createScanResultSummary({
      identifier: "1",
      transcriptSourceId: "1",
      label: "odd",
    }),
  ];
  const view = { filter: kFilterAllResults, sort: kDefaultResultsSort };

  it("lists results group by group, in sort order within each group", () => {
    const ordered = visibleScannerResults(labelled, {
      ...view,
      groupBy: "label",
    });
    expect(ordered.map((s) => s.identifier)).toEqual(["2", "1", "3"]);
  });

  it("keeps the plain sort order when grouping is off", () => {
    const ordered = visibleScannerResults(labelled, {
      ...view,
      groupBy: "none",
    });
    expect(ordered.map((s) => s.identifier)).toEqual(["1", "2", "3"]);
  });

  it("puts a header before each group", () => {
    const rows = withGroupHeaders(
      visibleScannerResults(labelled, { ...view, groupBy: "label" }),
      "label"
    );
    expect(
      rows.map((row) =>
        isResultGroupHeader(row) ? `[${row.label}]` : row.identifier
      )
    ).toEqual(["[even]", "2", "[odd]", "1", "3"]);
  });

  it("puts one header over results whose epoch is NaN", () => {
    const epochs = [NaN, NaN, 2].map((epoch, i) =>
      createScanResultSummary({
        identifier: String(i + 1),
        transcriptSourceId: String(i + 1),
        transcriptMetadata: { epoch },
      })
    );
    const rows = withGroupHeaders(
      visibleScannerResults(epochs, { ...view, groupBy: "epoch" }),
      "epoch"
    );
    const labels = rows.filter(isResultGroupHeader).map((row) => row.label);
    expect(labels.sort()).toEqual(["Epoch 2", "Epoch NaN"]);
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
