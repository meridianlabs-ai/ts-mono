/**
 * Tests for the logsContent write seam (fake-indexeddb, like
 * database.test.ts).
 */
import { QueryObserver } from "@tanstack/react-query";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { testEvalSpec } from "@tsmono/inspect-common/testing";

import { testLogDetails, testSampleSummary } from "../client/api/testClientApi";
import { DB_NAME } from "../client/database/schema";
import { OpenDatabase } from "../client/database/service";
import { normalizeEvalHeader } from "../client/utils/normalize";
import { queryClient } from "../state/queryClient";

import { databaseLogsListingKey, logListingsSettled } from "./databaseListings";
import {
  applyListing,
  clearAll,
  createLogsContentSink,
  logKey,
  readUnstoredListing,
  writeDetails,
} from "./logsContent";
import { listingChange, testLogPreview } from "./testFixtures";

describe("applyListing", () => {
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

  const names = async (logDir: string) =>
    (await readUnstoredListing(db, logDir))?.map((row) => row.name);

  test("persists and reads back rows in the dir's namespace", async () => {
    const rows = await applyListing(
      db,
      "file:///logs",
      listingChange({ listing: [{ name: "file:///logs/a.eval" }] })
    );

    expect(rows.map((row) => row.name)).toEqual(["file:///logs/a.eval"]);
    expect(await db.readLogs({ prefix: "file:///logs" })).toHaveLength(1);
    expect((await db.getSyncScope("file:///logs"))?.last_synced).toBeDefined();
  });

  test("keeps a listing out of the database when its names are outside the dir's namespace", async () => {
    // An older view server: aliased-path log_dir, file:// URI names.
    const rows = await applyListing(
      db,
      "~/logs",
      listingChange({ listing: [{ name: "file:///home/me/logs/a.eval" }] })
    );

    // The listing still lands instead of being blanked by an empty scoped
    // read-back...
    expect(rows.map((row) => row.name)).toEqual([
      "file:///home/me/logs/a.eval",
    ]);
    // ...and nothing was persisted where no scoped read could reach it.
    expect(await db.readLogs({ prefix: "~/logs" })).toHaveLength(0);
    expect(await db.getSyncScope("~/logs")).toBeUndefined();
  });

  test("an unstored listing has its lists read again when a poll changes it, and not otherwise", async () => {
    let reads = 0;
    const observer = new QueryObserver(queryClient, {
      queryKey: databaseLogsListingKey("~/logs", "accessors"),
      queryFn: () => Promise.resolve(++reads),
    });
    const unmount = observer.subscribe(() => undefined);
    const name = "file:///home/me/logs/a.eval";
    const listing = [{ name, mtime: 1 }];
    await applyListing(db, "~/logs", listingChange({ listing }));
    await logListingsSettled();
    const readsAfterListing = reads;

    await applyListing(db, "~/logs", listingChange({ listing }));
    await applyListing(db, "~/logs", listingChange({ complete: false }));
    await logListingsSettled();

    expect(reads).toBe(readsAfterListing);

    await applyListing(
      db,
      "~/logs",
      listingChange({ listing: [{ name, mtime: 2 }] })
    );
    await logListingsSettled();

    expect(reads).toBe(readsAfterListing + 1);
    unmount();
  });

  test.each([
    ["a stored", "file:///logs", "file:///logs/a.eval"],
    ["an unstored", "~/logs", "file:///home/me/logs/a.eval"],
  ])(
    "%s listing gives a row its mtime and keeps the task the log's header supplied",
    async (_, logDir, name) => {
      const listed = { name, mtime: 1, task: "from-file-name" };
      await applyListing(db, logDir, listingChange({ listing: [listed] }));
      await writeDetails(db, logDir, { [name]: testLogDetails() });

      const rows = await applyListing(
        db,
        logDir,
        listingChange({ listing: [{ ...listed, mtime: 2 }] })
      );

      expect(rows[0]?.mtime).toBe(2);
      expect(rows[0]?.task).toBe(testLogDetails().eval.task);
    }
  );

  test("fails the sync when the committed rows cannot be read back", async () => {
    vi.spyOn(db, "readLogs").mockResolvedValueOnce(null);

    await expect(
      applyListing(
        db,
        "file:///logs",
        listingChange({ listing: [{ name: "file:///logs/a.eval" }] })
      )
    ).rejects.toThrow("Could not read the logs in file:///logs");
  });

  test("keeps a deleted file's row and entry when the commit fails", async () => {
    const logDir = "file:///logs";
    const gone = "file:///logs/gone.eval";
    const changed = "file:///logs/changed.eval";
    await writeDetails(db, logDir, {
      [gone]: testLogDetails(),
      [changed]: testLogDetails(),
    });
    queryClient.setQueryData(logKey(logDir, gone), await db.readLog(gone));
    vi.spyOn(db, "applyListing").mockRejectedValueOnce(new Error("quota"));

    await expect(
      applyListing(db, logDir, {
        deleted: [gone],
        invalidated: [changed],
        listing: [{ name: changed, mtime: 2 }],
      })
    ).rejects.toThrow("quota");

    expect((await db.readLogRow(gone))?.depth).toBe("detailed");
    expect(queryClient.getQueryData(logKey(logDir, gone))).toBeDefined();
  });

  test("a dir whose listing is not stored gets it even when the database cleanup fails", async () => {
    const logDir = `~/logs-${crypto.randomUUID()}`;
    const name = "file:///home/me/logs/a.eval";
    vi.spyOn(db, "applyListing").mockRejectedValueOnce(new Error("quota"));

    const rows = await applyListing(db, logDir, {
      deleted: [],
      invalidated: [name],
      listing: [{ name }],
    });

    expect(rows.map((row) => row.name)).toEqual([name]);
    expect(await names(logDir)).toEqual([name]);
  });

  test("a dir whose listing is not stored takes it from the sync, not from a database that refused it", async () => {
    const logDir = `~/logs-${crypto.randomUUID()}`;
    const old = "file:///home/me/logs/a.eval";
    const added = `${logDir}/b.eval`;
    await applyListing(db, logDir, listingChange({ listing: [{ name: old }] }));
    vi.spyOn(db, "applyListing").mockRejectedValueOnce(new Error("quota"));

    const rows = await applyListing(
      db,
      logDir,
      listingChange({ deleted: [old], listing: [{ name: added }] })
    );

    expect(rows.map((row) => row.name)).toEqual([added]);
    expect(await names(logDir)).toEqual([added]);
  });

  describe("in a dir whose listing is not stored", () => {
    const first = "file:///home/me/logs/a.eval";
    const second = "file:///home/me/logs/b.eval";
    const listTwo = async () => {
      const logDir = `~/logs-${crypto.randomUUID()}`;
      await applyListing(
        db,
        logDir,
        listingChange({ listing: [{ name: first }, { name: second }] })
      );
      return logDir;
    };
    test.each([
      ["that commits", false],
      ["the database refuses", true],
    ])("an idle poll %s keeps the rows", async (_, refused) => {
      const logDir = await listTwo();
      if (refused) {
        vi.spyOn(db, "applyListing").mockRejectedValueOnce(new Error("quota"));
      }

      await applyListing(db, logDir, listingChange());

      expect(await names(logDir)).toEqual([first, second]);
    });

    test("clearing the local data empties the listing until the next sync", async () => {
      const logDir = await listTwo();

      await clearAll(db, logDir);

      expect(await names(logDir)).toEqual([]);
    });

    test("a complete listing drops the rows it does not name", async () => {
      const logDir = await listTwo();
      const third = "file:///home/me/logs/c.eval";

      await applyListing(
        db,
        logDir,
        listingChange({ listing: [{ name: third }], complete: true })
      );

      expect(await names(logDir)).toEqual([third]);
    });

    test("a listing of only the new file keeps the others", async () => {
      const logDir = await listTwo();
      const third = "file:///home/me/logs/c.eval";

      await applyListing(
        db,
        logDir,
        listingChange({ listing: [{ name: third }] })
      );

      expect(await names(logDir)).toEqual([third, first, second]);
    });
  });

  test("drops one file and resets another that both had details cached", async () => {
    const logDir = "file:///logs";
    const gone = "file:///logs/gone.eval";
    const changed = "file:///logs/changed.eval";
    await writeDetails(db, logDir, {
      [gone]: testLogDetails(),
      [changed]: testLogDetails(),
    });

    await applyListing(db, logDir, {
      deleted: [gone],
      invalidated: [changed],
      listing: [{ name: changed, mtime: 2 }],
    });

    expect(
      (await db.readLogs({ prefix: logDir }))?.map((row) => [
        row.name,
        row.depth,
        !!row.header,
      ])
    ).toEqual([[changed, "listed", false]]);
  });

  test.each([
    [
      "a preview",
      "previewed",
      (_logDir: string, name: string) =>
        db.writeLogPreviews({ [name]: testLogPreview() }),
    ],
    [
      "details",
      "detailed",
      (logDir: string, name: string) =>
        writeDetails(db, logDir, {
          [name]: testLogDetails({ status: "error" }),
        }),
    ],
  ] as const)(
    "keeps %s that lands for a changed file while the change commits",
    async (_, depth, write) => {
      const logDir = "file:///logs";
      const name = "file:///logs/a.eval";
      await writeDetails(db, logDir, { [name]: testLogDetails() });
      let landed: Promise<unknown> | undefined;
      const readLogs = db.readLogs.bind(db);
      vi.spyOn(db, "readLogs").mockImplementationOnce((scope) => {
        landed = write(logDir, name);
        return readLogs(scope);
      });

      await applyListing(db, logDir, {
        deleted: [],
        invalidated: [name],
        listing: [{ name, mtime: 2 }],
      });
      await landed;

      const stored = await db.readLogRow(name);
      expect([stored?.depth, stored?.mtime]).toEqual([depth, 2]);
      // The header that was there before the change is gone either way.
      expect(stored?.header?.status).toBe(
        depth === "detailed" ? "error" : undefined
      );
    }
  );

  test("keeps details written for a changed file while the commit is in flight", async () => {
    const logDir = "file:///logs";
    const name = "file:///logs/a.eval";
    await writeDetails(db, logDir, { [name]: testLogDetails() });

    const applied = applyListing(db, logDir, {
      deleted: [],
      invalidated: [name],
      listing: [{ name, mtime: 2 }],
    });
    const written = writeDetails(db, logDir, {
      [name]: testLogDetails({ status: "error" }),
    });
    await Promise.all([applied, written]);

    const stored = await db.readLogRow(name);
    expect([stored?.depth, stored?.header?.status]).toEqual([
      "detailed",
      "error",
    ]);
  });

  test("keeps a details write that lands after the read-back, with the listing's identity", async () => {
    const logDir = "file:///logs";
    const name = "file:///logs/a.eval";
    await applyListing(
      db,
      logDir,
      listingChange({ listing: [{ name, mtime: 1 }] })
    );
    let details: Promise<unknown> | undefined;
    const readLogs = db.readLogs.bind(db);
    vi.spyOn(db, "readLogs").mockImplementationOnce(async (scope) => {
      const rows = await readLogs(scope);
      details = writeDetails(db, logDir, { [name]: testLogDetails() });
      return rows;
    });

    await applyListing(
      db,
      logDir,
      listingChange({ listing: [{ name, mtime: 2 }] })
    );
    await details;

    expect(await db.readLogRow(name)).toMatchObject({
      depth: "detailed",
      mtime: 2,
    });
  });
});

describe("the keyed writes", () => {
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

  test("the sink stores the previews the engine hands it", async () => {
    const name = "file:///logs/a.eval";

    await createLogsContentSink(
      () => Promise.resolve(db),
      "file:///logs"
    ).writePreviews({
      [name]: testLogPreview(),
    });

    expect((await db.readLogRow(name))?.depth).toBe("previewed");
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
