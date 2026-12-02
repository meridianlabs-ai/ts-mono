import { useSyncExternalStore } from "react";

import { DbStats, fetchEngine, FetchEngineStatus } from "./fetchEngine";

/**
 * The fetch engine's status (background syncing activity + local database
 * stats), read reactively from the engine's own external store — it's
 * high-frequency ephemeral service status, not UI state or fetched server
 * data, so neither zustand nor react-query is involved. Subsystem-private:
 * `syncing` feeds `useLogsSync`'s busy signal; `lastSyncedAt` feeds its
 * error/refreshError split and `useLastSyncedAt`; `dbStats` feeds
 * `useDatabaseStats`.
 */
export const useFetchEngineStatus = (): FetchEngineStatus =>
  useSyncExternalStore(fetchEngine.subscribeStatus, fetchEngine.getStatus);

/** Why this session's fetch of a log's details failed, if it did. `name`
 *  is the log's listed name. */
export const useDetailsFetchError = (
  name: string | undefined
): string | undefined =>
  useSyncExternalStore(fetchEngine.subscribeStatus, () =>
    name === undefined
      ? undefined
      : fetchEngine.fetchState(name)?.details_fetch_error
  );

/** The local log database's row counts (viewer options popover). */
export const useDatabaseStats = (): DbStats => useFetchEngineStatus().dbStats;

/** When the active log dir's listing last synced this session (viewer
 *  options popover's refresh-failure note). */
export const useLastSyncedAt = (): number | undefined =>
  useFetchEngineStatus().lastSyncedAt;
