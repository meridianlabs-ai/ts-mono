import { LogHandle } from "@tsmono/inspect-common";
import { createLogger } from "@tsmono/util";

import { Log, LogPreview } from "../api/types";
import { PreparedLogDetails } from "../utils/type-utils";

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
  fromLogRecord,
  LogRecord,
  SampleSummaryRecord,
  scopePrefix,
  SyncScopeRecord,
} from "./schema";
import type { LogScope, OpenDatabase, SampleSummariesScope } from "./service";

const log = createLogger("MemoryDatabase");

type Table = "logs" | "sample_summaries";

// One write's changes: how to undo them, and which tables to report.
class Commit {
  readonly changed = new Set<Table>();
  private readonly undo: (() => void)[] = [];

  // An undefined value removes the key.
  set<K, V>(
    rows: Map<K, V>,
    key: K,
    value: V | undefined,
    table?: Table
  ): void {
    const before = rows.get(key);
    if (value === undefined) {
      if (!rows.delete(key)) {
        return;
      }
    } else {
      rows.set(key, value);
    }
    this.undo.push(() => {
      if (before === undefined) {
        rows.delete(key);
      } else {
        rows.set(key, before);
      }
    });
    if (table) {
      this.changed.add(table);
    }
  }

  rollback(): void {
    this.undo.reverse().forEach((undo) => undo());
  }
}

const now = (): string => new Date().toISOString();

const compareText = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;

// IndexedDB's key order, which is what a read of the other database
// returns: numbers before strings, then epoch.
const bySampleKey = (a: SampleSummaryRecord, b: SampleSummaryRecord): number =>
  (typeof a.id === "number"
    ? typeof b.id === "number"
      ? a.id - b.id
      : -1
    : typeof b.id === "number"
      ? 1
      : compareText(a.id, b.id)) || a.epoch - b.epoch;

const keyOf = (
  kind: "number" | "string",
  id: string | number,
  epoch: number
): string => `${kind}:${id}:${epoch}`;

// Keeps a number apart from its string form, as a stored key does.
const sampleKey = (id: string | number, epoch: number): string =>
  keyOf(typeof id === "number" ? "number" : "string", id, epoch);

/**
 * The same database as the IndexedDB one, held in this page's memory. Reads
 * return the stored records themselves, not copies: nothing may change a
 * record in place.
 */
export class MemoryDatabase implements OpenDatabase {
  private readonly logs = new Map<string, LogRecord>();
  private readonly summaries = new Map<
    string,
    Map<string, SampleSummaryRecord>
  >();
  private readonly scopes = new Map<string, SyncScopeRecord>();
  private readonly listeners: Record<Table, Set<() => void>> = {
    logs: new Set(),
    sample_summaries: new Set(),
  };
  private nextId = 1;

  close(): void {
    // Nothing is held open.
  }

  onLogRowsChanged(listener: () => void): () => void {
    return this.onTableChanged("logs", listener);
  }

  onSampleSummariesChanged(listener: () => void): () => void {
    return this.onTableChanged("sample_summaries", listener);
  }

  private onTableChanged(table: Table, listener: () => void): () => void {
    this.listeners[table].add(listener);
    return () => this.listeners[table].delete(listener);
  }

  // Applies `change` whole or not at all, then reports the tables it wrote.
  private write(change: (commit: Commit) => void): Promise<void> {
    return new Promise((resolve) => {
      const commit = new Commit();
      try {
        change(commit);
      } catch (error) {
        commit.rollback();
        throw error;
      }
      resolve();
      for (const table of commit.changed) {
        this.listeners[table].forEach((listener) => {
          // The write has happened: a listener's failure is not its failure.
          try {
            listener();
          } catch (error) {
            log.error(`A ${table} change listener failed:`, error);
          }
        });
      }
    });
  }

  // === LOG ROWS ===

  writeLogs(handles: LogHandle[]): Promise<void> {
    return this.write((commit) => this.list(commit, handles));
  }

  private list(commit: Commit, handles: LogHandle[]): void {
    this.putLogs(commit, listedRecords(handles, this.logs, now()));
  }

  private putLogs(commit: Commit, records: LogRecord[]): void {
    for (const record of records) {
      if (record.id !== undefined) {
        commit.set(this.logs, record.file_path, record, "logs");
        continue;
      }
      // As the other database's unique index on the path.
      if (this.logs.has(record.file_path)) {
        throw new Error(`A row for ${record.file_path} is already stored`);
      }
      const stored = { ...record, id: this.nextId++ };
      commit.set(this.logs, record.file_path, stored, "logs");
    }
  }

  private pathsUnder(rows: Map<string, unknown>, dir: string): string[] {
    const prefix = scopePrefix(dir);
    return [...rows.keys()]
      .filter((path) => path.startsWith(prefix))
      .sort(compareText);
  }

  readLogs(scope: LogScope): Promise<Log[] | null> {
    const records = this.pathsUnder(this.logs, scope.prefix).flatMap(
      (path) => this.logs.get(path) ?? []
    );
    return Promise.resolve(records.sort(byListingOrder).map(fromLogRecord));
  }

  readLogRow(filePath: string): Promise<Log | null> {
    const record = this.logs.get(filePath);
    return Promise.resolve(record ? fromLogRecord(record) : null);
  }

  readLogRows(filePaths: string[]): Promise<Record<string, Log>> {
    const result: Record<string, Log> = {};
    for (const filePath of filePaths) {
      const record = this.logs.get(filePath);
      if (record) {
        result[filePath] = fromLogRecord(record);
      }
    }
    return Promise.resolve(result);
  }

