import { QueryObserver } from "@tanstack/react-query";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { DB_NAME } from "../client/database/schema";
import { OpenDatabase } from "../client/database/service";
import { queryClient } from "../state/queryClient";

import { acquireDatabase, releaseDatabase } from "./databaseInstance";
import {
  databaseLogsListingKey,
  databaseLogsListingKeyRoot,
  logListingsSettled,
  refetchListings,
  serialRefetcher,
} from "./databaseListings";
import {
  applyListing,
  createLogsContentSink,
  logsKey,
  setListing,
  writePreviews,
} from "./logsContent";
import { readLogsListing } from "./logsListingRead";
import {
  listingChange,
  settleOnFakeTime,
  testLogPreview,
} from "./testFixtures";

describe("serialRefetcher", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("runs one refetch at a time, and one more for changes that land during it", async () => {
    const finish: (() => void)[] = [];
    const refetch = vi.fn(
      () => new Promise<void>((resolve) => finish.push(resolve))
    );
    const refetcher = serialRefetcher(refetch, { leadMs: 0, floorMs: 0 });

    refetcher.changed();
    await vi.advanceTimersByTimeAsync(0);
    refetcher.changed();
    refetcher.changed();
    await vi.advanceTimersByTimeAsync(0);
    expect(refetch).toHaveBeenCalledTimes(1);

    finish[0]?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(refetch).toHaveBeenCalledTimes(2);

    finish[1]?.();
    await refetcher.settled();
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  test("starts refetches at least the floor apart", async () => {
    const refetch = vi.fn(() => Promise.resolve());
    const refetcher = serialRefetcher(refetch, { leadMs: 0, floorMs: 500 });

    refetcher.changed();
    await vi.advanceTimersByTimeAsync(0);
    expect(refetch).toHaveBeenCalledTimes(1);

    refetcher.changed();
    await vi.advanceTimersByTimeAsync(499);
    expect(refetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  test("waits the lead before refetching, so changes within it are read together", async () => {
    const refetch = vi.fn(() => Promise.resolve());
    const refetcher = serialRefetcher(refetch, { leadMs: 100, floorMs: 500 });

    refetcher.changed();
    await vi.advanceTimersByTimeAsync(50);
    refetcher.changed();
    await vi.advanceTimersByTimeAsync(49);
    expect(refetch).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await refetcher.settled();
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  test("keeps going after a refetch fails", async () => {
    const refetch = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("read failed"))
      .mockResolvedValue();
    const refetcher = serialRefetcher(refetch, { leadMs: 0, floorMs: 0 });

    refetcher.changed();
    await refetcher.settled();
    refetcher.changed();
    await refetcher.settled();

    expect(refetch).toHaveBeenCalledTimes(2);
  });

  test("is not held up by the wall clock stepping back", async () => {
    const refetch = vi.fn(() => Promise.resolve());
    const refetcher = serialRefetcher(refetch, { leadMs: 0, floorMs: 500 });
    refetcher.changed();
    await vi.advanceTimersByTimeAsync(0);

    vi.setSystemTime(Date.now() - 60_000);
    refetcher.changed();
    await vi.advanceTimersByTimeAsync(500);

    expect(refetch).toHaveBeenCalledTimes(2);
  });
});

describe("refetchListings", () => {
  afterEach(() => {
    queryClient.clear();
  });

  test("replaces a first read that began before the change", async () => {
    const answer: ((rows: number) => void)[] = [];
    const observer = new QueryObserver(queryClient, {
      queryKey: databaseLogsListingKey("/logs", "accessors"),
      queryFn: () => new Promise<number>((resolve) => answer.push(resolve)),
    });
    const shown: number[] = [];
    const unmount = observer.subscribe((result) => {
      if (result.isSuccess && !result.isFetching) shown.push(result.data);
    });
    await vi.waitFor(() => expect(answer).toHaveLength(1));

    const refetched = refetchListings(databaseLogsListingKeyRoot);
    await vi.waitFor(() => expect(answer).toHaveLength(2));
    answer[0]?.(0);
    answer[1]?.(1);
    await refetched;
    unmount();

    expect(shown).toEqual([1]);
  });
});

const logDir = "/logs";
const names = Array.from({ length: 20 }, (_, i) => `/logs/log-${i}.eval`);
const handles = names.map((name, i) => ({ name, mtime: i + 1 }));
const first = names[0] ?? "";
// Names outside the dir's namespace: this dir's list is served from memory.
const memoryDir = "~/logs";
const memoryFile = "file:///home/me/logs/a.eval";

describe("a mounted log list", () => {
  let db: OpenDatabase;

  /** Each settled result the list showed, as row and previewed-row counts,
   *  and how many times it has read. */
  const mountListing = (dir = logDir) => {
    const rows: number[] = [];
    const previewed: number[] = [];
    const fetches = { count: 0 };
    const observer = new QueryObserver(queryClient, {
      queryKey: databaseLogsListingKey(dir, "accessors"),
      queryFn: () => {
        fetches.count += 1;
        return readLogsListing(dir, dir, (log) => log, {
          matches: () => true,
        });
      },
      staleTime: 0,
    });
    const unmount = observer.subscribe((result) => {
      if (result.isSuccess && !result.isFetching) {
        rows.push(result.data.items.length);
        previewed.push(
          result.data.items.filter((row) => row.depth !== "listed").length
        );
      }
    });
    return { rows, previewed, fetches, unmount };
  };

  const settled = () => settleOnFakeTime(logListingsSettled);

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    db = await acquireDatabase();
    await applyListing(db, logDir, listingChange({ listing: handles }));
    await settled();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await settled();
    vi.useRealTimers();
    queryClient.clear();
    await releaseDatabase();
    await Dexie.delete(DB_NAME);
  });

  test("shows a commit made straight to the database", async () => {
    const { previewed, unmount } = mountListing();
    await vi.waitFor(() => expect(previewed).toEqual([0]));

    await db.writeLogPreviews({ [first]: testLogPreview() });

    await vi.waitFor(() => expect(previewed.at(-1)).toBe(1));
    unmount();
  });

  test("keeps updating while commits arrive faster than it can read", async () => {
    // A read that outlasts both the gap between commits and the pause
    // between refetches, as on a large dir.
    const reads: Promise<unknown>[] = [];
    const readLogs = db.readLogs.bind(db);
    vi.spyOn(db, "readLogs").mockImplementation((scope) => {
      const read = readLogs(scope).then(async (rows) => {
        await new Promise((resolve) => setTimeout(resolve, 650));
        return rows;
      });
      reads.push(read);
      return read;
    });
    const { previewed, unmount } = mountListing();
    await vi.waitFor(() => expect(previewed).toEqual([0]), { timeout: 3000 });

    for (const name of names) {
      await db.writeLogPreviews({ [name]: testLogPreview() });
      await vi.advanceTimersByTimeAsync(100);
    }
    const duringWrites = new Set(previewed);
    await vi.waitFor(() => expect(previewed.at(-1)).toBe(names.length), {
      timeout: 3000,
    });
    unmount();
    await Promise.allSettled(reads);

    // It showed progress, not just the empty start, before the commits stopped.
    expect(duringWrites.size).toBeGreaterThan(2);
  }, 10_000);

  test("reads once for a single write", async () => {
    const { previewed, fetches, unmount } = mountListing();
    await vi.waitFor(() => expect(previewed).toEqual([0]));
    await settled();
    // Past the pause, so the write's first signal is not held back by it.
    await vi.advanceTimersByTimeAsync(1000);
    const before = fetches.count;
    // The row list is written first, and a commit can take longer than the
    // lead: a read for the row list's write would find the old rows.
    const commit = db.writeLogPreviews.bind(db);
    vi.spyOn(db, "writeLogPreviews").mockImplementation(async (previews) => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      await commit(previews);
    });

    const written = writePreviews(db, logDir, { [first]: testLogPreview() });
    await vi.waitFor(() => expect(previewed.at(-1)).toBe(1));
    await written;
    await settled();
    unmount();

    expect(fetches.count - before).toBe(1);
  });

  test.each([
    ["an idle poll's empty listing", []],
    ["a complete listing with nothing new", handles],
  ])("is left alone by %s", async (_, listing) => {
    const { rows, fetches, unmount } = mountListing();
    await vi.waitFor(() => expect(rows).toEqual([names.length]));
    await settled();
    const before = fetches.count;

    await applyListing(db, logDir, listingChange({ listing }));
    await settled();
    unmount();

    expect(fetches.count).toBe(before);
  });

  test("is left alone by a failed list nobody is showing any more", async () => {
    vi.stubGlobal("__TEST_DISABLE_RETRY", true);
    vi.spyOn(db, "readLogs").mockResolvedValueOnce(null);
    const left = mountListing("/elsewhere");
    await vi.waitFor(() => expect(left.fetches.count).toBe(1));
    await settled();
    left.unmount();
    const { rows, fetches, unmount } = mountListing();
    await vi.waitFor(() => expect(rows).toEqual([names.length]));
    await settled();
    const before = fetches.count;

    await applyListing(db, logDir, listingChange());
    await settled();
    unmount();

    expect(fetches.count).toBe(before);
  });

  test("never shows a sync's deletes without its inserts", async () => {
    // Two logs, one replaced: a list that saw the delete alone would count
    // one log, which the index route treats as "open it".
    const sink = createLogsContentSink(db, logDir);
    const [kept, gone] = [handles[0], handles[1]];
    await sink.applyListing(
      listingChange({ deleted: handles.slice(2).map((handle) => handle.name) })
    );
    const { rows, unmount } = mountListing();
    await vi.waitFor(() => expect(rows.at(-1)).toBe(2));
    await settled();
    await vi.advanceTimersByTimeAsync(1000);
    rows.length = 0;

    await sink.applyListing(
      listingChange({
        deleted: [gone?.name ?? ""],
        listing: [
          { name: kept?.name ?? "", mtime: 1 },
          { name: "/logs/replacement.eval", mtime: 99 },
        ],
      })
    );
    await settled();
    unmount();

    expect(rows.at(-1)).toBe(2);
    expect(rows).not.toContain(1);
  });

  test("retries a listing that failed once a sync reads the database again", async () => {
    vi.stubGlobal("__TEST_DISABLE_RETRY", true);
    vi.spyOn(db, "readLogs").mockResolvedValueOnce(null);
    const { rows, fetches, unmount } = mountListing();
    await vi.waitFor(() => expect(fetches.count).toBe(1));
    await settled();
    expect(rows).toEqual([]);

    // A poll that finds nothing new: no rows change, but its read-back works.
    await applyListing(db, logDir, listingChange());

    await vi.waitFor(() => expect(rows.at(-1)).toBe(names.length));
    unmount();
  });

  test("retries a read that failed instead of showing the rows it held", async () => {
    const { previewed, unmount } = mountListing();
    await vi.waitFor(() => expect(previewed).toEqual([0]));
    await settled();
    vi.spyOn(db, "readLogs").mockResolvedValueOnce(null);

    // The refetch for this commit is the read that fails. Nothing changes
    // afterwards, so only a retry can show it.
    await db.writeLogPreviews({ [first]: testLogPreview() });

    await vi.waitFor(() => expect(previewed.at(-1)).toBe(1), {
      timeout: 5000,
    });
    unmount();
  });

  test("shows a session's stored rows when it was mounted before the database opened", async () => {
    const stored = (await db.readLogs({ prefix: logDir })) ?? [];
    await releaseDatabase();
    queryClient.removeQueries({ queryKey: logsKey(logDir) });
    const { rows, unmount } = mountListing();
    await vi.waitFor(() => expect(rows).toEqual([0]));
    await settled();

    db = await acquireDatabase();
    createLogsContentSink(db, logDir).replaceRows(stored);

    await vi.waitFor(() => expect(rows.at(-1)).toBe(names.length));
    unmount();
  });

  describe("served from the row list", () => {
    const mountMemoryListing = async () => {
      await applyListing(
        db,
        memoryDir,
        listingChange({ listing: [{ name: memoryFile }] })
      );
      const listing = mountListing(memoryDir);
      await vi.waitFor(() => expect(listing.rows).toEqual([1]));
      await settled();
      return listing;
    };

    test("shows a preview merged into the row list", async () => {
      const { previewed, unmount } = await mountMemoryListing();

      await writePreviews(null, memoryDir, { [memoryFile]: testLogPreview() });

      await vi.waitFor(() => expect(previewed.at(-1)).toBe(1));
      unmount();
    });

    test("drops a file cleared from the row list", async () => {
      const { rows, unmount } = await mountMemoryListing();

      await applyListing(
        null,
        memoryDir,
        listingChange({ deleted: [memoryFile] })
      );

      await vi.waitFor(() => expect(rows.at(-1)).toBe(0));
      unmount();
    });

    const slowCommit = () => {
      const commit = db.applyListing.bind(db);
      vi.spyOn(db, "applyListing").mockImplementationOnce(async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, 300));
        await commit(...args);
      });
    };
    const other = "file:///home/me/logs/b.eval";

    test("never shows a sync's deletes without its inserts, however slow the commit", async () => {
      await applyListing(
        db,
        memoryDir,
        listingChange({ listing: [{ name: memoryFile }, { name: other }] })
      );
      const { rows, unmount } = mountListing(memoryDir);
      await vi.waitFor(() => expect(rows.at(-1)).toBe(2));
      await settled();
      await vi.advanceTimersByTimeAsync(1000);
      rows.length = 0;
      slowCommit();

      const applied = applyListing(
        db,
        memoryDir,
        listingChange({
          deleted: [other],
          listing: [
            { name: memoryFile },
            { name: "file:///home/me/logs/c.eval" },
          ],
        })
      );
      await vi.advanceTimersByTimeAsync(300);
      await applied;
      await settled();
      unmount();

      expect(rows.at(-1)).toBe(2);
      expect(rows).not.toContain(1);
    });

    test("does not show a deep-linked row alone while the dir's first listing commits", async () => {
      const dir = `~/deep-linked-${crypto.randomUUID()}`;
      setListing(dir, [{ name: memoryFile }]);
      const { rows, unmount } = mountListing(dir);
      await vi.waitFor(() => expect(rows).toEqual([0]));
      await settled();
      await vi.advanceTimersByTimeAsync(1000);
      rows.length = 0;
      slowCommit();

      const applied = applyListing(
        db,
        dir,
        listingChange({ listing: [{ name: memoryFile }, { name: other }] })
      );
      await vi.advanceTimersByTimeAsync(300);
      await applied;
      await settled();
      unmount();

      expect(rows.at(-1)).toBe(2);
      expect(rows).not.toContain(1);
    });

    test("shows rows it already held once the dir turns out to be memory-only", async () => {
      // A dir of its own each run: once a dir is known to be memory-only
      // it stays so.
      const dir = `~/deep-linked-${crypto.randomUUID()}`;
      // A deep link listed the file before any sync named the dir's files.
      setListing(dir, [{ name: memoryFile }]);
      const { rows, unmount } = mountListing(dir);
      await vi.waitFor(() => expect(rows).toEqual([0]));
      await settled();

      await applyListing(
        db,
        dir,
        listingChange({ listing: [{ name: memoryFile }] })
      );

      await vi.waitFor(() => expect(rows.at(-1)).toBe(1));
      unmount();
    });
  });
});
