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
// the whole config (api and dir together), and the old dir's engine is
// stopped and a new one made. An engine is never pointed at another dir, so
// whatever the old one still has in flight lands under its own dir's names.
interface EngineSession {
  config: AppConfig;
  engine: FetchEngine;
  pendingSync: Promise<LogHandle[]> | null;
  syncQueued: boolean;
}

let session: EngineSession | undefined;

// The composition root: the api, the database and the dir's sink are wired
// here. A single-file session's database is in memory: it runs no listing
// sync, so nothing would tell it that a copy stored by an earlier visit had
// gone stale. With nothing from an earlier visit to read through to, its
// engine gets no database and fetches as it would with none; the sink still
// writes to it.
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

const sessionFor = (logDir: string): EngineSession => {
  const config = getAppConfig();
  // A caller's config snapshot can predate a dir switch. Its query is keyed
  // under the old dir and is no longer mounted.
  if (config.logDir !== logDir) {
    throw new Error(`fetch engine is not active for ${logDir}`);
  }
  if (session?.config !== config) {
    session?.engine.stop();
    session = {
      config,
      engine: createEngine(config),
      pendingSync: null,
      syncQueued: false,
    };
  }
  return session;
};

/**
 * The engine for the resolved config's `logDir`, made at the first ask. A
 * caller holding a dir the config has left gets an error.
 */
export const engineFor = (logDir: string): FetchEngine =>
  sessionFor(logDir).engine;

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

// Serialize a session's listing syncs with a trailing coalesce: a request
// arriving mid-sync waits out the in-flight run, then triggers exactly one
// more (the event prompting it may postdate the in-flight run's server
// read); requests arriving while a trailing run is already queued share the
// in-flight promise. Concurrency policy only — the diff itself is the
// stateless `syncListing`, and scheduling is react-query's (the sync query +
// tick invalidation).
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
  const handles = await serializedSyncListing(current);
  // A sync that changes nothing commits nothing, and the lists read before
  // it still say their rows are an earlier session's (`LogsOverview.synced`).
  if (firstSync) logRowsChanged();
  return handles;
};