  private merge(commit: Commit, patches: Record<string, Partial<Log>>): void {
    this.putLogs(commit, mergedRecords(patches, this.logs, now()));
  }

  // === PREVIEWED TIER ===

  writeLogPreviews(previews: Record<string, LogPreview>): Promise<void> {
    return this.write((commit) => this.merge(commit, previewPatches(previews)));
  }

  // === DETAILED TIER ===

  writeLogDetails(details: Record<string, PreparedLogDetails>): Promise<void> {
    return this.write((commit) => {
      this.merge(commit, detailPatches(details));
      for (const [filePath, prepared] of Object.entries(details)) {
        const records = summaryRecords(filePath, prepared, now());
        commit.set(
          this.summaries,
          filePath,
          records.length > 0
            ? new Map(
                records
                  .sort(bySampleKey)
                  .map((record) => [sampleKey(record.id, record.epoch), record])
              )
            : undefined,
          "sample_summaries"
        );
      }
    });
  }

  readSampleSummaries(
    scope: SampleSummariesScope
  ): Promise<SampleSummaryRecord[]> {
    const files =
      "file" in scope
        ? [scope.file]
        : this.pathsUnder(this.summaries, scope.prefix);
    return Promise.resolve(
      files.flatMap((file) => [...(this.summaries.get(file)?.values() ?? [])])
    );
  }

  hasCompletedSampleSummary(
    filePath: string,
    id: string | number,
    epoch: number
  ): Promise<boolean> {
    const stored = this.summaries.get(filePath);
    // Sample identity compares the string forms of ids, so a number and its
    // text name the same sample.
    return Promise.resolve(
      [keyOf("number", id, epoch), keyOf("string", id, epoch)].some((key) =>
        isCompleted(stored?.get(key))
      )
    );
  }

  // === LIFECYCLE ===

  resetDepth(filePaths: string[]): Promise<void> {
    return this.write((commit) => this.reset(commit, filePaths));
  }

  private reset(commit: Commit, filePaths: string[]): void {
    const time = now();
    for (const filePath of filePaths) {
      const record = this.logs.get(filePath);
      if (record) {
        this.putLogs(commit, [resetRecord(record, time)]);
      }
      commit.set(this.summaries, filePath, undefined, "sample_summaries");
    }
  }

  applyListing(
    scope: LogScope,
    update: { deleted: string[]; invalidated: string[]; listing?: LogHandle[] }
  ): Promise<void> {
    return this.write((commit) => {
      update.deleted.forEach((filePath) => this.clear(commit, filePath));
      this.reset(commit, update.invalidated);
      if (update.listing) {
        this.list(commit, update.listing);
        this.markSynced(commit, scope.prefix);
      }
    });
  }

  clearCacheForFile(filePath: string): Promise<void> {
    return this.write((commit) => this.clear(commit, filePath));
  }

  private clear(commit: Commit, filePath: string): void {
    commit.set(this.logs, filePath, undefined, "logs");
    commit.set(this.summaries, filePath, undefined, "sample_summaries");
  }

  clearAllData(): Promise<void> {
    return this.write((commit) => {
      [...this.logs.keys()].forEach((path) => this.clear(commit, path));
      [...this.summaries.keys()].forEach((path) => this.clear(commit, path));
      [...this.scopes.keys()].forEach((key) =>
        commit.set(this.scopes, key, undefined)
      );
    });
  }

  clearScope(scope: LogScope): Promise<void> {
    return this.write((commit) => {
      const { prefix } = scope;
      this.pathsUnder(this.logs, prefix).forEach((path) =>
        this.clear(commit, path)
      );
      this.pathsUnder(this.summaries, prefix).forEach((path) =>
        this.clear(commit, path)
      );
      this.pathsUnder(this.scopes, prefix).forEach((key) =>
        commit.set(this.scopes, key, undefined)
      );
    });
  }

  // === SYNC SCOPES ===

  touchSyncScope(prefix: string): Promise<void> {
    return this.write((commit) => {
      const key = scopePrefix(prefix);
      commit.set(this.scopes, key, {
        ...this.scopes.get(key),
        prefix: key,
        last_accessed: now(),
      });
    });
  }

  getSyncScope(prefix: string): Promise<SyncScopeRecord | undefined> {
    return Promise.resolve(this.scopes.get(scopePrefix(prefix)));
  }

  markScopeSynced(prefix: string): Promise<void> {
    return this.write((commit) => this.markSynced(commit, prefix));
  }

  private markSynced(commit: Commit, prefix: string): void {
    const key = scopePrefix(prefix);
    const time = now();
    commit.set(this.scopes, key, {
      prefix: key,
      last_accessed: this.scopes.get(key)?.last_accessed ?? time,
      last_synced: time,
    });
  }

  getCacheStats(scope: LogScope): Promise<{
    logFiles: number;
    logSummaries: number;
    logHeaders: number;
    sampleSummaries: number;
  }> {
    const depths = this.pathsUnder(this.logs, scope.prefix).map(
      (path) => this.logs.get(path)?.depth
    );
    const detailed = depths.filter((depth) => depth === "detailed").length;
    return Promise.resolve({
      logFiles: depths.length,
      logSummaries:
        detailed + depths.filter((depth) => depth === "previewed").length,
      logHeaders: detailed,
      sampleSummaries: this.pathsUnder(this.summaries, scope.prefix).reduce(
        (count, path) => count + (this.summaries.get(path)?.size ?? 0),
        0
      ),
    });
  }
}
