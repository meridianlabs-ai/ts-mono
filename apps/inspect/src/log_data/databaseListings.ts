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
 * so the several commits of one update are read together.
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

/** Refetch the mounted log-list queries and wait for them. */
export const refetchLogListings = async (): Promise<void> => {
  // A list's first read may have started before the change, and an
  // invalidation joins a first read instead of replacing it.
  await queryClient.cancelQueries({ queryKey: databaseLogsListingKeyRoot });
  await queryClient.invalidateQueries({ queryKey: databaseLogsListingKeyRoot });
};

// Each refetch scans every row, and a backfill commits several times a
// second. Invalidating on every write instead cancels the read in flight,
// and the list stands still for the whole backfill. The lead is for a sync
// that replaces a file: it deletes, then inserts, in separate commits, and
// a read between them counts one log too few (the index route opens a
// directory's only log).
const logListings = serialRefetcher(refetchLogListings, {
  leadMs: 100,
  floorMs: 500,
});

/** The rows the log list reads have changed. */
export const logRowsChanged = (): void => {
  logListings.changed();
};

export const logListingsSettled = (): Promise<void> => logListings.settled();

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
