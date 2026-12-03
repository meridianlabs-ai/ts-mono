import { useMemo } from "react";
import { useSearchParams } from "react-router";

import { useLoggingNavigate } from "../../debugging/navigationDebugging";
import { scanResultRoute } from "../../router/url";
import { useScanRoute } from "../../router/useScanRoute";
import { useScanResultSummaries } from "../hooks/useScanResultSummaries";
import { useSelectedScan } from "../hooks/useSelectedScan";
import { useSelectedScanDataframe } from "../hooks/useSelectedScanDataframe";
import { useVisibleScannerResults } from "../hooks/useVisibleScannerResults";
import { ScanResultSummary } from "../types";

interface ScannerResultPrevNext {
  /** The currently displayed result, also when the list's filter hides it. */
  result?: ScanResultSummary;
  hasPrevious: boolean;
  hasNext: boolean;
  /** Defined only when a previous/next visible result exists. */
  onPrevious?: () => void;
  onNext?: () => void;
}

/**
 * Prev/next navigation between the scan's visible scanner results (the list
 * order of the results table). Feeds the header chevrons (ScannerResultNav),
 * which own the ArrowLeft / ArrowRight binding via `NextPreviousNav`.
 */
export const useScannerResultPrevNext = (): ScannerResultPrevNext => {
  const navigate = useLoggingNavigate("useScannerResultPrevNext");
  const [searchParams] = useSearchParams();
  const { scansDir, scanPath, scanResultUuid } = useScanRoute();

  const { data: columnTable } = useSelectedScanDataframe();
  const { data: selectedScan } = useSelectedScan();
  const { data: summaries } = useScanResultSummaries(columnTable);
  const visibleScannerResults = useVisibleScannerResults(
    columnTable,
    selectedScan?.complete
  );

  const currentIndex = useMemo(
    () =>
      visibleScannerResults.findIndex((s) => s.identifier === scanResultUuid),
    [visibleScannerResults, scanResultUuid]
  );

  const hasPrevious = currentIndex > 0;
  const hasNext =
    currentIndex >= 0 && currentIndex < visibleScannerResults.length - 1;

  const onPrevious = useMemo(() => {
    if (!hasPrevious || !scansDir) {
      return undefined;
    }
    const previousResult = visibleScannerResults[currentIndex - 1];
    return () => {
      navigate(
        scanResultRoute(
          scansDir,
          scanPath,
          previousResult?.identifier,
          searchParams
        )
      );
    };
  }, [
    hasPrevious,
    visibleScannerResults,
    currentIndex,
    scansDir,
    scanPath,
    searchParams,
    navigate,
  ]);

  const onNext = useMemo(() => {
    if (!hasNext || !scansDir) {
      return undefined;
    }
    const nextResult = visibleScannerResults[currentIndex + 1];
    return () => {
      navigate(
        scanResultRoute(
          scansDir,
          scanPath,
          nextResult?.identifier,
          searchParams
        )
      );
    };
  }, [
    hasNext,
    visibleScannerResults,
    currentIndex,
    scansDir,
    scanPath,
    searchParams,
    navigate,
  ]);

  // A result the list's filter hides has no neighbours but still has a label.
  const result =
    currentIndex !== -1
      ? visibleScannerResults[currentIndex]
      : summaries.find((s) => s.identifier === scanResultUuid);

  return { result, hasPrevious, hasNext, onPrevious, onNext };
};
