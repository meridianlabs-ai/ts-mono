import { createLogger } from "@tsmono/util";

import { getAppConfig } from "../app_config";
import { OpenDatabase } from "../client/database";

import {
  logRowsChanged,
  onLogLeftCache,
  sampleRowsChanged,
  storedLogsChanged,
} from "./databaseListings";

const log = createLogger("databaseInstance");

let current: OpenDatabase | null = null;
let stopListening: (() => void) | undefined;
let opening: Promise<OpenDatabase> | null = null;

/**
 * Open the app database once and share the handle; concurrent callers
 * coalesce onto the in-flight open, and a failed open clears it so the next
 * acquisition retries. The first acquisition decides where the session's
 * database lives.
 */
export async function acquireDatabase(
  { inMemory }: { inMemory: boolean } = { inMemory: false }
): Promise<OpenDatabase> {
  if (current) {
    return current;
  }
  opening ??= (
    inMemory
      ? Promise.resolve(OpenDatabase.openInMemory())
      : OpenDatabase.open()
  ).then(
    (db) => {
      current = db;
      opening = null;
      const stops = [
        db.onLogRowsChanged(logRowsChanged),
        db.onSampleSummariesChanged(sampleRowsChanged),
        // Every commit that changes a log's sample summaries writes its row.
        db.onLogRowsChanged(storedLogsChanged),
      ];
      if (inMemory) {
        // No listing sync prunes this database, and one page can show many
        // logs in turn (a VS Code panel): keep only the logs the query cache
        // still has an entry for.
        stops.push(
          onLogLeftCache((logFile) => {
            db.clearCacheForFile(logFile).catch((error: unknown) => {
              log.error(`Failed to forget ${logFile}:`, error);
            });
          })
        );
      }
      stopListening = () => stops.forEach((stop) => stop());
      return db;
    },
    (error: unknown) => {
      opening = null;
      throw error;
    }
  );
  return opening;
}

/**
 * The session's database, opened at the first ask: in memory for a
 * single-file session, IndexedDB otherwise. What the engine and every reader
 * below the config gate use.
 */
export const sessionDatabase = async (): Promise<OpenDatabase> =>
  current ?? acquireDatabase({ inMemory: getAppConfig().singleFileMode });

/**
 * Close and forget the shared handle, so the next `acquireDatabase` opens a
 * fresh one. Waits for an open in flight, so that open can't install itself
 * after the release. Test teardown only: the app holds the handle for the
 * life of the page.
 */
export const releaseDatabase = async (): Promise<void> => {
  const db = current ?? (await opening?.catch(() => null));
  stopListening?.();
  stopListening = undefined;
  db?.close();
  current = null;
  opening = null;
};
