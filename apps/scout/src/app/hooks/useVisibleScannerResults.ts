import type { ColumnTable } from "arquero";

import type { JsonValue } from "@tsmono/inspect-common/types";
import { basename } from "@tsmono/util";

import { useStore } from "../../state/store";
import {
  kFilterAllResults,
  kFilterNegativeResults,
  kFilterPositiveResults,
} from "../scan/scanners/results/ScannerResultsFilter";
import { ResultGroup, ScanResultSummary, SortColumn } from "../types";
import {
  resultIdentifierStr,
  resultLog,
  sortByColumns,
  stringifyValue,
} from "../utils/results";

import { useScanResultSummaries } from "./useScanResultSummaries";

export const kDefaultResultsSort: SortColumn[] = [
  { column: "Result", direction: "asc" },
];

interface ResultsView {
  filter: string;
  searchText?: string;
  sort: SortColumn[];
  groupBy?: ResultGroup;
}

/** The header row a grouped results list shows above each group. */
export interface ResultGroupHeader {
  type: "group";
  label: string;
}

export const isResultGroupHeader = (
  entry: ResultGroupHeader | ScanResultSummary
): entry is ResultGroupHeader => "type" in entry;

const epochOf = (metadata: Record<string, JsonValue>): number | string => {
  const epoch = metadata["epoch"];
  return typeof epoch === "number" ? epoch : "Unknown";
};

const groupKeyOf = (
  item: ScanResultSummary,
  groupBy: ResultGroup
): string | number =>
  groupBy === "source"
    ? basename(resultLog(item) || "") || "Unknown"
    : groupBy === "label"
      ? item.label || "Unlabeled"
      : groupBy === "epoch"
        ? epochOf(item.transcriptMetadata)
        : groupBy === "model"
          ? item.transcriptModel || "Unknown"
          : resultIdentifierStr(item) || "Unknown";

// Numeric keys (epochs) sort numerically; a group keeps its results' order.
const orderByGroup = (
  results: ScanResultSummary[],
  groupBy: ResultGroup
): ScanResultSummary[] => {
  const groups = new Map<string | number, ScanResultSummary[]>();
  for (const item of results) {
    const key = groupKeyOf(item, groupBy);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  const keys = Array.from(groups.keys()).sort((a, b) =>
    typeof a === "number" && typeof b === "number"
      ? a - b
      : String(a).localeCompare(String(b))
  );
  return keys.flatMap((key) => groups.get(key) ?? []);
};

/**
 * `visibleScannerResults` output with a header above each group. Ungrouped
 * results come back as they are.
 */
export const withGroupHeaders = (
  ordered: ScanResultSummary[],
  groupBy: ResultGroup | undefined
): Array<ResultGroupHeader | ScanResultSummary> => {
  if (!groupBy || groupBy === "none") return ordered;
  const rows: Array<ResultGroupHeader | ScanResultSummary> = [];
  let lastKey: string | number | undefined;
  for (const item of ordered) {
    const key = groupKeyOf(item, groupBy);
    // Object.is, like the Map in orderByGroup, so NaN epochs share one header.
    if (rows.length === 0 || !Object.is(key, lastKey)) {
      rows.push({
        type: "group",
        label: groupBy === "epoch" ? `Epoch ${key}` : String(key),
      });
      lastKey = key;
    }
    rows.push(item);
  }
  return rows;
};

// An unfinished scan shows all results, since few may be positive yet.
export const effectiveResultsFilter = (
  selectedFilter: string | undefined,
  scanComplete: boolean | undefined
): string =>
  selectedFilter ??
  (scanComplete === false ? kFilterAllResults : kFilterPositiveResults);

export const visibleScannerResults = (
  summaries: ScanResultSummary[],
  { filter, searchText, sort, groupBy }: ResultsView
): ScanResultSummary[] => {
  const search = searchText?.toLowerCase();
  const textFiltered = search
    ? summaries.filter((s) =>
        [
          resultIdentifierStr(s),
          resultLog(s),
          s.label,
          s.explanation,
          s.transcriptModel,
          s.scanError,
          stringifyValue(s),
        ]
          .filter(Boolean)
          .join("\n")
          .toLowerCase()
          .includes(search)
      )
    : summaries;

  const valueFiltered =
    filter === kFilterNegativeResults
      ? textFiltered.filter((s) => !s.value)
      : filter === kFilterPositiveResults
        ? textFiltered.filter((s) => !!s.value)
        : textFiltered;

  const sorted = [...valueFiltered].sort((a, b) => sortByColumns(a, b, sort));
  // Keyboard and prev/next step through this, so it follows the list's groups.
  return groupBy && groupBy !== "none" ? orderByGroup(sorted, groupBy) : sorted;
};

/**
 * A scanner's results after the list's filter, search and sort, in the order
 * the list shows them (group by group when grouping is on).
 * Pass no table to skip the work where the list isn't shown.
 */
export const useVisibleScannerResults = (
  columnTable: ColumnTable | undefined,
  scanComplete: boolean | undefined
): ScanResultSummary[] => {
  const { data: summaries } = useScanResultSummaries(columnTable);
  const selectedFilter = useStore((state) => state.selectedFilter);
  const searchText = useStore((state) => state.scansSearchText);
  const sort = useStore((state) => state.sortResults);
  const groupBy = useStore((state) => state.groupResultsBy);

  return visibleScannerResults(summaries, {
    filter: effectiveResultsFilter(selectedFilter, scanComplete),
    searchText,
    sort: sort ?? kDefaultResultsSort,
    groupBy,
  });
};
