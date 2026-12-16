import { LogHandle } from "@tsmono/inspect-common";
import { createLogger } from "@tsmono/util";

import { AppConfig, getAppConfig } from "../app_config";

import { sessionDatabase } from "./databaseInstance";
import { logRowsChanged } from "./databaseListings";
import { FetchEngine } from "./fetchEngine";
import { syncListing } from "./listingSync";
import { createLogsContentSink } from "./logsContent";

const log = createLogger("engineSession");

// One engine per config snapshot, so one per log dir: a dir change replaces
// the whole config (api and dir together), and the old dir's engine is stopped.
interface EngineSession {
  config: AppConfig;
  engine: FetchEngine;
  pendingSync: Promise<LogHandle[]> | null;
  syncQueued: boolean;
}

let session: EngineSession | undefined;

// A single-file session runs no listing sync, so nothing would tell it that
// a stored copy had gone stale: its engine reads no database, and its sink
// writes to one in memory.
const createEngine = ({ api, logDir, singleFileMode }: AppConfig) => {
  sessionDatabase()
    .then((database) => database.touchSyncScope(logDir))
    .catch((error: unknown) => {
      log.error(`Failed to mark ${logDir} as visited:`, error);
    });
  return new FetchEngine({
    api,
    logDir,
    // Each read and write asks for the database, so one after a failed open
    // tries the open again.
    database: singleFileMode
      ? null
      : {
          readLogs: async (scope) => (await sessionDatabase()).readLogs(scope),
          readLogRow: async (name) =>
            (await sessionDatabase()).readLogRow(name),
          getCacheStats: async (scope) =>
            (await sessionDatabase()).getCacheStats(scope),
        },
    sink: createLogsContentSink(sessionDatabase, logDir),
  });
};

const statusListeners = new Set<() => void>();
const notifyStatus = (): void => {
  statusListeners.forEach((listener) => listener());
};

const currentSession = (): EngineSession => {
  const config = getAppConfig();
  if (session?.config !== config) {
    session?.engine.stop();
    const engine = createEngine(config);
    engine.subscribeStatus(notifyStatus);
    session = { config, engine, pendingSync: null, syncQueued: false };
  }
  return session;
};

const sessionFor = (logDir: string): EngineSession => {
  // A caller's config snapshot can predate a dir switch. Its query is keyed
  // under the old dir and is no longer mounted.
  if (getAppConfig().logDir !== logDir) {
    throw new Error(`fetch engine is not active for ${logDir}`);
  }
  return currentSession();
};

/**
 * The engine for the resolved config's `logDir`, made at the first ask. A
 * caller holding a dir the config has left gets an error.
 */
export const engineFor = (logDir: string): FetchEngine =>
  sessionFor(logDir).engine;

/**
 * The resolved config's engine if one has been made, for a component's
 * status reads. A component must not hold an engine across renders: a dir
 * change away and back makes a new one under the same `logDir`. Makes and
 * stops nothing, because it is called inside an engine's own notification.
 */
export const peekEngine = (): FetchEngine | undefined =>
  session !== undefined && session.config === getAppConfig()
    ? session.engine
    : undefined;

/** Subscribe to the status of whichever engine is current. */
export const subscribeEngineStatus = (listener: () => void): (() => void) => {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
};

/**
 * Stop the engine and forget it, so the next ask makes a new one. Test
 * teardown only: the app keeps a dir's engine until the dir changes.
 */
export const releaseEngine = (): void => {
  session?.engine.stop();
  session = undefined;
};

/**
 * Fetch a log's details at user priority. `opts` threads through to
 * `engine.fetch`: `fresh` for callers that know the cached row is stale
 * (e.g. after an edit), `passive` for ensure-presence callers that don't
 * want to declare active interest (see `useLogHeader`'s `demand` option).
 */
export const fetchLog = async (
  logDir: string,
  logFile: string,
  opts?: { fresh?: boolean; passive?: boolean }
): Promise<void> =>
  engineFor(logDir).ensure(logFile, {
    depth: "detailed",
    priority: "user",
    fresh: opts?.fresh,
    demand: opts?.passive ? "passive" : "active",
  });

// One listing sync at a time. A request arriving mid-sync waits it out, then
// runs once more (what prompted it may postdate the in-flight server read);
// further requests share that queued run.
const serializedSyncListing = async (
  current: EngineSession
): Promise<LogHandle[]> => {
  if (current.pendingSync && current.syncQueued) {
    return current.pendingSync;
  }
  if (current.pendingSync) {
    current.syncQueued = true;
    // The in-flight run's failure belongs to its caller; ours still runs.
    await current.pendingSync.catch(() => {});
    current.syncQueued = false;
    return serializedSyncListing(current);
  }
  const promise = syncListing(current.config.api, current.engine);
  current.pendingSync = promise;
  try {
    return await promise;
  } finally {
    current.pendingSync = null;
  }
};

/**
 * Run a listing sync for `logDir`. The queryFn behind `useLogsSync` —
 * listing freshness is driven by its subscribers. No-op in single-file mode.
 */
export const syncLogs = async (logDir: string): Promise<LogHandle[]> => {
  if (getAppConfig().singleFileMode) {
    return [];
  }
  const current = sessionFor(logDir);
  const firstSync = !current.engine.synced();
  let handles: LogHandle[];
  try {
    handles = await serializedSyncListing(current);
  } catch (error) {
    if (getAppConfig() === current.config) {
      throw error;
    }
    // The dir was left while this ran, so nothing waits on it unless the dir
    // is active again: react-query hands this promise to a panel that comes
    // back before it settles. A rejection would be that panel's error.
    return getAppConfig().logDir === logDir ? syncLogs(logDir) : [];
  }
  // A sync that changes nothing commits nothing, and the lists read before
  // it still say their rows are an earlier session's (`LogsOverview.synced`).
  if (firstSync) logRowsChanged();
  return handles;
};
