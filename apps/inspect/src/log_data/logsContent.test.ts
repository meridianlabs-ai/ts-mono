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
  applyListing,
  getLogRows,
  logKey,
  logsKey,
  mergeRows,
  setRows,
  writeDetails,
  writePreviews,
} from "./logsContent";
import { listingChange, testLogPreview } from "./testFixtures";

const row = (name: string): Log => ({
  name,
  depth: "listed",
});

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

  test("degrades to cache-only when names are outside the dir's namespace", async () => {
    // An older view server: aliased-path log_dir, file:// URI names.
    const rows = await applyListing(
      db,
      "~/logs",
      listingChange({ listing: [{ name: "file:///home/me/logs/a.eval" }] })
    );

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
      await applyListing(db, logDir, listingChange({ listing: [listed] }));
      await writeDetails(db, logDir, { [name]: testLogDetails() });
      const headerTask = testLogDetails().eval.task;
      expect(getLogRows(logDir)[0]?.task).toBe(headerTask);

      const rows = await applyListing(
        db,
        logDir,
        listingChange({ listing: [listed] })
      );

      expect(rows[0]?.task).toBe(headerTask);
      expect(getLogRows(logDir)[0]?.task).toBe(headerTask);
    }
  );

  test("keeps a deleted file's row and entry when the commit fails", async () => {
    const logDir = "file:///logs";
    const gone = "file:///logs/gone.eval";
    const changed = "file:///logs/changed.eval";
    await writeDetails(db, logDir, {
      [gone]: testLogDetails(),
      [changed]: testLogDetails(),
    });
    queryClient.setQueryData(logKey(logDir, gone), getLogRows(logDir)[0]);
    vi.spyOn(db, "applyListing").mockRejectedValueOnce(new Error("quota"));

    await expect(
      applyListing(db, logDir, {
        deleted: [gone],
        invalidated: [changed],
        listing: [{ name: changed, mtime: 2 }],
      })
    ).rejects.toThrow("quota");

    // The changed file's content is stale either way, so its reset stands.
    expect(getLogRows(logDir).map((row) => [row.name, row.depth])).toEqual([
      [gone, "detailed"],
      [changed, "listed"],
    ]);
    expect(queryClient.getQueryData(logKey(logDir, gone))).toBeDefined();
  });

  test("a dir served from the row list gets its listing even when the database cleanup fails", async () => {
    const logDir = `~/logs-${crypto.randomUUID()}`;
    const name = "file:///home/me/logs/a.eval";
    vi.spyOn(db, "applyListing").mockRejectedValueOnce(new Error("quota"));

    const rows = await applyListing(db, logDir, {
      deleted: [],
      invalidated: [name],
      listing: [{ name }],
    });

    expect(rows.map((row) => row.name)).toEqual([name]);
    expect(getLogRows(logDir).map((row) => row.name)).toEqual([name]);
  });

  test("a dir already served from the row list takes its listing from the sync, not from a database that refused it", async () => {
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
    expect(getLogRows(logDir).map((row) => row.name)).toEqual([added]);
  });

  test("publishes the row list once, never with the deletes alone", async () => {
    const logDir = "file:///logs";
    const gone = "file:///logs/gone.eval";
    const kept = "file:///logs/kept.eval";
    await applyListing(
      db,
      logDir,
      listingChange({ listing: [{ name: kept }, { name: gone }] })
    );
    const counts: number[] = [];
    const rowList = JSON.stringify(logsKey(logDir));
    const stop = queryClient.getQueryCache().subscribe((event) => {
      if (
        event.type === "updated" &&
        event.action.type === "success" &&
        JSON.stringify(event.query.queryKey) === rowList
      ) {
        counts.push(getLogRows(logDir).length);
      }
    });

    await applyListing(
      db,
      logDir,
      listingChange({
        deleted: [gone],
        listing: [{ name: "file:///logs/added.eval" }],
      })
    );
    stop();

    expect(counts).toEqual([2]);
  });

  describe("in a dir served from the row list", () => {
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
    const names = (logDir: string) => getLogRows(logDir).map((row) => row.name);

    test.each([
      ["that commits", false],
      ["the database refuses", true],
    ])("an idle poll %s keeps the rows", async (_, refused) => {
      const logDir = await listTwo();
      if (refused) {
        vi.spyOn(db, "applyListing").mockRejectedValueOnce(new Error("quota"));
      }

      await applyListing(db, logDir, listingChange());

      expect(names(logDir)).toEqual([first, second]);
    });

    test("a complete listing drops the rows it does not name", async () => {
      const logDir = await listTwo();
      const third = "file:///home/me/logs/c.eval";

      await applyListing(
        db,
        logDir,
        listingChange({ listing: [{ name: third }], complete: true })
      );

      expect(names(logDir)).toEqual([third]);
    });

    test("a listing of only the new file keeps the others", async () => {
      const logDir = await listTwo();
      const third = "file:///home/me/logs/c.eval";

      await applyListing(
        db,
        logDir,
        listingChange({ listing: [{ name: third }] })
      );

      expect(names(logDir)).toEqual([third, first, second]);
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
      getLogRows(logDir).map((row) => [row.name, row.depth, !!row.header])
    ).toEqual([[changed, "listed", false]]);
  });

  test.each([
    [
      "a preview",
      "previewed",
      (logDir: string, name: string) =>
        writePreviews(db, logDir, { [name]: testLogPreview() }),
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
    "keeps %s that lands for a changed file while the change commits, in both stores",
    async (_, depth, write) => {
      const logDir = "file:///logs";
      const name = "file:///logs/a.eval";
      await writeDetails(db, logDir, { [name]: testLogDetails() });
      let landed: Promise<unknown> | undefined;
      const readLogs = db.readLogs.bind(db);
      vi.spyOn(db, "readLogs").mockImplementationOnce(async (scope) => {
        landed = write(logDir, name);
        await vi.waitFor(() =>
          expect(getLogRows(logDir)[0]?.depth).toBe(depth)
        );
        return readLogs(scope);
      });

      await applyListing(db, logDir, {
        deleted: [],
        invalidated: [name],
        listing: [{ name, mtime: 2 }],
      });
      await landed;

      const cached = getLogRows(logDir)[0];
      expect([cached?.depth, cached?.mtime]).toEqual([depth, 2]);
      // The header that was there before the change is gone either way.
      expect(cached?.header?.status).toBe(
        depth === "detailed" ? "error" : undefined
      );
      expect((await db.readLogRow(name))?.depth).toBe(depth);
    }
  );

  test("keeps details written for a changed file while the commit is in flight, in both stores", async () => {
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

    const cached = getLogRows(logDir)[0];
    expect([cached?.depth, cached?.header?.status]).toEqual([
      "detailed",
      "error",
    ]);
    const stored = await db.readLogRow(name);
    expect([stored?.depth, stored?.header?.status]).toEqual([
      "detailed",
      "error",
    ]);
  });

  test("keeps a details write that lands in the cache after the read-back", async () => {
    const logDir = "file:///logs";
    const name = "file:///logs/a.eval";
    await applyListing(
      db,
      logDir,
      listingChange({ listing: [{ name, mtime: 1 }] })
    );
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

    const rows = await applyListing(
      db,
      logDir,
      listingChange({ listing: [{ name, mtime: 2 }] })
    );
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
