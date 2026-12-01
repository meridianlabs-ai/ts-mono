import { LogHandle } from "@tsmono/inspect-common/types";
import { useAsyncDataFromQuery } from "@tsmono/react/hooks";
import { AsyncData, createLogger } from "@tsmono/util";

import {
  Log,
  LogDetails,
  LogFetchState,
  LogPreview,
} from "../client/api/types";
import { OpenDatabase, scopePrefix } from "../client/database";
import {
  maxDepth,
  PreparedLogDetails,
  prepareLogDetails,
  previewTier,
  withListingIdentity,
} from "../client/utils/type-utils";
import { queryClient } from "../state/queryClient";

import { invalidateDatabaseLogsListings } from "./databaseListings";
import type { LogsContentSink } from "./fetchEngine";
import {
  invalidateSamplesListings,
  pushFileSamples,
  removeSamplesListings,
  toSamplesListingRows,
} from "./samplesListing";

/**
 * The Log entity content backed by IndexedDB — one ordered row collection per
 * directory plus one per-entity key per log — mirrored into the react-query
 * cache so React consumers can subscribe. Depth is a column on the row; the
 * acquisition tiers exist only in how the write verbs below are named after
 * the payloads the engine fetches.
 *
 * The invariant for this module: IndexedDB is never written without the same
 * write landing in the cache. The `write*` / `clear*` / `reset*` seam below
 * are the only callers of the `OpenDatabase` mutators anywhere — each
 * pairs the persistence with its cache update. Cache-only writes (the
 * `set*`/`merge*`/`replace*` primitives) are allowed; the invariant is
 * one-directional (db ⟹ cache).
 */

const log = createLogger("logsContent");

const EMPTY_LOGS: Log[] = [];

export const logsKey = (logDir: string) =>
  ["log_data", "logs", logDir] as const;
export const logKey = (logDir: string, name: string) =>
  ["log_data", "log", logDir, name] as const;

const currentLogs = (logDir: string): Log[] =>
  queryClient.getQueryData<Log[]>(logsKey(logDir)) ?? EMPTY_LOGS;

const newRow = (handle: LogHandle): Log => ({
  ...handle,
  depth: "listed",
  preview_attempts: 0,
  details_attempts: 0,
  details_settled_seq: 0,
});

/**
 * Push a fresh row to a log's per-entity entry WITHOUT creating one: a bulk
 * backfill writing `setQueryData` unconditionally would materialize every
 * row in memory, defeating GC. Unobserved / evicted keys re-seed from
 * IndexedDB via the entry's `queryFn` on next mount.
 */
const pushLog = (logDir: string, row: Log): void => {
  const key = logKey(logDir, row.name);
  if (queryClient.getQueryState(key)) {
    queryClient.setQueryData<Log>(key, row);
  }
};

// ---------------------------------------------------------------------------
// Cache-only primitives. Writing the cache without IndexedDB is allowed (the
// invariant is db ⟹ cache, not the reverse): single-file mode and the
// engine's seed/activate paths carry data that is either transient or
// already persisted.
// ---------------------------------------------------------------------------

/** Replace the collection with `rows` (already-complete Log rows, e.g. read
 *  back from the store) and refresh their observed per-entity entries. */
export const setRows = (logDir: string, rows: Log[]): void => {
  queryClient.setQueryData<Log[]>(logsKey(logDir), rows);
  for (const row of rows) {
    pushLog(logDir, row);
  }
};

/**
 * Activate a listing (cache-only): known files keep their depth/content and
 * take the listing's identity (see `withListingIdentity`); unknown files
 * start at listed depth. Row order follows `handles`.
 */
export const setListing = (logDir: string, handles: LogHandle[]): void => {
  const byName = new Map(currentLogs(logDir).map((row) => [row.name, row]));
  setRows(
    logDir,
    handles.map((handle) => {
      const existing = byName.get(handle.name);
      return existing ? withListingIdentity(existing, handle) : newRow(handle);
    })
  );
};

