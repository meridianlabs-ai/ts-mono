import Dexie from "dexie";

import { LogHandle } from "@tsmono/inspect-common";
import { createLogger } from "@tsmono/util";

import { Log, LogPreview, SampleSummary } from "../api/types";
import { PreparedLogDetails } from "../utils/type-utils";

import { MemoryDatabase } from "./memory";
import {
  byListingOrder,
  detailPatches,
  isCompleted,
  listedRecords,
  mergedRecords,
  previewPatches,
  resetRecord,
  summaryRecords,
} from "./records";
import {
  AppDatabase,
  DB_NAME,
  deleteLegacyDatabases,
  fromLogRecord,
  LogRecord,
  SampleSummaryKey,
  SampleSummaryRecord,
  scopePrefix,
  SyncScopeRecord,
} from "./schema";

const log = createLogger("OpenDatabase");

/** Scope of a sample-summaries read: one log file, or every file under a
 *  path prefix. */
export type SampleSummariesScope = { file: string } | { prefix: string };

/** What the database holds for one log. `row` is null when it holds none. */
export interface StoredLog {
  row: Log | null;
  summaries: SampleSummary[];
}

/** Scope of a log-rows read/clear: every file under a dir. The database is
 *  unified across log dirs, so whole-table reads are never correct — every
 *  listing-level operation names its scope. */
export type LogScope = { prefix: string };

/** IndexedDB distinguishes numeric and string keys, while sample identity
 *  compares their string forms. Probe both equivalent key forms. */
const sampleIdsForLookup = (id: string | number): (string | number)[] => {
  const text = String(id);
  if (typeof id === "number") {
    return Number.isNaN(id) ? [text] : [id, text];
  }
  const numeric = Number(id);
  return !Number.isNaN(numeric) && String(numeric) === id
    ? [id, numeric]
    : [id];
};

const byPath = (records: LogRecord[]): Map<string, LogRecord> =>
  new Map(records.map((record) => [record.file_path, record]));

/**
 * The read/write surface over the (single, per-origin) IndexedDB database.
 * Constructed only with a live connection — obtaining one proves an open
 * succeeded, so consumers holding an `OpenDatabase` never need an "is it
 * open?" check (see #518 for the bug class this shape rules out).
 */
class IndexedDatabase {
  private readonly db: AppDatabase;

  private constructor(db: AppDatabase) {
    this.db = db;
  }

  /** Open the (unified) database and wrap the live connection. */
  static async open(): Promise<IndexedDatabase> {
    if (await AppDatabase.checkVersionMismatch()) {
      log.info("Recreating database due to version mismatch");
      await Dexie.delete(DB_NAME);
    }
    const db = new AppDatabase();
    try {
      await db.open();
      log.debug("Successfully opened database");
      // Pre-unification per-dir databases are dead weight; sweep them in the
      // background, not awaited: a legacy database held open by an older tab
      // would block its delete until that tab closes.
      deleteLegacyDatabases();
      return new IndexedDatabase(db);
    } catch (error) {
      log.error("Failed to open database:", error);
      throw error;
    }
  }

  /**
   * Close the underlying connection. Test teardown only (a same-process
   * `Dexie.delete` blocks on an open connection) — production never closes;
   * a handle is valid for the life of the page.
   */
  close(): void {
    this.db.close();
  }

  /**
   * Call `listener` after each commit that wrote log rows, from this tab or
   * another one on the same origin. Returns the unsubscribe.
   */
  onLogRowsChanged(listener: () => void): () => void {
    return this.onTableChanged(this.db.logs.name, listener);
  }

  /** As `onLogRowsChanged`, for commits that wrote sample summaries. */
  onSampleSummariesChanged(listener: () => void): () => void {
    return this.onTableChanged(this.db.sample_summaries.name, listener);
  }

  private onTableChanged(table: string, listener: () => void): () => void {
    const tableParts = `idb://${DB_NAME}/${table}/`;
    // `all` is Dexie saying it may have missed commits, as after the page
    // returns from the back/forward cache.
    const onMutated = (parts: Record<string, unknown>) => {
      if (
        "all" in parts ||
        Object.keys(parts).some((part) => part.startsWith(tableParts))
      ) {
        listener();
      }
    };
    Dexie.on("storagemutated", onMutated);
    return () => Dexie.on("storagemutated").unsubscribe(onMutated);
  }

