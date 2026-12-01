/**
 * Tests for the logsContent IndexedDB + cache seam (fake-indexeddb, like
 * database.test.ts).
 */
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { testEvalSpec } from "@tsmono/inspect-common/testing";

import { testLogDetails, testSampleSummary } from "../client/api/testClientApi";
import { Log } from "../client/api/types";
import { DB_NAME } from "../client/database/schema";
import { OpenDatabase } from "../client/database/service";
import { normalizeEvalHeader } from "../client/utils/normalize";
import { queryClient } from "../state/queryClient";

import {
  databaseLogsListingKey,
  invalidateDatabaseLogsListings,
} from "./databaseListings";
import {
  clearFile,
  getLogRows,
  logKey,
  mergeFetchStates,
  mergeRows,
  setListing,
  setRows,
  writeDetails,
  writeFetchStates,
  writeListing,
  writePreviews,
} from "./logsContent";

const row = (name: string): Log => ({
  name,
  depth: "listed",
  preview_attempts: 0,
  details_attempts: 0,
  details_settled_seq: 0,
});

describe("writeListing", () => {
  let db: OpenDatabase;

  beforeEach(async () => {
    db = await OpenDatabase.open();
  });

  afterEach(async () => {
    queryClient.clear();
    db.close();
    await Dexie.delete(DB_NAME);
    vi.restoreAllMocks();
  });

  test("persists and reads back rows in the dir's namespace", async () => {
    const rows = await writeListing(db, "file:///logs", [
      { name: "file:///logs/a.eval" },
    ]);

    expect(rows.map((row) => row.name)).toEqual(["file:///logs/a.eval"]);
    expect(await db.readLogs({ prefix: "file:///logs" })).toHaveLength(1);
    expect((await db.getSyncScope("file:///logs"))?.last_synced).toBeDefined();
  });

  test("degrades to cache-only when names are outside the dir's namespace", async () => {
    // An older view server: aliased-path log_dir, file:// URI names.
    const rows = await writeListing(db, "~/logs", [
      { name: "file:///home/me/logs/a.eval" },
    ]);

    // The listing still lands (cache) instead of being blanked by an empty
    // scoped read-back...
    expect(rows.map((row) => row.name)).toEqual([
      "file:///home/me/logs/a.eval",
    ]);
    // ...and nothing was persisted where no scoped read could reach it.
    expect(await db.readLogs({ prefix: "~/logs" })).toHaveLength(0);
    expect(await db.getSyncScope("~/logs")).toBeUndefined();
  });

  test.each([
    ["persisted", "file:///logs", "file:///logs/a.eval"],
    ["cache-only", "~/logs", "file:///home/me/logs/a.eval"],
  ])(
    "a %s listing does not replace the task a log's header supplied",
    async (_, logDir, name) => {
      const listed = { name, mtime: 1, task: "from-file-name" };
      await writeListing(db, logDir, [listed]);
      await writeDetails(db, logDir, { [name]: testLogDetails() });
      const headerTask = testLogDetails().eval.task;
      expect(getLogRows(logDir)[0]?.task).toBe(headerTask);

      const rows = await writeListing(db, logDir, [listed]);

      expect(rows[0]?.task).toBe(headerTask);
      expect(getLogRows(logDir)[0]?.task).toBe(headerTask);
    }
  );

  test("keeps a details write that lands in the cache after the read-back", async () => {
    const logDir = "file:///logs";
    const name = "file:///logs/a.eval";
    await writeListing(db, logDir, [{ name, mtime: 1 }]);
    // The log is open: its per-entity entry is observed.
    queryClient.setQueryData(logKey(logDir, name), null);

    // A details flush merges into the cache between the listing's read-back
    // and its cache write; its transaction commits after the read.
    let details: Promise<unknown> | undefined;
    const readLogs = db.readLogs.bind(db);
    vi.spyOn(db, "readLogs").mockImplementationOnce(async (scope) => {
      const rows = await readLogs(scope);
      details = writeDetails(db, logDir, { [name]: testLogDetails() });
      await vi.waitFor(() =>
        expect(getLogRows(logDir)[0]?.depth).toBe("detailed")
      );
      return rows;
    });

    const rows = await writeListing(db, logDir, [{ name, mtime: 2 }]);
    await details;

    expect(rows.map((row) => [row.depth, row.mtime])).toEqual([
      ["detailed", 2],
    ]);
    expect(
      getLogRows(logDir).map((row) => [row.depth, row.mtime, !!row.header])
    ).toEqual([["detailed", 2, true]]);
    const entry = queryClient.getQueryData<Log>(logKey(logDir, name));
    expect([entry?.depth, entry?.mtime, !!entry?.header]).toEqual([
      "detailed",
      2,
      true,
    ]);
    expect(await db.readLogRow(name)).toMatchObject({
      depth: "detailed",
      mtime: 2,
    });
  });

  test("keeps an open log's retrieval facts, which the cached listing row lags", async () => {
    const logDir = "file:///logs";
    const name = "file:///logs/a.eval";
    await writeListing(db, logDir, [{ name, mtime: 1 }]);
    queryClient.setQueryData(logKey(logDir, name), null);
    await writeFetchStates(db, logDir, {
      [name]: {
        preview_attempts: 0,
        details_attempts: 0,
        details_settled_seq: 3,
      },
    });

    await writeListing(db, logDir, [{ name, mtime: 2 }]);

    expect(queryClient.getQueryData(logKey(logDir, name))).toMatchObject({
      mtime: 2,
      details_settled_seq: 3,
    });
  });
});