/** Merge per-file row patches into the collection (appending rows for
 *  unknown files) and refresh observed per-entity entries. Depth ratchets. */
const mergePatches = (
  logDir: string,
  patches: Record<string, Partial<Log>>
): void => {
  const rows = currentLogs(logDir);
  const seen = new Set<string>();
  const next = rows.map((row) => {
    const patch = patches[row.name];
    if (patch === undefined) {
      return row;
    }
    seen.add(row.name);
    return {
      ...row,
      ...patch,
      depth: maxDepth(row.depth, patch.depth ?? row.depth),
    };
  });
  for (const [name, patch] of Object.entries(patches)) {
    if (!seen.has(name)) {
      next.push({ ...newRow({ name }), ...patch });
    }
  }
  queryClient.setQueryData<Log[]>(logsKey(logDir), next);
  for (const row of next) {
    if (row.name in patches) {
      pushLog(logDir, row);
    }
  }
};

/** Upsert `patches` into the collection by name (new names are appended) —
 *  the single-row-safe counterpart to `setRows`' full replace. */
export const mergeRows = (
  logDir: string,
  patches: Record<string, Partial<Log>>
): void => mergePatches(logDir, patches);

export const mergePreviews = (
  logDir: string,
  previews: Record<string, LogPreview>
): void => {
  mergePatches(
    logDir,
    Object.fromEntries(
      Object.entries(previews).map(([name, preview]) => [
        name,
        previewTier(preview),
      ])
    )
  );
};

/**
 * Push retrieval facts into observed per-entity entries only — the listing
 * collection is deliberately NOT rewritten (fetch outcomes stream during
 * backfill and would churn every listing subscriber; rows omit retrieval
 * facts from the UI anyway). The collection's copy of these columns catches
 * up on the next row write.
 */
export const mergeFetchStates = (
  logDir: string,
  states: Record<string, LogFetchState>
): void => {
  let byName: Map<string, Log> | undefined;
  for (const [name, state] of Object.entries(states)) {
    const key = logKey(logDir, name);
    const entry = queryClient.getQueryState<Log | null>(key);
    if (!entry) {
      continue;
    }
    const current =
      entry.data ??
      (byName ??= new Map(
        currentLogs(logDir).map((row) => [row.name, row])
      )).get(name);
    if (current) {
      queryClient.setQueryData<Log>(key, { ...current, ...state });
    }
  }
};

const evictFile = (logDir: string, name: string): void => {
  queryClient.setQueryData<Log[]>(logsKey(logDir), (prev) =>
    (prev ?? EMPTY_LOGS).filter((row) => row.name !== name)
  );
  queryClient.removeQueries({ queryKey: logKey(logDir, name) });
};

const clearCache = (logDir: string): void => {
  queryClient.setQueryData<Log[]>(logsKey(logDir), EMPTY_LOGS);
  // Per-entity keys are a prefix match, not a single collection.
  queryClient.removeQueries({ queryKey: ["log_data", "log", logDir] });
  removeSamplesListings(logDir);
};

// ---------------------------------------------------------------------------
// IndexedDB + cache seam. The only callers of the OpenDatabase mutators.
// Each persists to IndexedDB (when a database is open) and mirrors the same
// write into the cache.
// ---------------------------------------------------------------------------

/**
 * The store scopes every read by `file_path.startsWith(scopePrefix(logDir))`,
 * so persistence requires the listing's names to live in `logDir`'s
 * namespace. A server can violate that (e.g. an older view server hands out
 * an aliased local path as log_dir while names are `file://` URIs) —
 * persisting under such a scope would strand the rows where no scoped read,
 * clear, or seed can reach them, and the empty read-back would blank the
 * just-synced listing. Degrade to cache-only instead.
 *
 * Only listing persistence is gated: the keyed writes below (previews,
 * details, fetch states) still persist out-of-namespace rows, which serve
 * exact-path reads but which no listing sync governs and no scoped clear can
 * remove. "Clear Local Database" (`clearAll`) wipes them along with
 * everything else.
 */
