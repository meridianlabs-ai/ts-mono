import { useSyncExternalStore } from "react";

import { useLogDir } from "../app_config";

import { engineFor } from "./engineSession";
import { DbStats, FetchEngineStatus } from "./fetchEngine";

/**
 * The status of `logDir`'s fetch engine (background syncing activity + local
 * database stats), read reactively from the engine's own external store —
 * it's high-frequency ephemeral service status, not UI state or fetched
 * server data, so neither zustand nor react-query is involved.
 * Subsystem-private: `syncing` feeds `useLogsSync`'s busy signal;
 * `lastSyncedAt` feeds its error/refreshError split and `useLastSyncedAt`;
 * `dbStats` feeds `useDatabaseStats`.
 */
export const useFetchEngineStatus = (logDir: string): FetchEngineStatus => {
  const engine = engineFor(logDir);
  return useSyncExternalStore(engine.subscribeStatus, engine.getStatus);
};

/** Why this session's fetch of a log's details failed, if it did. `name`
 *  is the log's listed name. */
export const useDetailsFetchError = (
  logDir: string,
  name: string | undefined
): string | undefined => {
  const engine = engineFor(logDir);
  return useSyncExternalStore(engine.subscribeStatus, () =>
    name === undefined
      ? undefined
      : engine.fetchState(name)?.details_fetch_error
  );
};

/** The local log database's row counts (viewer options popover). */
export const useDatabaseStats = (): DbStats =>
  useFetchEngineStatus(useLogDir()).dbStats;

/** When the log dir's listing last synced this session (viewer options
 *  popover's refresh-failure note). */
export const useLastSyncedAt = (): number | undefined =>
  useFetchEngineStatus(useLogDir()).lastSyncedAt;
