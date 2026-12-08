import { skipToken } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";

import { useAsyncDataFromQuery } from "@tsmono/react/hooks";
import { AsyncData, data as asyncData, loading } from "@tsmono/util";

import { Log, LogHeader } from "../client/api/types";

import { currentDatabase } from "./databaseInstance";
import { logKey, useLogs } from "./logsContent";
import { fetchLog } from "./replicationControl";
import { useDetailsFetchError } from "./useFetchEngineStatus";

/**
 * One log's entity row as a per-entity, db-backed cache entry. The `queryFn`
 * is the re-seed path only (an evicted/unmounted entry re-reads its
 * IndexedDB row on remount); the sink's guarded pushes own freshness while
 * the entry is observed. `key` must be the resolved row name; idles
 * (`skipToken`, reads as loading) without one.
 */
const useLogRow = (
  logDir: string,
  key: string | undefined
): AsyncData<Log | null> =>
  useAsyncDataFromQuery({
    queryKey: logKey(logDir, key ?? ""),
    // Returns null on a miss — react-query forbids undefined from a queryFn.
    queryFn:
      key === undefined
        ? skipToken
        : async () => {
            const db = currentDatabase();
            return (db ? await db.readLogRow(key) : null) ?? null;
          },
    staleTime: Infinity,
    // A local read: react-query must not pause it while offline.
    networkMode: "always",
    // default gcTime: eviction is desired — IndexedDB re-seeds on remount.
  });

/**
 * One log at detailed depth: its header. `data(undefined)` when no file is
 * given (idle); `error` is a RETRIEVAL failure — the db re-seed read failing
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
  // The queryKey must use the resolved row name so it matches sink pushes;
  // while the listing collection settles, the file itself is the fallback.
  const listed =
    logFile === undefined
      ? undefined
      : logs.data?.find((row) => row.name.endsWith(logFile));
  const key = logFile === undefined ? undefined : (listed?.name ?? logFile);
  const row = useLogRow(logDir, key);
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
    if (row.error) {
      return row;
    }
    // The listing row covers a log whose own entry was evicted and that the
    // database does not hold: not open yet, or in memory and pruned.
    const header = row.data?.header ?? listed?.header;
    if (header !== undefined) {
      return asyncData<LogHeader | undefined>(header);
    }
    // While the row is still being read, a header may yet turn up.
    return fetchError !== undefined && !row.loading
      ? { loading: false, error: new Error(fetchError) }
      : loading;
  }, [logs.error, row, listed, logFile, fetchError]);
};
