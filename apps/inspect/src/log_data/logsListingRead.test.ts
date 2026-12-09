/**
 * readLogsListing: source dispatch (database vs cache), retried marking, and
 * parity with the in-memory engine — the same fixtures through
 * `applyListingQuery` and the seam must agree (the migration safety net).
 * Uses fake-indexeddb (see setupTests) behind the real shared handle.
 */

import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { Column } from "@tsmono/inspect-common/query";
import {
  testEvalMetric,
  testEvalResults,
  testEvalScore,
} from "@tsmono/inspect-common/testing";
import { isRecord } from "@tsmono/util";

import { applyListingQuery } from "../app/log-list/listing/applyListingQuery";
import { createListingPlan } from "../app/log-list/listing/planner";
import type { Log, LogPreview } from "../client/api/types";
import { DB_NAME } from "../client/database/schema";
import { OpenDatabase } from "../client/database/service";

import { acquireDatabase, releaseDatabase } from "./databaseInstance";
import { fetchEngine } from "./fetchEngine";
import { computeLogsWithRetried, type LogListingRow } from "./logListing";
import { applyListing, writeDetails } from "./logsContent";
import {
  readLogsListing,
  readLogsListingMatches,
  readLogsOverview,
  readLogsProgress,
} from "./logsListingRead";
import {
  listingChange,
  testLogDetails,
  testLogPreview,
  testSampleSummary,
} from "./testFixtures";

const preview = (overrides: Partial<LogPreview>): LogPreview =>
  testLogPreview({
    eval_id: "eval-1",
    run_id: "run-1",
    task: "test-task",
    task_id: "task-1",
    task_version: 1,
    version: 1,
    status: "success",
    error: null,
    model: "gpt-4",
    started_at: "2024-01-01T00:00:00Z",
    completed_at: "2024-01-01T01:00:00Z",
    ...overrides,
  });

const getValue = (row: Log, column: string): unknown =>
  isRecord(row) ? row[column] : undefined;

describe("readLogsListing", () => {
  let databaseService: OpenDatabase;

  beforeEach(async () => {
    databaseService = await acquireDatabase();
  });

  afterEach(async () => {
    await releaseDatabase();
    await Dexie.delete(DB_NAME);
  });

  test("matches the in-memory filter, sort, and pagination", async () => {
    await databaseService.writeLogPreviews({
      "/test/logs/a.json": preview({
        model: "gpt-4",
        status: "success",
        task_id: "t-a",
      }),
      "/test/logs/b.json": preview({
        model: "claude",
        status: "success",
        task_id: "t-b",
      }),
      "/test/logs/c.json": preview({
        model: "gpt-4o",
        status: "error",
        task_id: "t-c",
      }),
      "/test/logs/d.json": preview({
        model: "gpt-5",
        status: "success",
        task_id: "t-d",
      }),
      "/other/e.json": preview({ model: "gpt-5", status: "success" }),
    });
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the database service is generic over its row type; these rows were written by `preview()` above
    const source = (await databaseService.readLogs({
      prefix: "/test/logs",
    })) as Log[];
    const query = {
      filter: new Column("model")
        .ilike("gpt%")
        .and(new Column("status").ne("error")),
      orderBy: [{ column: "name", direction: "DESC" as const }],
      pagination: { limit: 1, cursor: null, direction: "forward" as const },
      getValue,
      getComparator: () => undefined,
    };

    // The seam marks retried runs over its scan; mirror that on the
    // in-memory side so the parity compare sees identical rows.
    const expected = applyListingQuery(computeLogsWithRetried(source), query);
    const actual = await readLogsListing(
      "/test/logs",
      "/test/logs",
      (log: LogListingRow) => log as Log,
      createListingPlan(query)
    );

    expect(actual).toEqual(expected);
    expect(actual.items.map((row) => row.name)).toEqual(["/test/logs/d.json"]);
    expect(actual.total_count).toBe(2);
    expect(actual.next_cursor).toEqual({ offset: 1 });
  });

  test("marks retried runs across the scan and lets toRow drop them", async () => {
    // Same parent dir + task_id: the newest successful run wins, the other
    // is retried.
    await databaseService.writeLogPreviews({
      "/test/logs/2024-01-01_task.json": preview({ task_id: "shared" }),
      "/test/logs/2024-01-02_task.json": preview({ task_id: "shared" }),
    });

    const rows = await readLogsListing(
      "/test/logs",
      "/test/logs",
      (log: LogListingRow) => (log.retried ? undefined : log),
      createListingPlan({ getValue, getComparator: () => undefined })
    );
    expect(rows.total_count).toBe(1);
    expect(rows.items[0]?.name).toBe("/test/logs/2024-01-02_task.json");

    const all = await readLogsListing(
      "/test/logs",
      "/test/logs",
      (log: LogListingRow) => log,
      createListingPlan({ getValue, getComparator: () => undefined })
    );
    expect(all.total_count).toBe(2);
  });

  test("serves every cache row for an out-of-namespace (cache-only) scope", async () => {
    // An older view server can report an aliased local path as log_dir while
    // the listing names are file:// URIs; applyListing degrades the scope to
    // cache-only. Those names never match the scope prefix, so the cache
    // read must not prefix-filter them away.
    await applyListing(
      databaseService,
      "/alias/logs",
      listingChange({
        listing: [
          { name: "file:///real/logs/a.json" },
          { name: "file:///real/logs/b.json" },
        ],
      })
    );

    const result = await readLogsListing(
      "/alias/logs",
      "/alias/logs",
      (log: LogListingRow) => log,
      createListingPlan({ getValue, getComparator: () => undefined })
    );
    expect(result.items.map((row) => row.name).sort()).toEqual([
      "file:///real/logs/a.json",
      "file:///real/logs/b.json",
    ]);
  });
});

