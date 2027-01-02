import { LogHandle } from "@tsmono/inspect-common/types";
import { createLogger } from "@tsmono/util";

import { Log, LogDetails } from "../client/api/types";
import { OpenDatabase, scopePrefix, StoredLog } from "../client/database";
import {
  maxDepth,
  PreparedLogDetails,
  prepareLogDetails,
  withListingIdentity,
} from "../client/utils/type-utils";
import { queryClient } from "../state/queryClient";

import {
  logEntryKeyRoot,
  logRowsChanged,
  logRowsReadable,
  storedLogsChanged,
} from "./databaseListings";
import type { ListingChange, LogsContentSink } from "./fetchEngine";
import { removeSamplesListings } from "./samplesListing";

/**
 * The writes of Log entity content: the only callers of the `OpenDatabase`
 * mutators. Lists and open logs read the database and are told of each
 * commit by its change signals (`databaseListings.ts`); nothing here keeps a
 * copy of the rows. Depth is a column on the row; the acquisition tiers
 * exist only in how the write verbs are named after the payloads the engine
 * fetches.
 */

const log = createLogger("logsContent");

export const logKey = (logDir: string, name: string) =>
  [...logEntryKeyRoot, logDir, name] as const;

const newRow = (handle: LogHandle): Log => ({
  ...handle,
  depth: "listed",
});

const patched = (row: Log, patch: Partial<Log>): Log => ({
  ...row,
  ...patch,
  depth: maxDepth(row.depth, patch.depth ?? row.depth),
});

/**
 * The store scopes every read by `file_path.startsWith(scopePrefix(logDir))`,
 * so it can hold a listing only if the listing's names live in `logDir`'s
 * namespace. A server can violate that (e.g. an older view server hands out
 * an aliased local path as log_dir while names are `file://` URIs):
 * persisting such a listing would strand its rows where no scoped read,
 * clear, or seed can reach them. The session holds that listing here
 * instead, by scope prefix, and it stays here for the session.
 *
 * Only the listing is held back: the keyed writes below (previews, details)
 * still persist out-of-namespace rows, which serve exact-path reads but
 * which no listing sync governs and no scoped clear can remove. "Clear Local
 * Database" (`clearAll`) wipes them along with everything else.
 */
const unstoredListings = new Map<string, LogHandle[]>();

const rowsOfListing = async (
  db: OpenDatabase,
  listing: LogHandle[]
): Promise<Log[]> => {
  const stored = await db.readLogRows(listing.map((handle) => handle.name));
  return listing.map((handle) => {
    const row = stored[handle.name];
    return row ? withListingIdentity(row, handle) : newRow(handle);
  });
};

/**
 * The rows of a listing the database does not hold (see `unstoredListings`),
 * in the listing's order, with what the database stores under each name.
 * Undefined for a dir whose listing is stored.
 */
export const readUnstoredListing = async (
  db: OpenDatabase,
  logDir: string
): Promise<Log[] | undefined> => {
  const listing = unstoredListings.get(scopePrefix(logDir));
  return listing && rowsOfListing(db, listing);
};

const applyUnstoredListing = async (
  db: OpenDatabase,
  logDir: string,
  { deleted, invalidated, listing, complete }: ListingChange,
  misnamed: LogHandle | undefined
): Promise<Log[]> => {
  const prefix = scopePrefix(logDir);
  const held = unstoredListings.get(prefix);
  if (held === undefined && misnamed !== undefined) {
    log.warn(
      `Listing names (e.g. ${misnamed.name}) are outside the log dir's namespace (${prefix}); skipping persistence for this scope.`
    );
  }
  // The listing is taken even when the database refuses the cleanup.
  await db
    .applyListing(
      { prefix: logDir },
      { deleted, invalidated, listing: misnamed ? undefined : listing }
    )
    .catch((error: unknown) =>
      log.warn(`Could not apply the listing change under ${logDir}`, error)
    );
  // What the listing names comes first, in its order. The files it does not
  // name stay unless it is the whole dir's listing.
  const gone = new Set(deleted);
  const named = new Set(listing.map((handle) => handle.name));
  const next = [
    ...listing,
    ...(complete
      ? []
      : (held ?? []).filter(
          (handle) => !gone.has(handle.name) && !named.has(handle.name)
        )),
  ];
  unstoredListings.set(prefix, next);
  // No commit tells the lists that the listing itself changed.
  if (!sameListing(held, next)) {
    logRowsChanged();
  }
  return rowsOfListing(db, next);
};

const sameListing = (held: LogHandle[] | undefined, next: LogHandle[]) =>
  held?.length === next.length &&
  held.every(
    (handle, i) =>
      handle.name === next[i]?.name && handle.mtime === next[i].mtime
  );

