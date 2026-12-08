import { LogHandle } from "@tsmono/inspect-common";

import { Log, LogPreview } from "../api/types";
import {
  maxDepth,
  PreparedLogDetails,
  previewTier,
  withListingIdentity,
} from "../utils/type-utils";

import {
  LogRecord,
  SampleSummaryKey,
  SampleSummaryRecord,
  toLogRecord,
} from "./schema";

// What each write stores, as a function of what is stored already. Both
// databases (IndexedDB and in-memory) write through these, so they hold the
// same records after the same calls.

type StoredLogs = ReadonlyMap<string, LogRecord>;

const newRecord = (handle: LogHandle, now: string): LogRecord =>
  toLogRecord({ ...handle, depth: "listed" }, undefined, now);

/** The rows a listing rewrites: new files get listed-depth rows, and known
 *  files only the rows whose identity moved (a complete listing names every
 *  file, most of them unchanged, and each row carries its header). */
export const listedRecords = (
  handles: LogHandle[],
  stored: StoredLogs,
  now: string
): LogRecord[] =>
  handles.flatMap<LogRecord>((handle) => {
    const existing = stored.get(handle.name);
    if (!existing) {
      return [newRecord(handle, now)];
    }
    const next = withListingIdentity(existing, handle);
    return next === existing ? [] : [{ ...next, cached_at: now }];
  });

/** Per-file row patches merged over the stored rows, creating listed-depth
 *  rows for unknown files (e.g. single-file mode). Depth ratchets, never
 *  lowers. */
export const mergedRecords = (
  patches: Record<string, Partial<Log>>,
  stored: StoredLogs,
  now: string
): LogRecord[] =>
  Object.entries(patches).map<LogRecord>(([file, patch]) => {
    const current = stored.get(file);
    const base = current ?? newRecord({ name: file }, now);
    return {
      ...base,
      ...patch,
      depth: maxDepth(base.depth, patch.depth ?? base.depth),
      file_path: file,
      id: current?.id,
      cached_at: now,
    };
  });

const mapValues = <T, U>(
  record: Record<string, T>,
  map: (value: T) => U
): Record<string, U> =>
  Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, map(value)])
  );

export const previewPatches = (
  previews: Record<string, LogPreview>
): Record<string, Partial<Log>> => mapValues(previews, previewTier);

export const detailPatches = (
  details: Record<string, PreparedLogDetails>
): Record<string, Partial<Log>> => mapValues(details, ({ patch }) => patch);

/** A row back at listed depth: identity kept, content dropped. */
export const resetRecord = (record: LogRecord, now: string): LogRecord =>
  toLogRecord(
    {
      name: record.file_path,
      task: record.task,
      task_id: record.task_id,
      mtime: record.mtime,
      depth: "listed",
    },
    record.id,
    now
  );

export const summaryRecords = (
  filePath: string,
  { summaries }: PreparedLogDetails,
  now: string
): SampleSummaryRecord[] =>
  summaries.map<SampleSummaryRecord>(({ summary, derived }) => ({
    file_path: filePath,
    id: summary.id,
    epoch: summary.epoch,
    summary,
    derived,
    cached_at: now,
  }));

/** Listing order: newest mtime first, or insertion order where a row has no
 *  mtime. Note: != null (not !==) catches both null and undefined. */
export const byListingOrder = (a: LogRecord, b: LogRecord): number => {
  if (a.mtime != null && b.mtime != null) return b.mtime - a.mtime;
  if (a.id != null && b.id != null) return a.id - b.id;
  return 0;
};

/** Sample identity compares the string forms of ids, while a stored key
 *  keeps a number apart from its string. These are the keys to probe. */
export const sampleKeysForLookup = (
  filePath: string,
  id: string | number,
  epoch: number
): SampleSummaryKey[] => {
  const text = String(id);
  const numeric = Number(id);
  const ids =
    typeof id === "number"
      ? Number.isNaN(id)
        ? [text]
        : [id, text]
      : !Number.isNaN(numeric) && String(numeric) === id
        ? [id, numeric]
        : [id];
  return ids.map((sampleId) => [filePath, sampleId, epoch]);
};

export const isCompleted = (record: SampleSummaryRecord | undefined): boolean =>
  record !== undefined && record.summary.completed !== false;
