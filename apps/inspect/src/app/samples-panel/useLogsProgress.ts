import { useAsyncDataFromQuery } from "@tsmono/react/hooks";
import { AsyncData } from "@tsmono/util";

import {
  databaseLogsListingKeyRoot,
  readLogsProgress,
  type LogProgress,
} from "../../log_data";

/**
 * The logs of `logDir` as the samples page reads them (see
 * `readLogsProgress`). Keyed under the listing root so the listing's change
 * listener refreshes it.
 */
export const useLogsProgress = (logDir: string): AsyncData<LogProgress[]> =>
  useAsyncDataFromQuery({
    queryKey: [...databaseLogsListingKeyRoot, "progress", logDir],
    queryFn: () => readLogsProgress(logDir),
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