  // === LOG ROWS ===

  /**
   * Upsert the listing identity tier: new files get fresh listed-depth rows;
   * known files update identity fields only (depth and content are
   * preserved; see `withListingIdentity`).
   */
  async writeLogs(handles: LogHandle[]): Promise<void> {
    const db = this.db;
    const now = new Date().toISOString();

    log.debug(`Upserting ${handles.length} log rows (identity tier)`);
    await db.transaction("rw", db.logs, async () => {
      const existingRecords = await db.logs
        .where("file_path")
        .anyOf(handles.map((handle) => handle.name))
        .toArray();
      await this.putLogRecords(
        listedRecords(handles, byPath(existingRecords), now)
      );
    });
  }

  // Even an empty put commits as a change to the table, which
  // `onLogRowsChanged` listeners would then refetch for.
  private async putLogRecords(records: LogRecord[]): Promise<void> {
    if (records.length > 0) {
      await this.db.logs.bulkPut(records);
    }
  }

  async readLogs(scope: LogScope): Promise<Log[] | null> {
    try {
      const db = this.db;
      const records = await db.logs
        .where("file_path")
        .startsWith(scopePrefix(scope.prefix))
        .toArray();

      records.sort(byListingOrder);

      log.debug(`Retrieved ${records.length} log rows`);
      return records.map(fromLogRecord);
    } catch (error) {
      log.error("Error retrieving log rows:", error);
      return null;
    }
  }

  async readLogRow(filePath: string): Promise<Log | null> {
    try {
      const db = this.db;
      const record = await db.logs.where("file_path").equals(filePath).first();
      return record ? fromLogRecord(record) : null;
    } catch (error) {
      log.error(`Error retrieving log row for ${filePath}:`, error);
      return null;
    }
  }

  /**
   * A log's row and sample summaries from one transaction, so the summaries
   * are the ones ingested with that row's header.
   */
  async readLog(filePath: string): Promise<StoredLog> {
    const db = this.db;
    return db.transaction("r", db.logs, db.sample_summaries, async () => {
      const record = await db.logs.where("file_path").equals(filePath).first();
      const summaries = await db.sample_summaries
        .where("file_path")
        .equals(filePath)
        .toArray();
      return {
        row: record ? fromLogRecord(record) : null,
        summaries: summaries.map((stored) => stored.summary),
      };
    });
  }

  async readLogRows(filePaths: string[]): Promise<Record<string, Log>> {
    try {
      const db = this.db;
      const records = await db.logs
        .where("file_path")
        .anyOf(filePaths)
        .toArray();
      const result: Record<string, Log> = {};
      for (const record of records) {
        result[record.file_path] = fromLogRecord(record);
      }
      return result;
    } catch (error) {
      log.error("Error retrieving log rows:", error);
      return {};
    }
  }

  /** Merge a set of per-file row patches (see `mergedRecords`). The read and
   *  put share a transaction so a concurrent write to the same rows can't
   *  land in between and be overwritten by the stale read. */
  private async mergeRows(
    patches: Record<string, Partial<Log>>
  ): Promise<void> {
    const db = this.db;
    const now = new Date().toISOString();
    const files = Object.keys(patches);
    await db.transaction("rw", db.logs, async () => {
      const existing = await db.logs.where("file_path").anyOf(files).toArray();
      await this.putLogRecords(mergedRecords(patches, byPath(existing), now));
    });
  }

  // === PREVIEWED TIER ===

  async writeLogPreviews(previews: Record<string, LogPreview>): Promise<void> {
    log.debug(
      `Upserting ${Object.keys(previews).length} log rows (previewed tier)`
    );
    await this.mergeRows(previewPatches(previews));
  }

  // === DETAILED TIER ===

