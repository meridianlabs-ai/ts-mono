import type { ColumnTable } from "arquero";

import { useStore } from "../../state/store";
import {
  kFilterAllResults,
  kFilterNegativeResults,
  kFilterPositiveResults,
} from "../scan/scanners/results/ScannerResultsFilter";
import { ScanResultSummary, SortColumn } from "../types";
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
}

// An unfinished scan shows all results, since few may be positive yet.
export const effectiveResultsFilter = (
  selectedFilter: string | undefined,
  scanComplete: boolean | undefined
): string =>
  selectedFilter ??
  (scanComplete === false ? kFilterAllResults : kFilterPositiveResults);

export const visibleScannerResults = (
  summaries: ScanResultSummary[],
  { filter, searchText, sort }: ResultsView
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

  return [...valueFiltered].sort((a, b) => sortByColumns(a, b, sort));
};

/**
 * A scanner's results after the list's filter, search and sort, ungrouped.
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

  return visibleScannerResults(summaries, {
    filter: effectiveResultsFilter(selectedFilter, scanComplete),
    searchText,
    sort: sort ?? kDefaultResultsSort,
  });
};
