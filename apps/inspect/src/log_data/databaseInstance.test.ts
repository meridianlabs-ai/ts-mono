import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { testLogDetails, testSampleSummary } from "../client/api/testClientApi";
import { DB_NAME } from "../client/database";
import { prepareLogDetails } from "../client/utils/type-utils";

// Fresh module state per test: the handle is a module singleton.
const load = async () => {
  const { OpenDatabase } = await import("../client/database");
  const instance = await import("./databaseInstance");
  return { OpenDatabase, ...instance };
};

// What the log view holds for one open log: its own entry and its sample list.
const loadWithEntries = async () => {
  const loaded = await load();
  const { queryClient } = await import("../state/queryClient");
  const { logKey } = await import("./logsContent");
  const { samplesListingKey } = await import("./samplesListing");
  const logDir = "/logs";
  const file = "/logs/a.eval";
  const entries = {
    log: logKey(logDir, file),
    samples: samplesListingKey({ logDir, scope: { file } }),
  };
  const open = async (inMemory: boolean) => {
    const db = await loaded.acquireDatabase({ inMemory });
    await db.writeLogDetails({
      [file]: prepareLogDetails(
        testLogDetails({ sampleSummaries: [testSampleSummary()] })
      ),
    });
    queryClient.setQueryData(entries.log, null);
    queryClient.setQueryData(entries.samples, []);
    return db;
  };
  const stored = async (db: Awaited<ReturnType<typeof open>>) => ({
    row: (await db.readLogRow(file)) !== null,
    samples: (await db.readSampleSummaries({ file })).length,
  });
  return { ...loaded, queryClient, entries, open, stored };
};

describe("acquireDatabase", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(async () => {
    const { releaseDatabase } = await import("./databaseInstance");
    await releaseDatabase();
    await Dexie.delete(DB_NAME);
    vi.restoreAllMocks();
  });

  test("concurrent acquisitions share one open", async () => {
    const { OpenDatabase, acquireDatabase, currentDatabase } = await load();
    const open = vi.spyOn(OpenDatabase, "open");

    expect(currentDatabase()).toBeNull();
    const [a, b] = await Promise.all([acquireDatabase(), acquireDatabase()]);

    expect(open).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(currentDatabase()).toBe(a);
    expect(await acquireDatabase()).toBe(a);
    expect(open).toHaveBeenCalledTimes(1);
  });

  test("a failed open is retried by the next acquisition", async () => {
    const { OpenDatabase, acquireDatabase, currentDatabase } = await load();
    const open = vi
      .spyOn(OpenDatabase, "open")
      .mockRejectedValueOnce(new Error("idb hiccup"));

    const failed = [acquireDatabase(), acquireDatabase()];
    for (const attempt of failed) {
      await expect(attempt).rejects.toThrow("idb hiccup");
    }
    expect(open).toHaveBeenCalledTimes(1);
    expect(currentDatabase()).toBeNull();

    const db = await acquireDatabase();
    expect(open).toHaveBeenCalledTimes(2);
    expect(currentDatabase()).toBe(db);
  });

  test("releasing during an open waits for it and leaves no handle installed", async () => {
    const { acquireDatabase, currentDatabase, releaseDatabase } = await load();

    const inFlight = acquireDatabase();
    await releaseDatabase();

    expect(currentDatabase()).toBeNull();
    // The next acquisition opens a fresh handle, not the released one.
    const released = await inFlight;
    const fresh = await acquireDatabase();
    expect(fresh).not.toBe(released);
    expect(currentDatabase()).toBe(fresh);
  });

  describe("a log the query cache no longer holds an entry for", () => {
    test("stays in an in-memory database while one entry still shows it", async () => {
      const { queryClient, entries, open, stored } = await loadWithEntries();
      const db = await open(true);

      queryClient.removeQueries({ queryKey: entries.log });

      expect(await stored(db)).toEqual({ row: true, samples: 1 });
      queryClient.clear();
    });

    test("is dropped from an in-memory database, which nothing else prunes", async () => {
      const { queryClient, entries, open, stored } = await loadWithEntries();
      const db = await open(true);

      queryClient.removeQueries({ queryKey: entries.log });
      queryClient.removeQueries({ queryKey: entries.samples });

      expect(await stored(db)).toEqual({ row: false, samples: 0 });
    });

    test("stays in IndexedDB", async () => {
      const { queryClient, entries, open, stored } = await loadWithEntries();
      const db = await open(false);

      queryClient.removeQueries({ queryKey: entries.log });
      queryClient.removeQueries({ queryKey: entries.samples });

      expect(await stored(db)).toEqual({ row: true, samples: 1 });
    });
  });
});