const cacheOnlyScopes = new Set<string>();

/**
 * Whether `logDir`'s listing degraded to cache-only persistence
 * (out-of-namespace names — see `namesInScope`). Session-sticky: once a
 * listing sync detects the degrade, listing reads for the dir serve from
 * the react-query cache instead of the database.
 */
export const isCacheOnlyListingScope = (logDir: string): boolean =>
  cacheOnlyScopes.has(scopePrefix(logDir));

const namesInScope = (logDir: string, handles: LogHandle[]): boolean => {
  const prefix = scopePrefix(logDir);
  const misnamed = handles.find((handle) => !handle.name.startsWith(prefix));
  if (misnamed !== undefined) {
    if (!cacheOnlyScopes.has(prefix)) {
      cacheOnlyScopes.add(prefix);
      log.warn(
        `Listing names (e.g. ${misnamed.name}) are outside the log dir's namespace (${prefix}); skipping persistence for this scope.`
      );
    }
    return false;
  }
  return true;
};

const retrievalFacts = (row: Log): LogFetchState => ({
  preview_fetch_error: row.preview_fetch_error,
  preview_attempts: row.preview_attempts,
  details_fetch_error: row.details_fetch_error,
  details_attempts: row.details_attempts,
  details_settled_seq: row.details_settled_seq,
});

/**
 * Persist the listing identity tier and cache the resulting full row list.
 * The db write is a merge-upsert (rows keep depth/content), so the full list
 * is read back and returned for the caller's continued sync logic.
 *
 * A row the cache already holds keeps its cached content and only takes the
 * listing's identity: keyed writes land in the cache before their
 * transaction commits, so the read-back can predate a details or preview
 * write the cache already has. Retrieval facts still come from the
 * read-back: the collection's copy of them lags further (see
 * `mergeFetchStates`), though the read-back can also predate an in-flight
 * `writeFetchStates`.
 */
export const writeListing = async (
  db: OpenDatabase | null | undefined,
  logDir: string,
  handles: LogHandle[]
): Promise<Log[]> => {
  if (db && namesInScope(logDir, handles)) {
    await db.writeLogs(handles);
    await db.markScopeSynced(logDir);
    const all = await db.readLogs({ prefix: logDir });
    if (all) {
      const held = new Map(currentLogs(logDir).map((row) => [row.name, row]));
      const listed = new Map(handles.map((handle) => [handle.name, handle]));
      const rows = all.map((row) => {
        const cached = held.get(row.name);
        const handle = listed.get(row.name);
        return cached
          ? {
              ...(handle ? withListingIdentity(cached, handle) : cached),
              ...retrievalFacts(row),
            }
          : row;
      });
      setRows(logDir, rows);
      // Invalidate only after the re-read rows land in the cache: a listing
      // refetch scheduled between the write and setRows would run against
      // the pre-write rows and drop the newly written files from its result.
      invalidateDatabaseLogsListings();
      return rows;
    }
    // A failed read-back degrades to the cache-only listing write below.
  }
  setListing(logDir, handles);
  // Cache-backed scopes (the out-of-namespace degrade, db-less sessions)
  // have no db write to fire the listing invalidation, so fire it once the
  // cache write lands — listing queries reading from the cache refetch here.
  invalidateDatabaseLogsListings();
  return currentLogs(logDir);
};

// The keyed merges update the cache first (it's the read path, and the cache
// value equals the write input), then persist to IndexedDB. So a
// fire-and-forget call still reflects in the cache synchronously.

export const writePreviews = async (
  db: OpenDatabase | null | undefined,
  logDir: string,
  previews: Record<string, LogPreview>
): Promise<void> => {
  mergePreviews(logDir, previews);
  if (db) {
    await db.writeLogPreviews(previews);
  }
  // Unconditional (after the db write, so a refetch reads committed rows):
  // cache-backed listings serve the merge above and refetch on the same
  // nudge — a db-less session's preview columns must not stay blank.
  invalidateDatabaseLogsListings();
};