describe("readLogsOverview", () => {
  let databaseService: OpenDatabase;

  beforeEach(async () => {
    databaseService = await acquireDatabase();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await releaseDatabase();
    await Dexie.delete(DB_NAME);
  });

  const directChildOf =
    (dir: string) =>
    (log: LogListingRow): boolean =>
      new RegExp(`^${dir}/[^/]+$`).test(log.name);

  test("aggregates folders, counts, and task ids in one scan", async () => {
    await databaseService.writeLogPreviews({
      "/test/logs/a.json": preview({ task_id: "t-a", status: "started" }),
      "/test/logs/b.json": preview({ task_id: "t-b" }),
      "/test/logs/sub/c.json": preview({ task_id: "t-c" }),
      "/test/logs/sub/d.json": preview({ task_id: "t-d" }),
    });

    const overview = await readLogsOverview("/test/logs", {
      folderDir: "/test/logs",
      showRetriedLogs: false,
      isCandidate: directChildOf("/test/logs"),
    });

    expect(overview.taskIds.sort()).toEqual(["t-a", "t-b", "t-c", "t-d"]);
    expect(overview.fileCount).toBe(2);
    expect(overview.startedCount).toBe(1);
    expect(overview.retriedCount).toBe(0);
    expect(overview.soleFileName).toBeUndefined();
    expect(overview.folders).toEqual([{ name: "sub", itemCount: 2 }]);
  });

  test("folder counts don't bleed into prefix-sharing siblings or clip to a nested subtree", async () => {
    await databaseService.writeLogPreviews({
      // "sub" is a name-prefix of "sub2": each must count only its own logs.
      "/test/logs/sub/nested/a.json": preview({ task_id: "t-a" }),
      "/test/logs/sub/b.json": preview({ task_id: "t-b" }),
      "/test/logs/sub2/c.json": preview({ task_id: "t-c" }),
      "/test/logs/sub2/d.json": preview({ task_id: "t-d" }),
      "/test/logs/sub2/e.json": preview({ task_id: "t-e" }),
    });

    const overview = await readLogsOverview("/test/logs", {
      folderDir: "/test/logs",
      showRetriedLogs: false,
      isCandidate: directChildOf("/test/logs"),
    });

    // "sub" counts its whole subtree even when first seen via the nested
    // file; "sub2" isn't inflated by "sub" rows (nor vice versa).
    const folders = [...overview.folders].sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    expect(folders).toEqual([
      { name: "sub", itemCount: 2 },
      { name: "sub2", itemCount: 3 },
    ]);
  });

  test("counts retried runs and applies retried-hiding to file facts", async () => {
    await databaseService.writeLogPreviews({
      "/test/logs/2024-01-01_task.json": preview({ task_id: "shared" }),
      "/test/logs/2024-01-02_task.json": preview({ task_id: "shared" }),
    });
    const view = {
      showRetriedLogs: false,
      isCandidate: directChildOf("/test/logs"),
    };

    const hidden = await readLogsOverview("/test/logs", view);
    expect(hidden.fileCount).toBe(1);
    expect(hidden.retriedCount).toBe(1);
    expect(hidden.soleFileName).toBe("/test/logs/2024-01-02_task.json");
    expect(hidden.folders).toEqual([]);

    const shown = await readLogsOverview("/test/logs", {
      ...view,
      showRetriedLogs: true,
    });
    expect(shown.fileCount).toBe(2);
    expect(shown.retriedCount).toBe(1);
    expect(shown.soleFileName).toBeUndefined();
  });

  const scoredBy = (scorer: string, limit?: "token") =>
    testLogDetails({
      results: testEvalResults({
        scores: [
          testEvalScore({
            name: scorer,
            metrics: { accuracy: testEvalMetric({ name: "accuracy" }) },
          }),
        ],
      }),
      sampleSummaries: [testSampleSummary({ limit })],
    });

  test("reports the score columns and sample limits of the whole dir", async () => {
    await writeDetails(databaseService, "/test/logs", {
      "/test/logs/a.eval": scoredBy("match"),
      "/test/logs/sub/b.eval": scoredBy("includes", "token"),
      "/other/c.eval": scoredBy("elsewhere"),
    });

    const overview = await readLogsOverview("/test/logs", {
      showRetriedLogs: false,
      isCandidate: () => true,
    });

    expect(Object.keys(overview.scorers).sort()).toEqual([
      "includes/accuracy",
      "match/accuracy",
    ]);
    expect(overview.hasSampleLimits).toBe(true);
  });

  test("folder mode reports the columns of the logs under the folder only", async () => {
    await writeDetails(databaseService, "/test/logs", {
      "/test/logs/a.eval": scoredBy("match", "token"),
      "/test/logs/sub/nested/b.eval": scoredBy("includes"),
      // "sub" is a name-prefix of "sub2".
      "/test/logs/sub2/c.eval": scoredBy("sibling", "token"),
    });

    const overview = await readLogsOverview("/test/logs", {
      folderDir: "/test/logs/sub",
      showRetriedLogs: false,
      isCandidate: directChildOf("/test/logs/sub"),
    });

    expect(Object.keys(overview.scorers)).toEqual(["includes/accuracy"]);
    expect(overview.hasSampleLimits).toBe(false);
  });

  test("says whether the session had synced when its scan began", async () => {
    const view = { showRetriedLogs: false, isCandidate: () => true };
    const synced = vi.spyOn(fetchEngine, "synced").mockReturnValue(false);

    const beganBefore = readLogsOverview("/test/logs", view);
    synced.mockReturnValue(true);

    expect((await beganBefore).synced).toBe(false);
    expect((await readLogsOverview("/test/logs", view)).synced).toBe(true);
  });
});

