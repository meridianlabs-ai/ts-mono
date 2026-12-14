import { skipToken } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";

import { useAsyncDataFromQuery } from "@tsmono/react/hooks";
import { AsyncData, data as asyncData, loading } from "@tsmono/util";

import { LogHeader } from "../client/api/types";
import { StoredLog } from "../client/database";

import { sessionDatabase } from "./databaseInstance";
import { logKey, useLogs } from "./logsContent";
import { fetchLog } from "./replicationControl";
import { useDetailsFetchError } from "./useFetchEngineStatus";

/**
 * What the database holds for one log: its row and its sample summaries,
 * read together, and read again after each commit that wrote a log row
 * (`storedLogsChanged`). The details sink shows a fetch here ahead of its
 * commit. `key` must be the listed name; idles (`skipToken`, reads as
 * loading) without one.
 */
export const useStoredLog = (
  logDir: string,
  key: string | undefined
): AsyncData<StoredLog> =>
  useAsyncDataFromQuery({
    queryKey: logKey(logDir, key ?? ""),
    queryFn:
      key === undefined
        ? skipToken
        : async () => (await sessionDatabase()).readLog(key),
    staleTime: Infinity,
    // A local read: react-query must not pause it while offline.
    networkMode: "always",
    // default gcTime: eviction is desired — the database re-seeds on remount.
  });

/**
 * One log at detailed depth: its header. `data(undefined)` when no file is
 * given (idle); `error` is a RETRIEVAL failure — the database read failing
 * or this session's fetch of the details failing (eval errors are inside
 * `data`). Mounting is demand: each (dir, file) requests detailed
 * depth from the engine, whose read-through resolves instantly on a cached
 * row and refreshes in the background.
 *
 * `opts.demand` distinguishes WHO is asking (required — every mount states
 * its role): `"active"` declares "someone is looking at this log" — only the
 * selection binding (`useSelectedLogDetail`) uses it. Every other mount
 * (sample-adjacent hooks: summaries, pending-samples, running-sample) just
 * needs the data to exist, so it is passive — ensure-presence only, never
 * forcing a server-cache-bypassing refresh of a cached log.
 */
export const useLogHeader = (
  logDir: string,
  logFile: string | undefined,
  opts: { demand: "active" | "passive" }
): AsyncData<LogHeader | undefined> => {
  const demand = opts.demand;
  const logs = useLogs(logDir);
  // The database stores a log under its listed name; while the listing
  // collection settles, the file itself is the fallback.
  const listed =
    logFile === undefined
      ? undefined
      : logs.data?.find((row) => row.name.endsWith(logFile));
  const key = logFile === undefined ? undefined : (listed?.name ?? logFile);
  const stored = useStoredLog(logDir, key);
  const fetchError = useDetailsFetchError(key);
  // eslint-disable-next-line tsmono/no-raw-use-effect -- baselined at rule introduction; migrate to a named hook or derived state
  useEffect(() => {
    if (logFile !== undefined) {
      // Failures land in the engine's fetch state (surfaced below).
      void fetchLog(logDir, logFile, { passive: demand !== "active" }).catch(
        () => {}
      );
    }
  }, [logDir, logFile, demand]);
  return useMemo<AsyncData<LogHeader | undefined>>(() => {
    if (logFile === undefined) {
      return asyncData(undefined);
    }
    if (logs.error) {
      return { loading: false, error: logs.error };
    }
    if (stored.error) {
      return { loading: false, error: stored.error };
    }
    // Only from the stored log, never the listing's copy of the header: a
    // status must not show before the samples stored with it.
    const header = stored.data?.row?.header;
    if (header !== undefined) {
      return asyncData<LogHeader | undefined>(header);
    }
    // While the log is still being read, a header may yet turn up.
    return fetchError !== undefined && !stored.loading
      ? { loading: false, error: new Error(fetchError) }
      : loading;
  }, [logs.error, stored, logFile, fetchError]);
};
