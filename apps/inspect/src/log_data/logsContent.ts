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
import {
  logRowsChanged,
  logRowsReadable,
  sampleRowsChanged,
} from "./databaseListings";
import type { ListingChange, LogsContentSink } from "./fetchEngine";
import {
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
 * write landing in the cache. The `write*` / `apply*` / `clear*` seam below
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
// the database, the commit is.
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
 * (out-of-namespace names — see `serveFromRowList`). Session-sticky: once a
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
 *   `serveFromRowList`) and db-less sessions (the database failed to open;
 *   single-file mode renders no log list at all).
 */
export const logsListingDatabase = (logDir: string): OpenDatabase | null =>
  isCacheOnlyListingScope(logDir) ? null : currentDatabase();

const misnamedHandle = (
  logDir: string,
  handles: LogHandle[]
): LogHandle | undefined => {
  const prefix = scopePrefix(logDir);
  return handles.find((handle) => !handle.name.startsWith(prefix));
};

const serveFromRowList = (logDir: string, misnamed: LogHandle): void => {
  const prefix = scopePrefix(logDir);
  if (!cacheOnlyScopes.has(prefix)) {
    cacheOnlyScopes.add(prefix);
    // The list now reads the row list, which may already hold its rows.
    logRowsChanged();
    log.warn(
      `Listing names (e.g. ${misnamed.name}) are outside the log dir's namespace (${prefix}); skipping persistence for this scope.`
    );
  }
};

// A REPLACEMENT, not a patch: `mergePatches`' depth ratchet must not apply
// to an explicit reset.
const resetRow = (row: Log): Log =>
  newRow({
    name: row.name,
    task: row.task,
    task_id: row.task_id,
    mtime: row.mtime,
  });

// Null when there are no stored rows to take the listing from: no database,
// a failed read-back, or a dir served from the row list (which takes its
// listing even when the database refuses the cleanup).
const commitListing = async (
  db: OpenDatabase | null | undefined,
  logDir: string,
  { deleted, invalidated, listing }: ListingChange,
  misnamed: LogHandle | undefined
): Promise<Log[] | null> => {
  if (!db) {
    return null;
  }
  const scope = { prefix: logDir };
  const fromRowList = misnamed !== undefined || isCacheOnlyListingScope(logDir);
  const commit = db.applyListing(scope, {
    deleted,
    invalidated,
    listing: misnamed ? undefined : listing,
  });
  await (fromRowList
    ? commit.catch((error: unknown) =>
        log.warn(`Could not apply the listing change under ${logDir}`, error)
      )
    : commit);
  if (invalidated.length > 0) {
    // A reset that deletes no stored summaries commits no change to them,
    // yet a file's list can hold rows a failed details write never stored.
    sampleRowsChanged();
  }
  // Read back after the commit, not inside it: lists wait on that commit.
  return fromRowList ? null : db.readLogs(scope);
};

/**
 * Apply a listing sync. Deleted files lose their row and sample summaries;
 * invalidated ones keep their identity but drop back to listed depth, their
 * summaries with them; the listing's identity tier is upserted (rows keep
 * depth and content). The database takes all of it in one commit. The full
 * row list is then read back, cached and returned.
 *
 * A row the cache already holds keeps its cached content and only takes the
 * listing's identity: keyed writes land in the cache before their
 * transaction commits, so the read-back can predate a details or preview
 * write the cache already has.
 */
export const applyListing = async (
  db: OpenDatabase | null | undefined,
  logDir: string,
  change: ListingChange
): Promise<Log[]> => {
  const { deleted, invalidated, listing } = change;
  const misnamed = misnamedHandle(logDir, listing);
  // Stale content goes first, as it always has: whatever is fetched for a
  // changed file while the commit is awaited then merges onto the reset row.
  const stale = new Set(invalidated);
  if (stale.size > 0) {
    setRows(
      logDir,
      currentLogs(logDir).map((row) =>
        stale.has(row.name) ? resetRow(row) : row
      )
    );
  }
  const stored = await commitListing(db, logDir, change, misnamed);

  // Membership changes here, only after the commit and in one write of the
  // row list: nothing reads the deletes without the listing.
  const gone = new Set(deleted);
  const held = currentLogs(logDir).filter((row) => !gone.has(row.name));
  const heldByName = new Map(held.map((row) => [row.name, row]));
  const listed = new Map(listing.map((handle) => [handle.name, handle]));
  const identified = (row: Log): Log => {
    const handle = listed.get(row.name);
    return handle ? withListingIdentity(row, handle) : row;
  };
  // Without stored rows, what the listing names comes first, in its order.
  // The rows it does not name stay unless it is the whole dir's listing.
  const rows = stored
    ? stored.map((row) => identified(heldByName.get(row.name) ?? row))
    : [
        ...listing.map((handle) =>
          identified(heldByName.get(handle.name) ?? newRow(handle))
        ),
        ...(change.complete ? [] : held.filter((row) => !listed.has(row.name))),
      ];
  if (misnamed) {
    serveFromRowList(logDir, misnamed);
  }
  setRows(logDir, rows);
  deleted.forEach((name) =>
    queryClient.removeQueries({ queryKey: logKey(logDir, name) })
  );
  if (stored) {
    // A poll that changes nothing commits nothing, and is the only
    // thing left to retry a list whose read failed.
    logRowsReadable();
  }
  return rows;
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
 * rows). Persistence is one transaction per call; its commit is what
 * refreshes the other samples listings. Resolves to the payloads that could
 * not be ingested (those logs stay at their current depth).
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
  }
  return failures;
};

export const clearAll = async (
  db: OpenDatabase | null | undefined,
  logDir: string
): Promise<void> => {
  clearCache(logDir);
  if (db) {
    // The whole database, not just this scope: the button this backs says
    // "Clear Local Database", and a scoped clear can't reach rows persisted
    // under out-of-namespace names (see serveFromRowList). It's all a cache —
    // other scopes re-sync on their next listing.
    await db.clearAllData();
  }
};

// A warm session coming online must refresh its listings: one mounted
// before the db opened, or whose first read failed, settled empty, and a
// no-change boot performs none of the writes that would otherwise refresh
// it. Both row-seeding sink methods (full replace and single-row merge)
// need this.
const invalidateOnRowSeed = (): void => {
  logRowsChanged();
  sampleRowsChanged();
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
    invalidateOnRowSeed();
  },
  mergeRows: (patches) => {
    mergeRows(logDir, patches);
    invalidateOnRowSeed();
  },
  setListing: (handles) => setListing(logDir, handles),
  mergePreviews: (previews) => mergePreviews(logDir, previews),
  applyListing: (change) => applyListing(db, logDir, change),
  writePreviews: (previews) => writePreviews(db, logDir, previews),
  writeDetails: (details) => writeDetails(db, logDir, details),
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
