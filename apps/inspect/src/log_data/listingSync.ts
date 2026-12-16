import { LogHandle } from "@tsmono/inspect-common";

import { ClientAPI } from "../client/api/types";

import { ListingUpdate } from "./fetchEngine";

/** The engine surface a listing sync drives: the local listing to diff
 *  against, and application of the diff result. */
export interface ListingTarget {
  listing(): Promise<LogHandle[]>;
  /** Whether a listing sync has landed in this session. */
  synced(): boolean;
  applyListing(update: ListingUpdate): Promise<LogHandle[]>;
}

/**
 * Directory discovery: list the log dir, diff it against the engine's known
 * listing (new / changed / deleted), and produce the result into the engine —
 * which owns all fetching, persistence, and prioritization. Stateless: the
 * caller owns serialization (`syncLogs`) and scheduling (react-query). Dir
 * mode only; never runs in single-file sessions.
 */
export const syncListing = async (
  api: ClientAPI,
  engine: ListingTarget
): Promise<LogHandle[]> => {
  const localFiles = await engine.listing();
  const mtime = Math.max(0, ...localFiles.map((file) => file.mtime || 0));

  // A local listing with no mtime data is just a static list — no
  // incremental sync is possible, only a wholesale compare of names.
  const staticList = localFiles.length > 0 && mtime === 0;
  if (staticList) {
    const serverLogs = await api.get_logs(0, 0);
    const localNames = new Set(localFiles.map((file) => file.name));
    // A row can also lack an mtime because a log was opened before the dir
    // was ever listed. The server's mtimes say this is no static list.
    const changed =
      serverLogs.files.length !== localFiles.length ||
      serverLogs.files.some(
        (file) => !localNames.has(file.name) || Boolean(file.mtime)
      );

    if (changed) {
      const serverNames = new Set(serverLogs.files.map((file) => file.name));
      const deleted = localFiles
        .filter((file) => !serverNames.has(file.name))
        .map((file) => file.name);

      // Static manifests have no mtimes, so surviving rows must be treated as
      // changed and absent rows must be cleared from persisted state.
      return engine.applyListing({
        listing: serverLogs.files,
        invalidated: serverLogs.files.map((file) => file.name),
        deleted,
        complete: true,
        persistListing: true,
      });
    }
    // Unchanged: re-activate the current listing (backfilling any gaps).
    return engine.applyListing({
      listing: localFiles,
      invalidated: [],
      deleted: [],
      persistListing: false,
    });
  }

  // A session's first sync asks for the whole listing. The local one was
  // hydrated from the database, and the newest-mtime-and-count token can't
  // see a file moved or renamed while no session was watching.
  const firstSync = !engine.synced();
  const response = await api.get_logs(
    firstSync ? 0 : mtime,
    firstSync ? 0 : localFiles.length
  );
  const updatedLogs = response.files;
  const localFilesByName = new Map(localFiles.map((file) => [file.name, file]));
  const updatedNames = new Set(updatedLogs.map((file) => file.name));

  const complete = firstSync || response.response_type === "full";
  const deleted = complete
    ? localFiles
        .filter((current) => !updatedNames.has(current.name))
        .map((file) => file.name)
    : [];

  // Files that are new, or whose remote mtime is newer than the local copy
  // (or whose mtimes are missing, in which case assume changed). Against a
  // complete listing an older mtime is a change too.
  const invalidated = updatedLogs
    .filter((remoteLog) => {
      const localCopy = localFilesByName.get(remoteLog.name);
      if (!localCopy) {
        return true;
      }
      if (
        typeof remoteLog.mtime === "number" &&
        typeof localCopy.mtime === "number"
      ) {
        return complete
          ? remoteLog.mtime !== localCopy.mtime
          : remoteLog.mtime > localCopy.mtime;
      }
      return true;
    })
    .map((file) => file.name);

  return engine.applyListing({
    listing: updatedLogs,
    invalidated,
    deleted,
    complete,
    persistListing: true,
  });
};