describe("writeDetails", () => {
  let db: OpenDatabase;

  beforeEach(async () => {
    db = await OpenDatabase.open();
  });

  afterEach(async () => {
    queryClient.clear();
    db.close();
    await Dexie.delete(DB_NAME);
    vi.restoreAllMocks();
  });

  test("a payload whose derivation throws is skipped and reported without taking the rest of the batch with it", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    // Wire data the normalizers pass through but derivation rejects: the
    // spec normalizer does not validate model_roles, and modelRoleNames
    // dereferences each role's config.
    const poisoned = normalizeEvalHeader({
      eval: { ...testEvalSpec(), model_roles: { grader: null } },
    });

    const failures = await writeDetails(db, "file:///logs", {
      "file:///logs/bad.eval": testLogDetails(poisoned),
      "file:///logs/good.eval": testLogDetails({
        sampleSummaries: [testSampleSummary({ id: "s1" })],
      }),
    });

    const rows = await db.readLogs({ prefix: "file:///logs" });
    expect(rows?.map((row) => [row.name, row.depth])).toEqual([
      ["file:///logs/good.eval", "detailed"],
    ]);
    expect(
      await db.readSampleSummaries({ file: "file:///logs/good.eval" })
    ).toHaveLength(1);
    expect(Object.keys(failures)).toEqual(["file:///logs/bad.eval"]);
    expect(logError).toHaveBeenCalledTimes(1);
  });
});

describe("mergeRows", () => {
  afterEach(() => {
    queryClient.clear();
  });

  // Regression for the beginFetch cache-hit path calling seedRows([cached])
  // (a full-collection replace) instead of a merge — one hit collapsed the
  // whole directory listing down to that one row.
  test("upserts one row without dropping the rest of the collection", () => {
    setRows("/logs", [row("/logs/a.eval"), row("/logs/b.eval")]);

    mergeRows("/logs", { "/logs/a.eval": { status: "success" } });

    const rows = getLogRows("/logs");
    expect(rows.map((r) => r.name)).toEqual(["/logs/a.eval", "/logs/b.eval"]);
    expect(rows.find((r) => r.name === "/logs/a.eval")?.status).toBe("success");
  });

  test("appends a row for a name outside the current collection", () => {
    setRows("/logs", [row("/logs/a.eval")]);

    mergeRows("/logs", { "/logs/b.eval": { status: "success" } });

    expect(getLogRows("/logs").map((r) => r.name)).toEqual([
      "/logs/a.eval",
      "/logs/b.eval",
    ]);
  });
});

describe("db-less write invalidation", () => {
  // Listing queries in db-less sessions read from the react-query cache and
  // only refetch on invalidation — so every cache-updating write must fire
  // it, not just the persisted ones.
  const listingKey = databaseLogsListingKey("/plain/logs", "accessors");
  const listingInvalidated = () =>
    queryClient.getQueryState(listingKey)?.isInvalidated;

  beforeEach(() => {
    // Fire a trailing invalidation armed by an earlier test's write now, so
    // it can't stand in for the one under test.
    invalidateDatabaseLogsListings.flush();
    queryClient.setQueryData(listingKey, { items: [] });
  });

  afterEach(() => {
    queryClient.clear();
  });

  test("a db-less preview merge refreshes the listings", async () => {
    expect(listingInvalidated()).toBe(false);
    await writePreviews(null, "/plain/logs", {});
    await vi.waitFor(() => expect(listingInvalidated()).toBe(true));
  });

  test("a db-less file clear refreshes the listings", async () => {
    expect(listingInvalidated()).toBe(false);
    await clearFile(null, "/plain/logs", "/plain/logs/a.eval");
    await vi.waitFor(() => expect(listingInvalidated()).toBe(true));
  });
});

describe("mergeFetchStates", () => {
  const fetchState = {
    preview_attempts: 2,
    details_attempts: 0,
    details_settled_seq: 0,
  };

  afterEach(() => {
    queryClient.clear();
  });

  test("fills an observed entry with null data from the listing row", () => {
    const key = logKey("/logs", "/logs/a.eval");
    setListing("/logs", [{ name: "/logs/a.eval", mtime: 1 }]);
    // Observed, but the entity has no data of its own yet.
    queryClient.setQueryData(key, null);

    mergeFetchStates("/logs", { "/logs/a.eval": fetchState });

    expect(queryClient.getQueryData(key)).toMatchObject({
      name: "/logs/a.eval",
      mtime: 1,
      preview_attempts: 2,
    });
  });

  test("merges into an observed entry that already has data", () => {
    const key = logKey("/logs", "/logs/a.eval");
    queryClient.setQueryData(key, null);
    setListing("/logs", [{ name: "/logs/a.eval", mtime: 1 }]);

    mergeFetchStates("/logs", { "/logs/a.eval": fetchState });

    expect(queryClient.getQueryData(key)).toMatchObject({
      name: "/logs/a.eval",
      mtime: 1,
      preview_attempts: 2,
    });
  });

  test("never materializes an entry for an unobserved log", () => {
    const key = logKey("/logs", "/logs/a.eval");
    setListing("/logs", [{ name: "/logs/a.eval", mtime: 1 }]);

    mergeFetchStates("/logs", { "/logs/a.eval": fetchState });

    expect(queryClient.getQueryState(key)).toBeUndefined();
  });
});
