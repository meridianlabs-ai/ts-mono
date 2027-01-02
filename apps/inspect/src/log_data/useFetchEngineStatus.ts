import { useSyncExternalStore } from "react";

import { peekEngine, subscribeEngineStatus } from "./engineSession";
import { DbStats, FetchEngineStatus, kIdleEngineStatus } from "./fetchEngine";

/**
 * The status of the log dir's fetch engine (background syncing activity + local
 * database stats), read reactively from the engine's own external store —
 * it's high-frequency ephemeral service status, not UI state or fetched
 * server data, so neither zustand nor react-query is involved.
 * Subsystem-private: `syncing` feeds `useLogsSync`'s busy signal;
 * `lastSyncedAt` feeds its error/refreshError split and `useLastSyncedAt`;
 * `dbStats` feeds `useDatabaseStats`.
 */
export const useFetchEngineStatus = (): FetchEngineStatus =>
  useSyncExternalStore(
    subscribeEngineStatus,
    () => peekEngine()?.getStatus() ?? kIdleEngineStatus
  );

/** Why this session's fetch of a log's details failed, if it did. `name`
 *  is the log's listed name. */
export const useDetailsFetchError = (
  name: string | undefined
): string | undefined =>
  useSyncExternalStore(subscribeEngineStatus, () =>
    name === undefined
      ? undefined
      : peekEngine()?.fetchState(name)?.details_fetch_error
  );

/** The local log database's row counts (viewer options popover). */
export const useDatabaseStats = (): DbStats => useFetchEngineStatus().dbStats;

/** When the log dir's listing last synced this session (viewer options
 *  popover's refresh-failure note). */
export const useLastSyncedAt = (): number | undefined =>
  useFetchEngineStatus().lastSyncedAt;