const applyStoredListing = async (
  db: OpenDatabase,
  logDir: string,
  { deleted, invalidated, listing }: ListingChange
): Promise<Log[]> => {
  const scope = { prefix: logDir };
  await db.applyListing(scope, { deleted, invalidated, listing });
  // Read back after the commit, not inside it: lists wait on that commit.
  const rows = await db.readLogs(scope);
  if (rows === null) {
    throw new Error(`Could not read the logs in ${logDir}`);
  }
  // A poll that changes nothing commits nothing, and is the only thing left
  // to retry a list whose read failed.
  logRowsReadable();
  return rows;
};

/**
 * Apply a listing sync. Deleted files lose their row and sample summaries;
 * invalidated ones keep their identity but drop back to listed depth, their
 * summaries with them; the listing's identity tier is upserted (rows keep
 * depth and content). The database takes all of it in one commit. The dir's
 * rows are then read back and returned.
 */
export const applyListing = async (
  db: OpenDatabase,
  logDir: string,
  change: ListingChange
): Promise<Log[]> => {
  const prefix = scopePrefix(logDir);
  const misnamed = change.listing.find(
    (handle) => !handle.name.startsWith(prefix)
  );
  const unstored = misnamed !== undefined || unstoredListings.has(prefix);
  const rows = unstored
    ? await applyUnstoredListing(db, logDir, change, misnamed)
    : await applyStoredListing(db, logDir, change);
  change.deleted.forEach((name) =>
    queryClient.removeQueries({ queryKey: logKey(logDir, name) })
  );
  return rows;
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

// Ahead of the commit, so an open log does not wait behind a backfill's
// writes. Only into an entry that exists: a backfill must not create one
// per log.
const showFetched = async (
  logDir: string,
  name: string,
  { patch, summaries }: PreparedLogDetails
): Promise<void> => {
  const key = logKey(logDir, name);
  if (!queryClient.getQueryState(key)) {
    return;
  }
  // A read still in flight began before these details and would land over
  // them.
  await queryClient.cancelQueries({ queryKey: key, exact: true });
  queryClient.setQueryData<StoredLog>(key, (shown) => ({
    row: patched(shown?.row ?? newRow({ name }), patch),
    summaries: summaries.map((prepared) => prepared.summary),
  }));
};

/**
 * Details INGESTION: normalize each transport payload into the entity
 * stores — the detailed tier onto the log row, sample summaries into their
 * own store. Persistence is one transaction per call; its commit is what
 * refreshes the samples listings. Resolves to the payloads that could not be
 * ingested or stored (those logs stay at their current depth).
 */
export const writeDetails = async (
  db: OpenDatabase,
  logDir: string,
  details: Record<string, LogDetails>
): Promise<Record<string, Error>> => {
  const { prepared, failures } = prepareBatch(details);
  await Promise.all(
    prepared.map(([name, file]) => showFetched(logDir, name, file))
  );
  try {
    await db.writeLogDetails(Object.fromEntries(prepared));
  } catch (error) {
    // Nothing was stored: open logs go back to what the database holds, and
    // each log reports why it has nothing newer.
    storedLogsChanged();
    const failure = error instanceof Error ? error : new Error(String(error));
    for (const [name] of prepared) {
      failures[name] = failure;
    }
  }
  return failures;
};

export const clearAll = async (
  db: OpenDatabase,
  logDir: string
): Promise<void> => {
  // Nothing stored backs these files once the database is empty; the next
  // sync lists them again.
  const prefix = scopePrefix(logDir);
  if (unstoredListings.has(prefix)) {
    unstoredListings.set(prefix, []);
  }
  // Per-entity keys are a prefix match, not a single collection.
  queryClient.removeQueries({ queryKey: [...logEntryKeyRoot, logDir] });
  removeSamplesListings(logDir);
  // The whole database, not just this scope: the button this backs says
  // "Clear Local Database", and a scoped clear can't reach rows persisted
  // under out-of-namespace names (see `unstoredListings`). It's all a cache —
  // other scopes re-sync on their next listing.
  await db.clearAllData();
};

/**
 * The seam as a fetch-engine sink: the write surface bound to a directory and
 * its database, which each write waits on `open` for. Built at the
 * composition root so the engine stays framework-free (it sees callbacks,
 * not this react-query-backed module).
 */
export const createLogsContentSink = (
  open: () => Promise<OpenDatabase>,
  logDir: string
): LogsContentSink => ({
  applyListing: async (change) => applyListing(await open(), logDir, change),
  writePreviews: async (previews) => (await open()).writeLogPreviews(previews),
  writeDetails: async (details) => writeDetails(await open(), logDir, details),
  clearAll: async () => clearAll(await open(), logDir),
});