  /**
   * Ingest prepared details payloads (`prepareLogDetails` — the seam
   * normalizes once for both stores): merge the detailed tier into each log
   * row and replace the file's sample summary rows, in one transaction per
   * call so a reader never sees a header whose summary rows are from an
   * older ingestion.
   */
  async writeLogDetails(
    details: Record<string, PreparedLogDetails>
  ): Promise<void> {
    const db = this.db;
    const now = new Date().toISOString();

    const entries = Object.entries(details);
    log.debug(`Ingesting ${entries.length} log details (split)`);
    await db.transaction("rw", db.logs, db.sample_summaries, async () => {
      await this.mergeRows(detailPatches(details));
      const files = entries.map(([filePath]) => filePath);
      await db.sample_summaries.where("file_path").anyOf(files).delete();
      const records = entries.flatMap(([filePath, prepared]) =>
        summaryRecords(filePath, prepared, now)
      );
      // As `putLogRecords`: an empty put would still report a change.
      if (records.length > 0) {
        await db.sample_summaries.bulkPut(records);
      }
    });
  }

  async readSampleSummaries(
    scope: SampleSummariesScope
  ): Promise<SampleSummaryRecord[]> {
    const db = this.db;
    const collection =
      "file" in scope
        ? db.sample_summaries.where("file_path").equals(scope.file)
        : db.sample_summaries
            .where("file_path")
            .startsWith(scopePrefix(scope.prefix));
    return collection.toArray();
  }

  async hasCompletedSampleSummary(
    filePath: string,
    id: string | number,
    epoch: number
  ): Promise<boolean> {
    const db = this.db;
    const keys = sampleIdsForLookup(id).map((sampleId): SampleSummaryKey => [
      filePath,
      sampleId,
      epoch,
    ]);
    const records = await db.sample_summaries.bulkGet(keys);
    return records.some(isCompleted);
  }

  // === LIFECYCLE ===

  /**
   * mtime invalidation: the row keeps its identity but drops content back
   * to listed depth; the file's sample summary rows go with it.
   */
  async resetDepth(filePaths: string[]): Promise<void> {
    const db = this.db;
    const now = new Date().toISOString();
    await db.transaction("rw", db.logs, db.sample_summaries, async () => {
      const records = await db.logs
        .where("file_path")
        .anyOf(filePaths)
        .toArray();
      await this.putLogRecords(
        records.map((record) => resetRecord(record, now))
      );
      await db.sample_summaries.where("file_path").anyOf(filePaths).delete();
    });
  }

  /**
   * A listing sync's writes as one commit, so no reader sees the files it
   * deletes gone before the ones it adds are there. With a `listing`, also
   * marks the scope synced.
   */
  async applyListing(
    scope: LogScope,
    update: { deleted: string[]; invalidated: string[]; listing?: LogHandle[] }
  ): Promise<void> {
    const db = this.db;
    const { deleted, invalidated, listing } = update;
    await db.transaction(
      "rw",
      [db.logs, db.sample_summaries, db.sync_scopes],
      async () => {
        await Promise.all(deleted.map((name) => this.clearCacheForFile(name)));
        if (invalidated.length > 0) {
          await this.resetDepth(invalidated);
        }
        if (listing) {
          await this.writeLogs(listing);
          await this.markScopeSynced(scope.prefix);
        }
      }
    );
  }

  /** Remove a deleted file's row and its sample summaries. */
  async clearCacheForFile(filePath: string): Promise<void> {
    const db = this.db;
    log.debug(`Clearing cache for file: ${filePath}`);

    // One commit: the row's change event must not run ahead of a slow
    // samples delete.
    await db.transaction("rw", [db.logs, db.sample_summaries], () =>
      Promise.all([
        db.logs.where("file_path").equals(filePath).delete(),
        db.sample_summaries.where("file_path").equals(filePath).delete(),
      ])
    );
  }

  /**
   * Wipe every table — the "Clear Local Database" escape hatch. Unlike
   * `clearScope`, this reaches rows persisted under names outside any synced
   * scope's namespace (see `serveFromRowList` in logsContent).
   */
  async clearAllData(): Promise<void> {
    const db = this.db;
    log.debug("Clearing all cached data");
    await db.transaction(
      "rw",
      [db.logs, db.sample_summaries, db.sync_scopes],
      () =>
        Promise.all([
          db.logs.clear(),
          db.sample_summaries.clear(),
          db.sync_scopes.clear(),
        ])
    );
  }

