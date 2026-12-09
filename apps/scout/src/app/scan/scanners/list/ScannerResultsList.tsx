import { ColumnTable } from "arquero";
import clsx from "clsx";
import { FC, ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";

import { LoadingBar, NoContentsPanel } from "@tsmono/react/components";
import {
  useElementHeight,
  useEventListener,
  useMirrorToStore,
  useRevealSelection,
} from "@tsmono/react/hooks";
import { openRouteInNewTab } from "@tsmono/react/routing";
import { VirtualList } from "@tsmono/react/virtual";
import type { VirtualListHandle } from "@tsmono/react/virtual";
import { isRecord, valueAsString } from "@tsmono/util";

import { useLoggingNavigate } from "../../../../debugging/navigationDebugging";
import { scanResultRoute } from "../../../../router/url";
import { useScanRoute } from "../../../../router/useScanRoute";
import { useStore } from "../../../../state/store";
import { Status } from "../../../../types/api-types";
import { useScanResultSummaries } from "../../../hooks/useScanResultSummaries";
import {
  isResultGroupHeader,
  kDefaultResultsSort,
  withGroupHeaders,
  type ResultGroupHeader,
} from "../../../hooks/useVisibleScannerResults";
import { ScanResultSummary } from "../../../types";
import {
  kFilterAllResults,
  kFilterNegativeResults,
  kFilterPositiveResults,
} from "../results/ScannerResultsFilter";

import { ScannerResultsGroup } from "./ScannerResultsGroup";
import { ScannerResultsHeader } from "./ScannerResultsHeader";
import styles from "./ScannerResultsList.module.css";
import { ScannerResultsRow, scanResultSearchText } from "./ScannerResultsRow";

export interface GridDescriptor {
  gridStyle: Record<string, string>;
  columns: string[];
}

interface ScannerResultsListProps {
  id: string;
  columnTable?: ColumnTable;
  /** The results to show, from `visibleScannerResults` (so in group order). */
  visibleResults: ScanResultSummary[];
  selectedScan: Status;
}
export const ScannerResultsList: FC<ScannerResultsListProps> = ({
  id,
  columnTable,
  visibleResults: filteredSummaries,
  selectedScan,
}) => {
  // Url data
  const navigate = useLoggingNavigate("ScannerResultsList");
  const [searchParams] = useSearchParams();
  const { scansDir, scanPath } = useScanRoute();

  // Data
  const { data: scannerSummaries, isLoading } =
    useScanResultSummaries(columnTable);

  // Options / State
  const selectedScanResult = useStore((state) => state.selectedScanResult);
  const selectedFilter = useStore((state) => state.selectedFilter);
  const groupResultsBy = useStore((state) => state.groupResultsBy);
  const scansSearchText = useStore((state) => state.scansSearchText);

  // Setters
  const setSelectedScanResult = useStore(
    (state) => state.setSelectedScanResult
  );
  const setSelectedFilter = useStore((state) => state.setSelectedFilter);

  // Sorting
  const sortResults = useStore((state) => state.sortResults);
  const setSortResults = useStore((state) => state.setSortResults);

  useMirrorToStore(
    selectedFilter === undefined && selectedScan.complete === false
      ? kFilterAllResults
      : undefined,
    setSelectedFilter
  );

  // Sync the default to the store so the column header shows the sort indicator.
  useMirrorToStore(
    !sortResults && scannerSummaries.length > 0
      ? kDefaultResultsSort
      : undefined,
    setSortResults
  );

  // Compute the optimal column layout based on the current data
  const gridDescriptor = useMemo(() => {
    const descriptor = optimalColumnLayout(filteredSummaries);
    return descriptor;
  }, [filteredSummaries]);

  const rows = withGroupHeaders(filteredSummaries, groupResultsBy);

  const currentIndex = useMemo(() => {
    if (selectedScanResult) {
      return filteredSummaries.findIndex(
        (s) => s.identifier === selectedScanResult
      );
    }
    return -1;
  }, [selectedScanResult, filteredSummaries]);

  const handleNext = useCallback(() => {
    if (currentIndex >= 0 && currentIndex < filteredSummaries.length - 1) {
      const nextResult = filteredSummaries[currentIndex + 1];
      if (nextResult?.identifier) {
        setSelectedScanResult(nextResult.identifier);
      }
    }
  }, [currentIndex, filteredSummaries, setSelectedScanResult]);

  const handlePrevious = useCallback(() => {
    if (currentIndex > 0) {
      const previousResult = filteredSummaries[currentIndex - 1];
      if (previousResult?.identifier) {
        setSelectedScanResult(previousResult.identifier);
      }
    }
  }, [currentIndex, filteredSummaries, setSelectedScanResult]);

  const handleEnter = useCallback(
    (newWindow?: boolean) => {
      const selectedResult = filteredSummaries[currentIndex];
      if (!scansDir) {
        return;
      }
      const route = scanResultRoute(
        scansDir,
        scanPath,
        selectedResult?.identifier,
        searchParams
      );
      if (newWindow) {
        openRouteInNewTab(route);
      } else {
        navigate(route);
      }
    },
    [
      currentIndex,
      filteredSummaries,
      navigate,
      scanPath,
      searchParams,
      scansDir,
    ]
  );

  const hasPrevious = currentIndex > 0;
  const hasNext =
    currentIndex >= 0 && currentIndex < filteredSummaries.length - 1;

  // Global keydown handler for keyboard shortcuts
  useEventListener(
    document,
    "keydown",
    (e) => {
      // Don't handle keyboard events if focus is on an input, textarea, or select element
      const activeElement = document.activeElement;
      const isInputFocused =
        activeElement &&
        (activeElement.tagName === "INPUT" ||
          activeElement.tagName === "TEXTAREA" ||
          activeElement.tagName === "SELECT");

      if (!isInputFocused) {
        // Stepping through results hands focus back to the list, so a button
        // clicked earlier doesn't take the next Enter.
        if (
          (e.key === "ArrowUp" || e.key === "ArrowDown") &&
          isButtonOrLink(activeElement)
        ) {
          activeElement.blur();
        }
        // Navigation shortcuts (only when not in an input field)
        if (e.key === "ArrowUp") {
          if (e.metaKey || e.ctrlKey) {
            // Cmd/Ctrl+ArrowUp: Go to first item
            if (
              filteredSummaries.length > 0 &&
              filteredSummaries[0]?.identifier
            ) {
              e.preventDefault();
              setSelectedScanResult(filteredSummaries[0].identifier);
            }
          } else if (hasPrevious) {
            e.preventDefault();
            handlePrevious();
          }
        } else if (e.key === "ArrowDown") {
          if (e.metaKey || e.ctrlKey) {
            // Cmd/Ctrl+ArrowDown: Go to last item
            if (filteredSummaries.length > 0) {
              e.preventDefault();
              const identifier =
                filteredSummaries[filteredSummaries.length - 1]?.identifier;
              if (identifier) {
                setSelectedScanResult(identifier);
              }
            }
          } else if (hasNext) {
            e.preventDefault();
            handleNext();
          }
        } else if (e.key === "Enter") {
          // A focused button or link (a column header's sort) acts on Enter itself.
          if (isButtonOrLink(activeElement)) return;
          e.preventDefault();
          handleEnter(e.metaKey || e.ctrlKey);
        }
      }
    },
    // Use capture phase to catch event before it reaches other handlers
    { capture: true }
  );

  useMirrorToStore(
    selectedScanResult
      ? undefined
      : filteredSummaries[0]?.identifier || undefined,
    setSelectedScanResult
  );

  const renderRow = useCallback(
    (index: number, entry: ScanResultSummary | ResultGroupHeader) => {
      if (isResultGroupHeader(entry)) {
        return (
          <ScannerResultsGroup
            group={entry.label}
            minWidth={gridDescriptor.gridStyle.minWidth}
          />
        );
      }

      return (
        <ScannerResultsRow
          index={index}
          summary={entry}
          gridDescriptor={gridDescriptor}
        />
      );
    },
    [gridDescriptor]
  );

  const itemSearchText = useCallback(
    (entry: ScanResultSummary | ResultGroupHeader) =>
      isResultGroupHeader(entry)
        ? entry.label
        : scanResultSearchText(entry, gridDescriptor),
    [gridDescriptor]
  );

  let noContentMessage: string | undefined = undefined;
  if (!isLoading && scannerSummaries.length === 0) {
    noContentMessage = "No scan results are available.";
  } else if (
    !isLoading &&
    filteredSummaries.length === 0 &&
    selectedFilter === kFilterPositiveResults &&
    !scansSearchText
  ) {
    noContentMessage = "No positive scan results were found.";
  } else if (
    !isLoading &&
    filteredSummaries.length === 0 &&
    selectedFilter === kFilterNegativeResults &&
    !scansSearchText
  ) {
    noContentMessage = "No negative scan results were found.";
  } else if (!isLoading && filteredSummaries.length === 0) {
    noContentMessage = "No scan results match the current filter.";
  }

  // An element, not a ref, so the list mounts knowing its scroller.
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const headerHeight = useElementHeight(headerRef);
  // A new sort, grouping, filter or search reveals the selection again.
  const view = JSON.stringify([
    sortResults,
    groupResultsBy,
    selectedFilter,
    scansSearchText,
  ]);

  return (
    <div
      ref={setScroller}
      className={clsx(styles.container)}
      // Find reads this to keep matches out from under the sticky header.
      style={{ scrollPaddingTop: headerHeight }}
    >
      <ScannerResultsHeader ref={headerRef} gridDescriptor={gridDescriptor} />
      <LoadingBar loading={isLoading} />
      {noContentMessage && <NoContentsPanel text={noContentMessage} />}
      {scroller && !isLoading && filteredSummaries.length > 0 && (
        <ResultsVirtualList
          id={id}
          rows={rows}
          selectedId={selectedScanResult}
          view={view}
          scroller={scroller}
          headerHeight={headerHeight}
          renderRow={renderRow}
          itemSearchText={itemSearchText}
        />
      )}
    </div>
  );
};

type ResultsRow = ScanResultSummary | ResultGroupHeader;

const isResult = (row: ResultsRow): row is ScanResultSummary =>
  !isResultGroupHeader(row);

// Mounts with the VirtualList, so each mount (StrictMode's too) reveals again.
const ResultsVirtualList: FC<{
  id: string;
  rows: ResultsRow[];
  selectedId: string | undefined;
  view: string;
  scroller: HTMLDivElement;
  headerHeight: number;
  renderRow: (index: number, row: ResultsRow) => ReactNode;
  itemSearchText: (row: ResultsRow) => string | string[];
}> = ({
  id,
  rows,
  selectedId,
  view,
  scroller,
  headerHeight,
  renderRow,
  itemSearchText,
}) => {
  const listHandle = useRef<VirtualListHandle | null>(null);
  const shown = rows.some(
    (row) => isResult(row) && row.identifier === selectedId
  );
  // A hidden selection shows the first result, keyed on the view so a refresh can't jump.
  const target = shown ? selectedId : rows.find(isResult)?.identifier;
  const revealKey = `${shown ? selectedId : ""}\n${view}`;
  useRevealSelection(
    target && revealKey,
    rows,
    (row) =>
      isResult(row) && row.identifier === target ? revealKey : undefined,
    (index) =>
      listHandle.current?.scrollToIndex(
        // The first result goes to the very top, its group header with it.
        index === rows.findIndex(isResult)
          ? { index: 0, align: "start", behavior: "auto" }
          : { index, align: "auto", behavior: "auto" }
      )
  );
  return (
    <VirtualList<ResultsRow>
      persistenceKey={id}
      // The mount reveal always places the list, so a saved offset would go unused.
      persistScroll={false}
      ref={listHandle}
      scrollRef={scroller}
      embedded
      scrollPaddingStart={headerHeight}
      data={rows}
      renderRow={renderRow}
      itemSearchText={itemSearchText}
      smoothScroll={false}
    />
  );
};

// The Result column's share of a narrow pane before it scrolls sideways.
const kResultMinPx = 200;

const isButtonOrLink = (
  el: Element | null
): el is HTMLButtonElement | HTMLAnchorElement =>
  el instanceof HTMLButtonElement || el instanceof HTMLAnchorElement;

const optimalColumnLayout = (
  scannerSummaries: ScanResultSummary[]
): GridDescriptor => {
  const columns: string[] = [];
  const gridColParts: string[] = [];
  // Shared by the header and every row, so a narrow pane can't size them apart.
  let minWidthPx = kResultMinPx;
  const track = (minPx: number, fr: string) => {
    minWidthPx += minPx;
    gridColParts.push(`minmax(${minPx}px, ${fr})`);
  };

  // The explanation column, if any explanations exist
  columns.push("result");
  gridColParts.push(`minmax(${kResultMinPx}px, 10fr)`);

  // The label column, if any labels exist
  const hasLabel = scannerSummaries.some((s) => !!s.label);
  if (hasLabel) {
    columns.push("label");

    const maxlabelLen = scannerSummaries.reduce((max, s) => {
      return Math.max(max, s.label ? s.label.length : 0);
    }, 0);
    track(Math.min(Math.max(maxlabelLen * 5, 75), 250), "1fr");
  }

  // The value column
  columns.push("value");
  const hasValueObjs = scannerSummaries.some((s) => s.valueType === "object");
  if (hasValueObjs) {
    const obj = scannerSummaries[0]?.value;
    if (isRecord(obj)) {
      // measure the length of the longest key
      const maxKeyLen = Object.keys(obj).reduce((max, key) => {
        return Math.max(max, key.length);
      }, 0);

      // measure the length of the longest value
      const maxValueLen = Object.values(obj).reduce<number>((max, val) => {
        const valStr =
          val !== undefined && val !== null ? valueAsString(val) : "";
        return Math.max(max, valStr.length);
      }, 0);

      track(
        Math.min(Math.max((maxKeyLen + maxValueLen) * 10, 135), 200),
        "4fr"
      );
    } else {
      gridColParts.push("3fr");
    }
  } else {
    const maxValueLen = scannerSummaries.reduce((max: number, s) => {
      const values = arrayValues(s.value);
      if (values) {
        const len = values.reduce<number>((prev, val) => {
          const valStr =
            val !== undefined && val !== null ? valueAsString(val) : "";
          return Math.max(prev, valStr.length);
        }, 0);
        return Math.max(max, len);
      } else {
        const valStr = s.value !== null ? valueAsString(s.value) : "";
        return Math.max(max, valStr.length);
      }
    }, 0);
    track(Math.min(Math.max(maxValueLen * 4, 50), 300), "1fr");
  }

  const hasValidations = scannerSummaries.some(
    (s) => s.validationResult !== undefined
  );
  if (hasValidations) {
    columns.push("validations");
    track(80, "1fr");
  }

  const hasErrors = scannerSummaries.some((s) => !!s.scanError);
  if (hasErrors) {
    const maxErrorLen = scannerSummaries.reduce((max, s) => {
      return Math.max(max, s.scanError ? s.scanError.length : 0);
    }, 0);

    columns.push("error");
    track(Math.min(Math.max(maxErrorLen * 4, 50), 250), "1fr");
  }

  // Special case - if there is only an id and value column, divide space evenly
  if (columns.length === 2 && columns[0] === "id" && columns[1] === "value") {
    gridColParts[0] = "1fr";
    gridColParts[1] = "1fr";
  }

  return {
    gridStyle: {
      gridTemplateColumns: gridColParts.join(" "),
      display: "grid",
      columnGap: "1rem",
      // Plus the 1rem gaps and the 1rem padding each side.
      minWidth: `calc(${minWidthPx}px + ${columns.length + 1}rem)`,
    },
    columns,
  };
};

/**
 * An array-valued cell, read as untyped entries. No copy: this runs inside
 * optimalColumnLayout's reduce over every summary, which recomputes on each
 * search keystroke.
 */
const arrayValues = (value: unknown): unknown[] | undefined =>
  Array.isArray(value) ? value : undefined;