interface PreparedBatch {
  prepared: (readonly [string, PreparedLogDetails])[];
  failures: Record<string, Error>;
}

/**
 * Prepare each payload of a flush batch on its own, so a payload the
 * normalizers let through but derivation still rejects can't keep every
 * unrelated log in the same flush out of the stores.
 */
const prepareBatch = (details: Record<string, LogDetails>): PreparedBatch => {
  const prepared: (readonly [string, PreparedLogDetails])[] = [];
  const failures: Record<string, Error> = {};
  for (const [name, payload] of Object.entries(details)) {
    try {
      prepared.push([name, prepareLogDetails(payload)]);
    } catch (error) {
      log.error(`Skipping details ingestion for ${name}`, error);
      failures[name] =
        error instanceof Error ? error : new Error(String(error));
    }
  }
  return { prepared, failures };
};

/**
 * Details INGESTION: normalize each transport payload into the entity
 * stores — the detailed tier onto the log row, sample summaries into their
 * own store. Cache updates land synchronously; samples rows land BEFORE the
 * row merge (the status flip is what drops a running log's pending-buffer
 * rows, so a render between the two updates must already have the settled
 * rows). Persistence is one transaction per call. The samples sweep is
 * persistence-gated: samples listings read from the database, and in db-less
 * sessions invalidating would clobber the pushes — the only landing spot —
 * with an empty read. Log listings have a cache-backed read path, so their
 * invalidation is unconditional. Resolves to the payloads that could not be
 * ingested (those logs stay at their current depth).
 */
export const writeDetails = async (
  db: OpenDatabase | null | undefined,
  logDir: string,
  details: Record<string, LogDetails>
): Promise<Record<string, Error>> => {
  const { prepared, failures } = prepareBatch(details);
  await Promise.all(
    prepared.map(([name, file]) =>
      pushFileSamples(
        logDir,
        name,
        toSamplesListingRows(name, file.header, file.summaries)
      )
    )
  );
  mergePatches(
    logDir,
    Object.fromEntries(prepared.map(([name, file]) => [name, file.patch]))
  );
  if (db) {
    await db.writeLogDetails(Object.fromEntries(prepared));
    invalidateSamplesListings(logDir);
  }
  invalidateDatabaseLogsListings();
  return failures;
};

export const writeFetchStates = async (
  db: OpenDatabase | null | undefined,
  logDir: string,
  states: Record<string, LogFetchState>
): Promise<void> => {
  mergeFetchStates(logDir, states);
  if (db) {
    await db.writeFetchStates(states);
  }
};

/**
 * mtime invalidation: each row keeps its identity but drops content and
 * retrieval facts back to listed depth; its sample summaries go with it.
 * A row REPLACEMENT, not a patch — `mergePatches`' depth ratchet must not
 * apply to explicit resets.
 */
export const resetDepth = async (
  db: OpenDatabase | null | undefined,
  logDir: string,
  names: string[]
): Promise<void> => {
  const nameSet = new Set(names);
  const next = currentLogs(logDir).map((row) =>
    nameSet.has(row.name)
      ? newRow({
          name: row.name,
          task: row.task,
          task_id: row.task_id,
          mtime: row.mtime,
        })
      : row
  );
  queryClient.setQueryData<Log[]>(logsKey(logDir), next);
  for (const row of next) {
    if (nameSet.has(row.name)) {
      pushLog(logDir, row);
    }
  }
  if (db) {
    await db.resetDepth(names);
  }
  invalidateDatabaseLogsListings();
  invalidateSamplesListings(logDir);
};