  /**
   * Clear all cached data under a scope: its log rows, their sample
   * summaries, and the scope's sync record. Other scopes' rows are untouched.
   */
  async clearScope(scope: LogScope): Promise<void> {
    const db = this.db;
    const prefix = scopePrefix(scope.prefix);

    log.debug(`Clearing caches under: ${prefix}`);
    // One transaction: a partial failure must not leave rows deleted while a
    // sync record still claims the scope is replicated. The sync_scopes sweep
    // is prefix-based so nested scopes' records go with their rows.
    await db.transaction(
      "rw",
      [db.logs, db.sample_summaries, db.sync_scopes],
      () =>
        Promise.all([
          db.logs.where("file_path").startsWith(prefix).delete(),
          db.sample_summaries.where("file_path").startsWith(prefix).delete(),
          db.sync_scopes.where("prefix").startsWith(prefix).delete(),
        ])
    );
  }

  // === SYNC SCOPES ===
  // Keys are stored in boundary-safe `scopePrefix` form. The get-then-put
  // upserts run in single transactions: the per-origin database is shared
  // across tabs, and an unfenced read-modify-write can overwrite another
  // tab's just-written timestamp.

  /** Record that a scope is active (creating its row on first contact). */
  async touchSyncScope(prefix: string): Promise<void> {
    const db = this.db;
    const key = scopePrefix(prefix);
    const now = new Date().toISOString();
    await db.transaction("rw", db.sync_scopes, async () => {
      const existing = await db.sync_scopes.get(key);
      await db.sync_scopes.put({
        ...existing,
        prefix: key,
        last_accessed: now,
      });
    });
  }

  /** Read a scope's sync record (undefined when never activated). */
  async getSyncScope(prefix: string): Promise<SyncScopeRecord | undefined> {
    const db = this.db;
    return db.sync_scopes.get(scopePrefix(prefix));
  }

  /** Record that a listing sync persisted under a scope. */
  async markScopeSynced(prefix: string): Promise<void> {
    const db = this.db;
    const key = scopePrefix(prefix);
    const now = new Date().toISOString();
    await db.transaction("rw", db.sync_scopes, async () => {
      const existing = await db.sync_scopes.get(key);
      await db.sync_scopes.put({
        prefix: key,
        last_accessed: existing?.last_accessed ?? now,
        last_synced: now,
      });
    });
  }

  /**
   * Get cache statistics for a scope.
   */
  async getCacheStats(scope: LogScope): Promise<{
    logFiles: number;
    logSummaries: number;
    logHeaders: number;
    sampleSummaries: number;
  }> {
    const db = this.db;
    const prefix = scopePrefix(scope.prefix);

    // Index-only counts: this runs throttled but repeatedly during active
    // replication, and a cursor over the range would structured-clone every
    // record (full header included) just to count it.
    const depthCount = (depth: LogRecord["depth"]) =>
      db.logs
        .where("[depth+file_path]")
        .between([depth, prefix], [depth, prefix + "\uffff"])
        .count();
    const [logFiles, previewed, detailed, sampleSummaries] = await Promise.all([
      db.logs.where("file_path").startsWith(prefix).count(),
      depthCount("previewed"),
      depthCount("detailed"),
      db.sample_summaries.where("file_path").startsWith(prefix).count(),
    ]);

    return {
      logFiles,
      logSummaries: previewed + detailed,
      logHeaders: detailed,
      sampleSummaries,
    };
  }
}

/**
 * The read/write surface over a session's database. Every session holds
 * one: IndexedDB where the session replicates a log dir, memory where it
 * must leave nothing behind.
 */
export type OpenDatabase = Pick<IndexedDatabase, keyof IndexedDatabase>;

export const OpenDatabase = {
  open: (): Promise<OpenDatabase> => IndexedDatabase.open(),
  /** A database that lives in this page's memory and is gone with it. */
  openInMemory: (): OpenDatabase => new MemoryDatabase(),
};
