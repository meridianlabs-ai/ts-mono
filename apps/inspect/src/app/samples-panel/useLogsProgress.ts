import { useAsyncDataFromQuery } from "@tsmono/react/hooks";
import { AsyncData } from "@tsmono/util";

import {
  databaseLogsListingKeyRoot,
  readLogsProgress,
  type LogsProgress,
} from "../../log_data";

/**
 * How far the runs under `dir` have got (see `readLogsProgress`). Keyed
 * under the listing root so the listing's change listener refreshes it.
 */
export const useLogsProgress = (
  logDir: string,
  dir: string,
  showRetriedLogs: boolean
): AsyncData<LogsProgress> =>
  useAsyncDataFromQuery({
    queryKey: [
      ...databaseLogsListingKeyRoot,
      "progress",
      logDir,
      dir,
      showRetriedLogs,
    ],
    queryFn: () => readLogsProgress(logDir, dir, showRetriedLogs),
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
