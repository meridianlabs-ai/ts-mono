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
import { expectDefined, isRecord } from "@tsmono/util";

import { applyListingQuery } from "../app/log-list/listing/applyListingQuery";
import { createListingPlan } from "../app/log-list/listing/planner";
import type { Log, LogPreview } from "../client/api/types";
import { DB_NAME } from "../client/database/schema";
import { OpenDatabase } from "../client/database/service";
import { startTestApp } from "../test/testApp";

import { acquireDatabase, releaseDatabase } from "./databaseInstance";
import { engineFor, releaseEngine } from "./engineSession";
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

  test("serves every row of a listing whose names are outside the dir", async () => {
    // An older view server can report an aliased local path as log_dir while
    // the listing names are file:// URIs. Those names never match the scope
    // prefix, so a prefix read of the dir would find none of them.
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
    startTestApp({ logDir: "/test/logs", singleFileMode: false });
    databaseService = await acquireDatabase();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    releaseEngine();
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
    expect(overview.folders).toEqual(["sub"]);
  });

  test("lists each immediate subfolder once, wherever its logs sit", async () => {
    await databaseService.writeLogPreviews({
      "/test/logs/sub/nested/a.json": preview({ task_id: "t-a" }),
      "/test/logs/sub/nested/b.json": preview({ task_id: "t-b" }),
      // "sub" is a name-prefix of "sub2": they stay separate folders.
      "/test/logs/sub2/c.json": preview({ task_id: "t-c" }),
    });

    const overview = await readLogsOverview("/test/logs", {
      folderDir: "/test/logs",
      showRetriedLogs: false,
      isCandidate: directChildOf("/test/logs"),
    });

    expect([...overview.folders].sort()).toEqual(["sub", "sub2"]);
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

  test("reads a dir the config has left as not synced, without an error", async () => {
    startTestApp({ logDir: "/elsewhere", singleFileMode: false });

    const overview = await readLogsOverview("/test/logs", {
      showRetriedLogs: false,
      isCandidate: () => true,
    });

    expect(overview.synced).toBe(false);
  });

  test("says whether the session had synced when its scan began", async () => {
    const view = { showRetriedLogs: false, isCandidate: () => true };
    const synced = vi
      .spyOn(expectDefined(engineFor("/test/logs"), "engine"), "synced")
      .mockReturnValue(false);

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

  test("gives each log's place, run state and task, without its header", async () => {
    await applyListing(
      databaseService,
      "/test/logs",
      listingChange({
        listing: [{ name: "/test/logs/sub/listed.eval", task_id: "t-l" }],
      })
    );
    await writeDetails(databaseService, "/test/logs", {
      "/test/logs/top.eval": testLogDetails(),
    });
    await databaseService.writeLogPreviews({
      "/test/logs/sub/running.eval": preview({
        task_id: "t-r",
        status: "started",
      }),
    });

    const progress = await readLogsProgress("/test/logs");

    expect([...progress].sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      {
        name: "/test/logs/sub/listed.eval",
        task_id: "t-l",
        status: undefined,
        retried: false,
      },
      {
        name: "/test/logs/sub/running.eval",
        task_id: "t-r",
        status: "started",
        retried: false,
      },
      {
        name: "/test/logs/top.eval",
        task_id: testLogDetails().eval.task_id,
        status: "success",
        retried: false,
      },
    ]);
  });

  test("marks the older run of a task as retried", async () => {
    await databaseService.writeLogPreviews({
      "/test/logs/2024-01-01_task.eval": preview({ task_id: "shared" }),
      "/test/logs/2024-01-02_task.eval": preview({ task_id: "shared" }),
    });

    const progress = await readLogsProgress("/test/logs");

    expect(
      progress.filter((log) => log.retried).map((log) => log.name)
    ).toEqual(["/test/logs/2024-01-01_task.eval"]);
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