describe("readLogsProgress", () => {
  let databaseService: OpenDatabase;

  beforeEach(async () => {
    databaseService = await acquireDatabase();
  });

  afterEach(async () => {
    await releaseDatabase();
    await Dexie.delete(DB_NAME);
  });

  test("counts the logs under the dir, the ended ones and their tasks", async () => {
    await applyListing(
      databaseService,
      "/test/logs",
      listingChange({
        listing: [{ name: "/test/logs/sub/listed.eval", task_id: "t-l" }],
      })
    );
    await databaseService.writeLogPreviews({
      "/test/logs/sub/running.eval": preview({
        task_id: "t-r",
        status: "started",
      }),
      "/test/logs/sub/nested/done.eval": preview({ task_id: "t-d" }),
      "/test/logs/sub/failed.eval": preview({ task_id: "t-f", status: "error" }),
      "/test/logs/top.eval": preview({ task_id: "t-top" }),
      // "sub" is a name-prefix of "sub2".
      "/test/logs/sub2/other.eval": preview({ task_id: "t-o" }),
    });

    const progress = await readLogsProgress(
      "/test/logs",
      "/test/logs/sub",
      false
    );

    expect(progress.fileCount).toBe(4);
    expect(progress.completedCount).toBe(2);
    expect(progress.taskIds.sort()).toEqual(["t-d", "t-f", "t-l", "t-r"]);
    expect(progress.retriedCount).toBe(0);
  });

  test("leaves retried runs out unless they are shown, and counts them either way", async () => {
    await databaseService.writeLogPreviews({
      "/test/logs/2024-01-01_task.eval": preview({ task_id: "shared" }),
      "/test/logs/2024-01-02_task.eval": preview({ task_id: "shared" }),
    });

    const hidden = await readLogsProgress("/test/logs", "/test/logs", false);
    expect(hidden.fileCount).toBe(1);
    expect(hidden.completedCount).toBe(1);
    expect(hidden.retriedCount).toBe(1);

    const shown = await readLogsProgress("/test/logs", "/test/logs", true);
    expect(shown.fileCount).toBe(2);
    expect(shown.completedCount).toBe(2);
    expect(shown.retriedCount).toBe(1);
  });
});

describe("readLogsListingMatches", () => {
  let databaseService: OpenDatabase;

  beforeEach(async () => {
    databaseService = await acquireDatabase();
  });

  afterEach(async () => {
    await releaseDatabase();
    await Dexie.delete(DB_NAME);
  });

  test("returns matching row ids in listing order under the active plan", async () => {
    await databaseService.writeLogPreviews({
      "/test/logs/a.json": preview({ task: "alpha", task_id: "t-a" }),
      "/test/logs/b.json": preview({
        task: "beta",
        task_id: "t-b",
        model: "gpt-4o",
      }),
      "/test/logs/c.json": preview({ task: "alphabet", task_id: "t-c" }),
      // Text matches the term but the plan's filter excludes it: matches
      // must respect the same filter as the row query.
      "/test/logs/d.json": preview({
        task: "alpha",
        task_id: "t-d",
        model: "claude",
      }),
    });

    const matches = await readLogsListingMatches(
      "/test/logs",
      "/test/logs",
      (log: LogListingRow) => log as Log,
      createListingPlan({
        filter: new Column("model").ilike("gpt%"),
        orderBy: [{ column: "name", direction: "DESC" as const }],
        getValue,
        getComparator: () => undefined,
      }),
      {
        // Lowercased per rowText's contract; the term may be any case.
        term: "ALPHA",
        getRowId: (row) => row.name,
        rowText: (row) => `${row.name}\n${row.task ?? ""}`.toLowerCase(),
      }
    );

    expect(matches).toEqual(["/test/logs/c.json", "/test/logs/a.json"]);
  });
});
