import type { QueryKey } from "@tanstack/react-query";

import type {
  Condition,
  OrderByModel,
  Pagination,
} from "@tsmono/inspect-common/query";

import { queryClient } from "../state/queryClient";

export const databaseLogsListingKeyRoot = [
  "log_data",
  "dexie-listing",
  "logs",
] as const;

export const databaseLogsListingKey = (
  universe: string | undefined,
  accessorsKey: string,
  filter?: Condition,
  orderBy?: OrderByModel[],
  pagination?: Pagination
) =>
  [
    ...databaseLogsListingKeyRoot,
    universe ?? null,
    accessorsKey,
    filter ?? null,
    orderBy ?? null,
    pagination ?? null,
  ] as const;

/** Every samples listing, for any log dir. */
export const samplesListingKeyRoot = ["log_data", "samples"] as const;

/** Every log's own entry, for any log dir. */
export const logEntryKeyRoot = ["log_data", "log"] as const;

/** The universe slot of a {@link databaseLogsListingKey} — for same-universe
 *  checks (placeholders) without hard-coding the key shape at call sites. */
export const listingKeyUniverse = (queryKey: readonly unknown[]): unknown =>
  queryKey[databaseLogsListingKeyRoot.length];

export interface SerialRefetcher {
  /** What `refetch` reads has changed. */
  changed: () => void;
  /** Settles once every change so far has been refetched. For tests that
   *  assert on what did not refetch. */
  settled: () => Promise<void>;
}

/**
 * Run `refetch` for changes, one at a time: a change that lands during a
 * refetch starts another when it finishes, and starts are at least
 * `floorMs` apart. A refetch is never interrupted by the changes it is
 * trying to show, and starts `leadMs` after the change that asked for it,
 * so commits that follow within the lead are read with it.
 */
export const serialRefetcher = (
  refetch: () => Promise<unknown>,
  { leadMs, floorMs }: { leadMs: number; floorMs: number }
): SerialRefetcher => {
  let running: Promise<void> | undefined;
  let changes = 0;
  let lastStart = -floorMs;

  const run = async (): Promise<void> => {
    // `running` clears in the same turn as the loop's last check, so a
    // change can't land between "nothing new" and "no longer running".
    try {
      let shown: number;
      do {
        // A monotonic clock: a wall clock stepping back would stretch this.
        const wait = Math.max(leadMs, lastStart + floorMs - performance.now());
        if (wait > 0) {
          await new Promise((resolve) => setTimeout(resolve, wait));
        }
        shown = changes;
        lastStart = performance.now();
        await refetch().catch(() => undefined);
      } while (changes !== shown);
    } finally {
      running = undefined;
    }
  };

  return {
    changed: () => {
      changes += 1;
      running ??= run();
    },
    settled: () => running ?? Promise.resolve(),
  };
};

/** Refetch the mounted queries under `keyRoot` and wait for them. */
export const refetchListings = async (keyRoot: QueryKey): Promise<void> => {
  // A list's first read may have started before the change, and an
  // invalidation joins a first read instead of replacing it.
  await queryClient.cancelQueries({ queryKey: keyRoot });
  await queryClient.invalidateQueries({ queryKey: keyRoot });
};

// Uncancelled and spaced, so a backfill's commits can't starve the list.
// The lead reads the signals one write raises together. See "Refetching
// during replication" in the listing plan.
const listingRefetcher = (keyRoot: QueryKey): SerialRefetcher =>
  serialRefetcher(() => refetchListings(keyRoot), {
    leadMs: 100,
    floorMs: 500,
  });

const logListings = listingRefetcher(databaseLogsListingKeyRoot);
const sampleListings = listingRefetcher(samplesListingKeyRoot);

/** The rows the log list reads have changed. */
export const logRowsChanged = (): void => {
  logListings.changed();
};

export const logListingsSettled = (): Promise<void> => logListings.settled();

/** The rows the sample lists read have changed. */
export const sampleRowsChanged = (): void => {
  sampleListings.changed();
};

export const sampleListingsSettled = (): Promise<void> =>
  sampleListings.settled();

const namesFile = (scope: unknown): scope is { file: string } =>
  typeof scope === "object" &&
  scope !== null &&
  "file" in scope &&
  typeof scope.file === "string";

// The log whose stored content an entry shows: the log's own entry
// (`logKey`) or its sample list (`samplesListingKey`). Both keys put the dir
// third and the log fourth.
const shownLog = (queryKey: unknown): string | undefined => {
  if (!Array.isArray(queryKey)) {
    return undefined;
  }
  const parts: unknown[] = queryKey;
  const [root, kind, , subject] = parts;
  if (root !== "log_data") {
    return undefined;
  }
  if (kind === logEntryKeyRoot[1]) {
    return typeof subject === "string" && subject !== "" ? subject : undefined;
  }
  if (kind === samplesListingKeyRoot[1]) {
    return namesFile(subject) ? subject.file : undefined;
  }
  return undefined;
};

/**
 * Call `forget` with a log once the query cache has dropped the last entry
 * that showed it. Returns the unsubscribe. An entry on screen is never
 * dropped, so a log in view is never forgotten.
 */
export const onLogLeftCache = (
  forget: (logFile: string) => void
): (() => void) => {
  const cache = queryClient.getQueryCache();
  return cache.subscribe((event) => {
    if (event.type !== "removed") {
      return;
    }
    // A cache event's query is untyped (`any`), its key with it.
    const removedKey: unknown = event.query.queryKey;
    const logFile = shownLog(removedKey);
    if (
      logFile !== undefined &&
      !cache.getAll().some((query) => shownLog(query.queryKey) === logFile)
    ) {
      forget(logFile);
    }
  });
};

/** The database is readable: retry the mounted log lists whose read failed. */
export const logRowsReadable = (): void => {
  const failed = queryClient.getQueryCache().findAll({
    queryKey: databaseLogsListingKeyRoot,
    type: "active",
    predicate: (query) => query.state.status === "error",
  });
  if (failed.length > 0) {
    logListings.changed();
  }
};
