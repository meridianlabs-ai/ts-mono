import { LogHandle } from "@tsmono/inspect-common/types";
import { useAsyncDataFromQuery } from "@tsmono/react/hooks";
import { AsyncData, createLogger } from "@tsmono/util";

import { Log, LogDetails, LogPreview } from "../client/api/types";
import { OpenDatabase, scopePrefix } from "../client/database";
import {
  maxDepth,
  PreparedLogDetails,
  prepareLogDetails,
  previewTier,
  withListingIdentity,
} from "../client/utils/type-utils";
import { queryClient } from "../state/queryClient";

import { currentDatabase } from "./databaseInstance";
import { logRowsChanged, logRowsReadable } from "./databaseListings";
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

// Every write of the row list goes through here. Where the log list is
// served from it, this is the list's change signal; where the list reads
// the database, the commit is (the row list is written before it).
const putLogs = (logDir: string, rows: Log[]): void => {
  const current = currentLogs(logDir);
  if (
    rows.length === current.length &&
    rows.every((row, i) => row === current[i])
  ) {
    return;
  }
  queryClient.setQueryData<Log[]>(logsKey(logDir), rows);
  if (logsListingDatabase(logDir) === null) {
    logRowsChanged();
  }
};

const newRow = (handle: LogHandle): Log => ({
  ...handle,
  depth: "listed",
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
  putLogs(logDir, rows);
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
  putLogs(logDir, next);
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

const evictFile = (logDir: string, name: string): void => {
  putLogs(
    logDir,
    currentLogs(logDir).filter((row) => row.name !== name)
  );
  queryClient.removeQueries({ queryKey: logKey(logDir, name) });
};

const clearCache = (logDir: string): void => {
  putLogs(logDir, EMPTY_LOGS);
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
 * details) still persist out-of-namespace rows, which serve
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

/**
 * Where listing queries for `logDir` read their rows — an explicit,
 * scope-level decision rather than a per-query fallback:
 *
 * - a database handle: the normal dir-mode path; IndexedDB holds the
 *   replicated rows and is the row source.
 * - null: the row list above is the row source. This serves the
 *   out-of-namespace degrade (listing persistence skipped — see
 *   `namesInScope`) and db-less sessions (the database failed to open;
 *   single-file mode renders no log list at all).
 */
export const logsListingDatabase = (logDir: string): OpenDatabase | null =>
  isCacheOnlyListingScope(logDir) ? null : currentDatabase();

const namesInScope = (logDir: string, handles: LogHandle[]): boolean => {
  const prefix = scopePrefix(logDir);
  const misnamed = handles.find((handle) => !handle.name.startsWith(prefix));
  if (misnamed !== undefined) {
    if (!cacheOnlyScopes.has(prefix)) {
      cacheOnlyScopes.add(prefix);
      // The list now reads the row list, which may already hold its rows.
      logRowsChanged();
      log.warn(
        `Listing names (e.g. ${misnamed.name}) are outside the log dir's namespace (${prefix}); skipping persistence for this scope.`
      );
    }
    return false;
  }
  return true;
};

/**
 * Persist the listing identity tier and cache the resulting full row list.
 * The db write is a merge-upsert (rows keep depth/content), so the full list
 * is read back and returned for the caller's continued sync logic.
 *
 * A row the cache already holds keeps its cached content and only takes the
 * listing's identity: keyed writes land in the cache before their
 * transaction commits, so the read-back can predate a details or preview
 * write the cache already has.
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
        if (!cached) {
          return row;
        }
        return handle ? withListingIdentity(cached, handle) : cached;
      });
      setRows(logDir, rows);
      // A poll that changes nothing commits nothing, and is the only
      // thing left to retry a list whose read failed.
      logRowsReadable();
      return rows;
    }
    // A failed read-back degrades to the cache-only listing write below.
  }
  setListing(logDir, handles);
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
 * with an empty read. Resolves to the payloads that could not be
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
  return failures;
};

/**
 * mtime invalidation: each row keeps its identity but drops content back
 * to listed depth; its sample summaries go with it.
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
  putLogs(logDir, next);
  for (const row of next) {
    if (nameSet.has(row.name)) {
      pushLog(logDir, row);
    }
  }
  if (db) {
    await db.resetDepth(names);
  }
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
};

// A warm session coming online must refresh its listings: one mounted
// before the db opened, or whose first read failed, settled empty, and a
// no-change boot performs none of the writes that would otherwise refresh
// it. Both row-seeding sink methods (full replace and single-row merge)
// need this.
const invalidateOnRowSeed = (logDir: string): void => {
  logRowsChanged();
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
