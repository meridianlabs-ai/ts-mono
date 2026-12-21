import { skipToken } from "@tanstack/react-query";

import { useScanRoute } from "../../router/useScanRoute";
import {
  useScanDataframeDetail,
  type ScanDetailState,
} from "../server/useScanDataframeDetail";

import { useSelectedScanner } from "./useSelectedScanner";

export const useSelectedScanResultDetail = (
  scanUuid?: string
): ScanDetailState => {
  const { resolvedScansDir, scanPath } = useScanRoute();
  const scanner = useSelectedScanner();

  return useScanDataframeDetail(
    resolvedScansDir && scanPath && scanner.data && scanUuid
      ? {
          scansDir: resolvedScansDir,
          scanPath,
          scanner: scanner.data,
          uuid: scanUuid,
        }
      : skipToken
  );
};
