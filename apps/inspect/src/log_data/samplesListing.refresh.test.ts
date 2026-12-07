import { QueryObserver } from "@tanstack/react-query";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { LogDetails } from "../client/api/types";
import { DB_NAME, OpenDatabase } from "../client/database";
import { prepareLogDetails } from "../client/utils/type-utils";
import { queryClient } from "../state/queryClient";

import { acquireDatabase, releaseDatabase } from "./databaseInstance";
import { sampleListingsSettled, sampleRowsChanged } from "./databaseListings";
import {
  applyListing,
  createLogsContentSink,
  writeDetails,
} from "./logsContent";
import {
  readSamplesListing,
  samplesListingKey,
  SamplesScope,
} from "./samplesListing";
import {
  listingChange,
  settleOnFakeTime,
  testLogDetails,
  testSampleSummary,
} from "./testFixtures";

const logDir = "/logs";
const file = "/logs/run.eval";
const files = Array.from({ length: 20 }, (_, i) => `/logs/run-${i}.eval`);

const details = (...ids: string[]): LogDetails =>
  testLogDetails({
    sampleSummaries: ids.map((id) => testSampleSummary({ id })),
  });

describe("a mounted sample list", () => {
  let db: OpenDatabase;

  const settled = () => settleOnFakeTime(sampleListingsSettled);

  /** Each settled result the list showed, as a row count, and how many
   *  times it has read. */
  const mountListing = (scope: SamplesScope = { prefix: logDir }) => {
    const params = { logDir, scope };
    const counts: number[] = [];
    const fetches = { count: 0 };
    const observer = new QueryObserver(queryClient, {
      queryKey: samplesListingKey(params),
      queryFn: () => {
        fetches.count += 1;
        return readSamplesListing(params);
      },
      staleTime: Infinity,
    });
    const unmount = observer.subscribe((result) => {
      if (result.isSuccess && !result.isFetching) {
        counts.push(result.data.length);
      }
    });
    return { counts, fetches, unmount };
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    db = await acquireDatabase();
    // The refetcher outlives a test and the fake clock does not: one
    // refetch puts this test's clock past the refetcher's last start.
    sampleRowsChanged();
    await settled();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await settled();
    vi.useRealTimers();
    queryClient.clear();
    await releaseDatabase();
    await Dexie.delete(DB_NAME);
  });

  test("shows a commit made straight to the database", async () => {
    const { counts, unmount } = mountListing();
    await vi.waitFor(() => expect(counts).toEqual([0]));

    await db.writeLogDetails({ [file]: prepareLogDetails(details("s1")) });
    await settled();
    unmount();

    expect(counts.at(-1)).toBe(1);
  });

  test("keeps updating while details arrive faster than it can read", async () => {
    // A read that outlasts both the gap between writes and the pause
    // between refetches, as on the samples page of a large dir.
    const reads: Promise<unknown>[] = [];
    const readSampleSummaries = db.readSampleSummaries.bind(db);
    vi.spyOn(db, "readSampleSummaries").mockImplementation((scope) => {
      const read = readSampleSummaries(scope).then(async (rows) => {
        await new Promise((resolve) => setTimeout(resolve, 650));
        return rows;
      });
      reads.push(read);
      return read;
    });
    const { counts, unmount } = mountListing();
    await vi.waitFor(() => expect(counts).toEqual([0]), { timeout: 3000 });

    for (const name of files) {
      await writeDetails(db, logDir, { [name]: details("s1") });
      await vi.advanceTimersByTimeAsync(100);
    }
    const duringWrites = new Set(counts);
    await settled();
    unmount();
    await Promise.allSettled(reads);

    expect(counts.at(-1)).toBe(files.length);
    // It showed progress, not just the empty start, before the writes stopped.
    expect(duringWrites.size).toBeGreaterThan(2);
  }, 10_000);

  test("reads once for a single details write", async () => {
    const { counts, fetches, unmount } = mountListing();
    await vi.waitFor(() => expect(counts).toEqual([0]));
    await settled();
    // Past the pause, so the write's first signal is not held back by it.
    await vi.advanceTimersByTimeAsync(1000);
    const before = fetches.count;
    // A commit can take longer than the refetcher's lead: a read asked for
    // before the commit would find the old rows and need a second.
    const commit = db.writeLogDetails.bind(db);
    vi.spyOn(db, "writeLogDetails").mockImplementation(async (prepared) => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      await commit(prepared);
    });

    const written = writeDetails(db, logDir, { [file]: details("s1") });
    await vi.advanceTimersByTimeAsync(200);
    await written;
    await settled();
    unmount();

    expect(counts.at(-1)).toBe(1);
    expect(fetches.count - before).toBe(1);
  });

  test.each([
    [
      "a listing commit",
      () => db.writeLogs([{ name: "/logs/other.eval", mtime: 1 }]),
    ],
    [
      "details for a log with no samples",
      () => writeDetails(db, logDir, { "/logs/other.eval": details() }),
    ],
    [
      "a listing sync that resets nothing",
      () =>
        applyListing(
          db,
          logDir,
          listingChange({ listing: [{ name: "/logs/other.eval", mtime: 1 }] })
        ),
    ],
  ])("is left alone by %s", async (_, write) => {
    await writeDetails(db, logDir, { [file]: details("s1") });
    await settled();
    const { counts, fetches, unmount } = mountListing();
    await vi.waitFor(() => expect(counts).toEqual([1]));
    const before = fetches.count;

    await write();
    await db.readLogRow(file);
    await settled();
    unmount();

    expect(fetches.count).toBe(before);
  });

  test.each([
    [
      "cleared",
      () => applyListing(db, logDir, listingChange({ deleted: [file] })),
    ],
    [
      "reset after it changed",
      () => applyListing(db, logDir, listingChange({ invalidated: [file] })),
    ],
  ])("drops a file's samples when the file is %s", async (_, drop) => {
    await writeDetails(db, logDir, { [file]: details("s1") });
    await settled();
    const { counts, unmount } = mountListing();
    await vi.waitFor(() => expect(counts).toEqual([1]));

    await drop();
    await settled();
    unmount();

    expect(counts.at(-1)).toBe(0);
  });

  test.each([
    [
      "cleared",
      () => applyListing(db, logDir, listingChange({ deleted: [file] })),
    ],
    [
      "reset after it changed",
      () => applyListing(db, logDir, listingChange({ invalidated: [file] })),
    ],
  ])(
    "drops samples that never reached the database when the file is %s",
    async (_, drop) => {
      const { counts, unmount } = mountListing({ file });
      await vi.waitFor(() => expect(counts).toEqual([0]));
      vi.spyOn(db, "writeLogDetails").mockRejectedValueOnce(new Error("full"));
      await writeDetails(db, logDir, { [file]: details("s1") }).catch(() => {});
      expect(counts.at(-1)).toBe(1);

      await drop();
      await settled();
      unmount();

      expect(counts.at(-1)).toBe(0);
    }
  );

  test("shows a session's stored samples when it was mounted before the database opened", async () => {
    await writeDetails(db, logDir, { [file]: details("s1", "s2") });
    await settled();
    const stored = (await db.readLogs({ prefix: logDir })) ?? [];
    await releaseDatabase();
    queryClient.clear();
    const { counts, unmount } = mountListing();
    await vi.waitFor(() => expect(counts).toEqual([0]));

    db = await acquireDatabase();
    createLogsContentSink(db, logDir).replaceRows(stored);
    await settled();
    unmount();

    expect(counts.at(-1)).toBe(2);
  });
});