export const clearFile = async (
  db: OpenDatabase | null | undefined,
  logDir: string,
  name: string
): Promise<void> => {
  evictFile(logDir, name);
  if (db) {
    await db.clearCacheForFile(name);
  }
  invalidateDatabaseLogsListings();
  // After the rows are gone (db) — or cache-only (db-less), where a refetch
  // correctly reads empty — refresh any samples listing that carried them.
  invalidateSamplesListings(logDir);
};

export const clearAll = async (
  db: OpenDatabase | null | undefined,
  logDir: string
): Promise<void> => {
  clearCache(logDir);
  if (db) {
    // The whole database, not just this scope: the button this backs says
    // "Clear Local Database", and a scoped clear can't reach rows persisted
    // under out-of-namespace names (see namesInScope). It's all a cache —
    // other scopes re-sync on their next listing.
    await db.clearAllData();
  }
  invalidateDatabaseLogsListings();
};

// A warm session coming online must refresh samples listings: a listing
// query mounted before the db opened settled empty (staleTime: Infinity)
// and a no-change boot performs none of the writes that would otherwise
// invalidate it — so /#/samples as the entry route stayed blank. Log
// listings need the same nudge: one mounted before the db opened read
// nothing, and a no-change boot never writes. Both row-seeding sink methods
// (full replace and single-row merge) need this, so it's shared to keep
// them from drifting apart.
const invalidateOnRowSeed = (logDir: string): void => {
  invalidateDatabaseLogsListings();
  invalidateSamplesListings(logDir);
};

/**
 * The seam as a fetch-engine sink: the write surface bound to a directory and
 * its database. Built at the composition root so the engine stays
 * framework-free (it sees callbacks, not this react-query-backed module).
 */
export const createLogsContentSink = (
  db: OpenDatabase | null,
  logDir: string
): LogsContentSink => ({
  replaceRows: (rows) => {
    setRows(logDir, rows);
    invalidateOnRowSeed(logDir);
  },
  mergeRows: (patches) => {
    mergeRows(logDir, patches);
    invalidateOnRowSeed(logDir);
  },
  setListing: (handles) => setListing(logDir, handles),
  mergePreviews: (previews) => mergePreviews(logDir, previews),
  writeListing: (handles) => writeListing(db, logDir, handles),
  writePreviews: (previews) => writePreviews(db, logDir, previews),
  writeDetails: (details) => writeDetails(db, logDir, details),
  mergeFetchStates: (states) => mergeFetchStates(logDir, states),
  writeFetchStates: (states) => writeFetchStates(db, logDir, states),
  resetDepth: (names) => resetDepth(db, logDir, names),
  clearFile: (name) => clearFile(db, logDir, name),
  clearAll: () => clearAll(db, logDir),
});

// ---------------------------------------------------------------------------
// Readers
// ---------------------------------------------------------------------------

/**
 * Non-React snapshot of the rows (for slice / routing call sites). Tolerates
 * an unresolved dir (returns empty) — non-React code can run before a scope
 * is settled; React readers below the loader gate always have one.
 */
export const getLogRows = (logDir: string | undefined): Log[] =>
  logDir === undefined ? EMPTY_LOGS : currentLogs(logDir);

// Callers pass a resolved dir (`useLogDir()`); the loader gate guarantees one
// before any consumer of these mounts.
export const useLogs = (logDir: string): AsyncData<Log[]> =>
  useAsyncDataFromQuery({
    queryKey: logsKey(logDir),
    queryFn: () => currentLogs(logDir),
    staleTime: Infinity,
  });

/**
 * Resolve a log file (which may be a relative name or an absolute path) to the
 * key it is stored under in the per-directory collections — the matching
 * row name, falling back to the file itself when no row is present yet
 * (e.g. single-file mode before the listing is seeded). Both readers and the
 * opened-log writers route through this so the opened log lands on the same key
 * the listing uses.
 */
export const resolveLogKey = (
  logDir: string | undefined,
  logFile: string
): string => {
  const match = getLogRows(logDir).find((row) => row.name.endsWith(logFile));
  return match?.name ?? logFile;
};
