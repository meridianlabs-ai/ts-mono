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

const loadWithApp = async () => {
  const loaded = await load();
  const { startTestApp } = await import("../test/testApp");
  return { ...loaded, startTestApp };
};

// One log open under two dirs: each holds an entry for it.
const loadWithEntries = async () => {
  const loaded = await load();
  const { queryClient } = await import("../state/queryClient");
  const { logKey } = await import("./logsContent");
  const file = "/logs/a.eval";
  const entries = {
    log: logKey("/logs", file),
    elsewhere: logKey("/", file),
  };
  const open = async (inMemory: boolean) => {
    const db = await loaded.acquireDatabase({ inMemory });
    await db.writeLogDetails({
      [file]: prepareLogDetails(
        testLogDetails({ sampleSummaries: [testSampleSummary()] })
      ),
    });
    queryClient.setQueryData(entries.log, null);
    queryClient.setQueryData(entries.elsewhere, null);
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
    const { OpenDatabase, acquireDatabase } = await load();
    const open = vi.spyOn(OpenDatabase, "open");

    const [a, b] = await Promise.all([acquireDatabase(), acquireDatabase()]);

    expect(open).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(await acquireDatabase()).toBe(a);
    expect(open).toHaveBeenCalledTimes(1);
  });

  test("a failed open is retried by the next acquisition", async () => {
    const { OpenDatabase, acquireDatabase } = await load();
    const open = vi
      .spyOn(OpenDatabase, "open")
      .mockRejectedValueOnce(new Error("idb hiccup"));

    const failed = [acquireDatabase(), acquireDatabase()];
    for (const attempt of failed) {
      await expect(attempt).rejects.toThrow("idb hiccup");
    }
    expect(open).toHaveBeenCalledTimes(1);

    await acquireDatabase();
    expect(open).toHaveBeenCalledTimes(2);
  });

  test("a reader opens the session's database where the config says to", async () => {
    const { OpenDatabase, acquireDatabase, sessionDatabase, startTestApp } =
      await loadWithApp();
    const open = vi.spyOn(OpenDatabase, "open");
    startTestApp({ singleFileMode: false });

    const db = await sessionDatabase();

    expect(open).toHaveBeenCalledTimes(1);
    expect(await acquireDatabase()).toBe(db);
  });

  test("a reader in a single-file session opens a database in memory", async () => {
    const { OpenDatabase, sessionDatabase, startTestApp } = await loadWithApp();
    const open = vi.spyOn(OpenDatabase, "open");
    startTestApp({ singleFileMode: true });

    const db = await sessionDatabase();

    expect(open).not.toHaveBeenCalled();
    expect(await sessionDatabase()).toBe(db);
    expect(await indexedDB.databases()).toEqual([]);
  });

  test("releasing during an open waits for it and leaves no handle installed", async () => {
    const { acquireDatabase, releaseDatabase } = await load();

    const inFlight = acquireDatabase();
    await releaseDatabase();

    // The next acquisition opens a fresh handle, not the released one.
    const released = await inFlight;
    const fresh = await acquireDatabase();
    expect(fresh).not.toBe(released);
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
      queryClient.removeQueries({ queryKey: entries.elsewhere });

      expect(await stored(db)).toEqual({ row: false, samples: 0 });
    });

    test("stays in IndexedDB", async () => {
      const { queryClient, entries, open, stored } = await loadWithEntries();
      const db = await open(false);

      queryClient.removeQueries({ queryKey: entries.log });
      queryClient.removeQueries({ queryKey: entries.elsewhere });

      expect(await stored(db)).toEqual({ row: true, samples: 1 });
    });
  });
});
