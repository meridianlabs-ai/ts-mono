/**
 * Automated tests for database functionality
 * Uses fake-indexeddb for testing IndexedDB operations in Vitest
 *
 * Schema v12 structure:
 * - logs: THE unified Log entity row — identity + attribute columns at
 *   progressive depth (listed/previewed/detailed)
 * - sample_summaries: sample summaries split out of details payloads
 */

import Dexie, { RangeSet } from "dexie";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { LogHandle } from "@tsmono/inspect-common";
import { testEvalSpec, testScore } from "@tsmono/inspect-common/testing";

import {
  testLogDetails,
  testLogPreview,
  testSampleSummary,
} from "../api/testClientApi";
import { LogDetails, LogPreview, SampleSummary } from "../api/types";
import { prepareLogDetails } from "../utils/type-utils";

import { DB_NAME, type LogRecord } from "./schema";
import { OpenDatabase } from "./service";

// Helper function to create test LogSummary
function createTestLogSummary(overrides: Partial<LogPreview> = {}): LogPreview {
  return testLogPreview({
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
}

// Helper function to create test LogInfo
function createTestLogInfo(overrides: Partial<LogDetails> = {}): LogDetails {
  return testLogDetails({
    version: 1,
    status: "success",
    eval: testEvalSpec({
      eval_set_id: "set-1",
      eval_id: "eval-1",
      run_id: "run-1",
      created: "2024-01-01T00:00:00Z",
      task: "test-task",
      task_id: "task-1",
      task_version: 1,
      task_file: "test.py",
      task_display_name: "Test Task",
      task_registry_name: "test",
      solver: null,
      solver_args: {},
      tags: [],
      dataset: {
        name: "test-dataset",
        location: "/test/dataset",
        samples: 10,
        sample_ids: ["1", "2", "3"],
        shuffled: false,
      },
      sandbox: null,
      model: "gpt-4",
      model_base_url: null,
    }),
    results: null,
    error: null,
    ...overrides,
  });
}

// Helper function to create test SampleSummary
function createTestSampleSummary(
  overrides: Partial<SampleSummary> = {}
): SampleSummary {
  return testSampleSummary({
    id: 1,
    epoch: 0,
    input: "test input",
    target: "test target",
    scores: {
      accuracy: testScore({
        value: 0.9,
        answer: null,
        explanation: null,
        metadata: {},
      }),
    },
    ...overrides,
  });
}

describe.each<[string, () => Promise<OpenDatabase>]>([
  ["IndexedDB", () => OpenDatabase.open()],
  ["in memory", () => Promise.resolve(OpenDatabase.openInMemory())],
])("Database Service (%s)", (kind, open) => {
  let databaseService: OpenDatabase;
  // For what only shows through Dexie: its own events and a closed connection.
  const indexedDbTest = test.runIf(kind === "IndexedDB");
  // A `storagemutated` part is `idb://<database>/<table>/<index>`.
  const tablesIn = (parts: object): string[] =>
    Object.keys(parts).map((part) => part.split("/")[3] ?? "");

  // The service ingests seam-prepared payloads; tests write raw LogDetails
  // through the same normalization.
  const writeLogDetails = (details: Record<string, LogDetails>) =>
    databaseService.writeLogDetails(
      Object.fromEntries(
        Object.entries(details).map(([file, payload]) => [
          file,
          prepareLogDetails(payload),
        ])
      )
    );

  beforeEach(async () => {
    databaseService = await open();
  });

  afterEach(async () => {
    // The database name is a constant, so cross-test isolation comes from
    // deleting it outright. close() is idempotent — the error-handling
    // test's early close is fine.
    databaseService.close();
    await Dexie.delete(DB_NAME);
  });

  describe("Log Rows (identity tier)", () => {
    test("should cache and retrieve log files", async () => {
      const testLogRoot: LogHandle[] = [
        {
          name: "/test/logs/eval1.json",

          task: "test-task-1",
          task_id: "task1",
        },
        {
          name: "/test/logs/eval2.json",

          task: "test-task-2",
          task_id: "task2",
        },
      ];

      // Cache the log files
      await databaseService.writeLogs(testLogRoot);

      // Retrieve cached files
      const files = await databaseService.readLogs({ prefix: "/test/logs" });

      expect(files).not.toBeNull();
      expect(files).toHaveLength(2);
      expect(files?.[0]?.name).toBe("/test/logs/eval1.json");
      expect(files?.[0]?.task).toBe("test-task-1");
      // A fresh listing row starts at listed depth.
      expect(files?.[0]?.depth).toBe("listed");
    });

    test("should update existing cached log files", async () => {
      const initialFiles: LogHandle[] = [
        { name: "/test/logs/eval1.json", task: "initial-task" },
      ];
      await databaseService.writeLogs(initialFiles);

      // Update with new data
      const updatedFiles: LogHandle[] = [
        { name: "/test/logs/eval1.json", task: "updated-task" },
        { name: "/test/logs/eval2.json", task: "additional-task" },
      ];
      await databaseService.writeLogs(updatedFiles);
      const files = await databaseService.readLogs({ prefix: "/test/logs" });
      expect(files).toHaveLength(2);
      expect(files?.find((f) => f.name === "/test/logs/eval1.json")?.task).toBe(
        "updated-task"
      );
      expect(files?.find((f) => f.name === "/test/logs/eval2.json")?.task).toBe(
        "additional-task"
      );
    });

    test("a listing does not replace the task a log's header supplied", async () => {
      const file = "/test/logs/eval1.json";
      await databaseService.writeLogs([
        { name: file, task: "from-file-name", task_id: "listed-id", mtime: 1 },
      ]);
      await writeLogDetails({ [file]: createTestLogInfo() });
      const detailed = await databaseService.readLogRow(file);

      await databaseService.writeLogs([
        { name: file, task: "from-file-name", task_id: "listed-id", mtime: 1 },
      ]);

      const row = await databaseService.readLogRow(file);
      expect(row?.task).toBe("test-task");
      expect(row?.task_id).toBe(detailed?.task_id);
    });

    indexedDbTest(
      "re-listing an unchanged row does not rewrite it",
      async () => {
        const handle = { name: "/test/logs/eval1.json", task: "t", mtime: 1 };
        const raw = new Dexie(DB_NAME);
        await raw.open();
        const writtenAt = async () =>
          (await raw.table<LogRecord>("logs").toCollection().first())
            ?.cached_at;
        await databaseService.writeLogs([handle]);
        const first = await writtenAt();
        await new Promise((resolve) => setTimeout(resolve, 5));

        await databaseService.writeLogs([handle]);

        expect(await writtenAt()).toBe(first);
        raw.close();
      }
    );

    test("lists rows with one mtime in path order", async () => {
      await databaseService.writeLogs([
        { name: "/test/logs/b.json", mtime: 1 },
        { name: "/test/logs/c.json", mtime: 2 },
        { name: "/test/logs/a.json", mtime: 1 },
      ]);

      const rows = await databaseService.readLogs({ prefix: "/test/logs" });

      expect(rows?.map((row) => row.name)).toEqual([
        "/test/logs/c.json",
        "/test/logs/a.json",
        "/test/logs/b.json",
      ]);
    });

    test("re-listing preserves a row's depth and content", async () => {
      await databaseService.writeLogPreviews({
        "/test/logs/eval1.json": createTestLogSummary(),
      });

      // The next listing sync upserts the identity tier only, and the task
      // a header supplied outranks the listing's file-name one.
      await databaseService.writeLogs([
        { name: "/test/logs/eval1.json", task: "from-file-name", mtime: 5 },
      ]);

      const row = await databaseService.readLogRow("/test/logs/eval1.json");
      expect(row?.task).toBe(createTestLogSummary().task);
      expect(row?.mtime).toBe(5);
      expect(row?.depth).toBe("previewed");
      expect(row?.status).toBe("success");
    });
  });

  describe("Previewed Tier", () => {
    test("should cache and retrieve log previews as flat row columns", async () => {
      await databaseService.writeLogPreviews({
        "/test/logs/eval1.json": createTestLogSummary({
          eval_id: "eval-1",
          task: "task-1",
        }),
        "/test/logs/eval2.json": createTestLogSummary({
          eval_id: "eval-2",
          task: "task-2",
        }),
      });

      const row1 = await databaseService.readLogRow("/test/logs/eval1.json");
      expect(row1).not.toBeNull();
      expect(row1?.depth).toBe("previewed");
      expect(row1?.eval_id).toBe("eval-1");
      expect(row1?.status).toBe("success");
      expect(row1?.model).toBe("gpt-4");

      const row2 = await databaseService.readLogRow("/test/logs/eval2.json");
      expect(row2?.task).toBe("task-2");
    });

    test("should handle partial cache hits", async () => {
      // Cache only one preview
      await databaseService.writeLogPreviews({
        "/test/logs/eval1.json": createTestLogSummary({ eval_id: "eval-1" }),
      });

      // Request multiple rows
      const cached = await databaseService.readLogRows([
        "/test/logs/eval1.json",
        "/test/logs/eval2.json",
        "/test/logs/eval3.json",
      ]);

      // Should only return the cached one
      expect(Object.keys(cached)).toHaveLength(1);
      expect(cached["/test/logs/eval1.json"]).toBeDefined();
      expect(cached["/test/logs/eval2.json"]).toBeUndefined();
    });
  });

  describe("Detailed Tier", () => {
    test("should cache and retrieve log info with samples", async () => {
      const samples = [
        createTestSampleSummary({ id: 1 }),
        createTestSampleSummary({
          id: 2,
          scores: {
            accuracy: {
              value: 0.85,
              answer: null,
              explanation: null,
              metadata: {},
              history: [],
            },
          },
        }),
      ];

      const logInfo = createTestLogInfo({
        sampleSummaries: samples,
      });

      // Ingest the payload (split: detailed row tier + summary rows)
      await writeLogDetails({
        "/test/logs/eval1.json": logInfo,
      });

      // Retrieve the stored header off the row
      const row = await databaseService.readLogRow("/test/logs/eval1.json");
      expect(row?.depth).toBe("detailed");

      const cached = row?.header;
      expect(cached).toBeDefined();
      expect(cached?.eval.eval_id).toBe("eval-1");
      expect(cached).not.toHaveProperty("sampleSummaries");
      expect(cached?.sampleCount).toBe(2);

      const rows = await databaseService.readSampleSummaries({
        file: "/test/logs/eval1.json",
      });
      expect(rows).toHaveLength(2);
      expect(rows[0]?.summary.id).toBe(1);
    });

    test("should return null for a non-cached log row", async () => {
      const row = await databaseService.readLogRow(
        "/test/logs/nonexistent.json"
      );
      expect(row).toBeNull();
    });
  });

  describe("readLog", () => {
    test("reads a log's row with the samples stored with it", async () => {
      const file = "/test/logs/eval1.json";
      await writeLogDetails({
        [file]: createTestLogInfo({
          sampleSummaries: [createTestSampleSummary({ id: 1 })],
        }),
        "/test/logs/eval2.json": createTestLogInfo({
          sampleSummaries: [createTestSampleSummary({ id: 2 })],
        }),
      });

      const stored = await databaseService.readLog(file);

      expect(stored.row).toEqual(await databaseService.readLogRow(file));
      expect(stored.summaries.map((summary) => summary.id)).toEqual([1]);
    });

    test("reads nothing for a log it does not hold", async () => {
      expect(await databaseService.readLog("/test/logs/none.json")).toEqual({
        row: null,
        summaries: [],
      });
    });
  });

  describe("Sample Summaries Store", () => {
    test("should split sample summaries into their own rows at ingestion", async () => {
      const samples = [
        createTestSampleSummary({ id: 1, completed: true }),
        createTestSampleSummary({ id: 2, completed: false }),
        createTestSampleSummary({ id: 3, error: "timeout" }),
      ];

      await writeLogDetails({
        "/test/logs/eval1.json": createTestLogInfo({
          sampleSummaries: samples,
        }),
      });

      const rows = await databaseService.readSampleSummaries({
        file: "/test/logs/eval1.json",
      });

      expect(rows).toHaveLength(3);
      expect(rows[0]?.summary.id).toBe(1);
      expect(rows[1]?.summary.completed).toBe(false);
      expect(rows[2]?.summary.error).toBe("timeout");
    });

    test("should return empty array for file without cached info", async () => {
      const rows = await databaseService.readSampleSummaries({
        file: "/test/logs/nonexistent.json",
      });
      expect(rows).toEqual([]);
    });

    test("should read sample summaries across files by prefix", async () => {
      await writeLogDetails({
        "/test/logs/eval1.json": createTestLogInfo({
          sampleSummaries: [
            createTestSampleSummary({ id: 1 }),
            createTestSampleSummary({ id: 2 }),
          ],
        }),
        "/test/logs/sub/eval2.json": createTestLogInfo({
          sampleSummaries: [createTestSampleSummary({ id: 3 })],
        }),
      });

      const all = await databaseService.readSampleSummaries({
        prefix: "/test/logs/",
      });
      expect(all).toHaveLength(3);

      const sub = await databaseService.readSampleSummaries({
        prefix: "/test/logs/sub",
      });
      expect(sub).toHaveLength(1);
      expect(sub[0]?.summary.id).toBe(3);
    });

    test("reads samples by file, and a file's samples in its database's order", async () => {
      // Numeric ids before text ones, then epoch.
      const keyOrder = [
        ["a", 2, 1],
        ["a", 2, 2],
        ["a", 10, 1],
        ["a", "a", 1],
        ["a", "b", 1],
        ["b", 1, 1],
      ];
      const logOrder = [
        ["a", "b", 1],
        ["a", 10, 1],
        ["a", "a", 1],
        ["a", 2, 2],
        ["a", 2, 1],
        ["b", 1, 1],
      ];
      const sample = (id: string | number, epoch: number) =>
        createTestSampleSummary({ id, epoch });
      await writeLogDetails({
        "/test/logs/b.json": createTestLogInfo({
          sampleSummaries: [sample(1, 1)],
        }),
        "/test/logs/a.json": createTestLogInfo({
          sampleSummaries: [
            sample("b", 1),
            sample(10, 1),
            sample("a", 1),
            sample(2, 2),
            sample(2, 1),
          ],
        }),
      });

      const stored = await databaseService.readSampleSummaries({
        prefix: "/test/logs",
      });

      expect(
        stored.map((record) => [
          record.file_path.slice(-6, -5),
          record.id,
          record.epoch,
        ])
      ).toEqual(kind === "IndexedDB" ? keyOrder : logOrder);
    });

    test("keeps a numeric id apart from the same id as text", async () => {
      const file = "/test/logs/eval1.json";
      await writeLogDetails({
        [file]: createTestLogInfo({
          sampleSummaries: [
            createTestSampleSummary({ id: 1 }),
            createTestSampleSummary({ id: "1" }),
          ],
        }),
      });

      const stored = await databaseService.readSampleSummaries({ file });

      expect(stored.map((record) => record.id)).toEqual([1, "1"]);
    });

    test("keeps samples whose ids differ only in sign of infinity", async () => {
      const file = "/test/logs/eval1.json";
      await writeLogDetails({
        [file]: createTestLogInfo({
          sampleSummaries: [
            createTestSampleSummary({ id: -Infinity }),
            createTestSampleSummary({ id: Infinity }),
          ],
        }),
      });

      const stored = await databaseService.readSampleSummaries({ file });

      expect(stored.map((record) => record.id)).toEqual([-Infinity, Infinity]);
    });

    test("re-ingestion replaces a file's summary rows", async () => {
      await writeLogDetails({
        "/test/logs/eval1.json": createTestLogInfo({
          sampleSummaries: [
            createTestSampleSummary({ id: 1 }),
            createTestSampleSummary({ id: 2 }),
          ],
        }),
      });
      await writeLogDetails({
        "/test/logs/eval1.json": createTestLogInfo({
          sampleSummaries: [createTestSampleSummary({ id: 1 })],
        }),
      });

      const rows = await databaseService.readSampleSummaries({
        file: "/test/logs/eval1.json",
      });
      expect(rows).toHaveLength(1);
    });

    test("point-reads a completed summary across string and numeric ids", async () => {
      const file = "/test/logs/eval1.json";
      await writeLogDetails({
        [file]: createTestLogInfo({
          sampleSummaries: [
            createTestSampleSummary({ id: 1, epoch: 2, completed: true }),
            createTestSampleSummary({
              id: "other",
              epoch: 2,
              completed: false,
            }),
          ],
        }),
      });

      expect(
        await databaseService.hasCompletedSampleSummary(file, "1", 2)
      ).toBe(true);
      expect(await databaseService.hasCompletedSampleSummary(file, 1, 2)).toBe(
        true
      );
      expect(
        await databaseService.hasCompletedSampleSummary(file, "other", 2)
      ).toBe(false);
      expect(
        await databaseService.hasCompletedSampleSummary(file, "missing", 2)
      ).toBe(false);
      expect(
        await databaseService.hasCompletedSampleSummary(file, "1", 1)
      ).toBe(false);
    });
  });

  describe("Cache Statistics and Management", () => {
    test("should return cache statistics", async () => {
      const stats = await databaseService.getCacheStats({
        prefix: "/test/logs",
      });

      expect(stats.logFiles).toBe(0);
      expect(stats.logSummaries).toBe(0);
      expect(stats.logHeaders).toBe(0);
      expect(stats.sampleSummaries).toBe(0);
    });

    test("should clear all caches", async () => {
      // Build one row up through every tier
      await databaseService.writeLogs([
        { name: "/test/logs/eval1.json", task: "task-1", task_id: "task1" },
      ]);

      await databaseService.writeLogPreviews({
        "/test/logs/eval1.json": createTestLogSummary(),
      });

      await writeLogDetails({
        "/test/logs/eval1.json": createTestLogInfo({
          sampleSummaries: [createTestSampleSummary()],
        }),
      });

      const stats1 = await databaseService.getCacheStats({
        prefix: "/test/logs",
      });
      // One unified row, now at detailed depth: it counts as a log file, as
      // previewed-or-deeper (logSummaries) and as detailed (logHeaders).
      expect(stats1.logFiles).toBe(1);
      expect(stats1.logSummaries).toBe(1);
      expect(stats1.logHeaders).toBe(1);
      expect(stats1.sampleSummaries).toBe(1);

      // Clear all caches
      await databaseService.clearScope({ prefix: "/test/logs" });

      const stats2 = await databaseService.getCacheStats({
        prefix: "/test/logs",
      });
      expect(stats2.logFiles).toBe(0);
      expect(stats2.logSummaries).toBe(0);
      expect(stats2.logHeaders).toBe(0);
      expect(stats2.sampleSummaries).toBe(0);
    });

    test("counts logSummaries as previewed-or-deeper and logHeaders as detailed", async () => {
      await databaseService.writeLogs([{ name: "/test/logs/listed.json" }]);
      await databaseService.writeLogPreviews({
        "/test/logs/previewed.json": createTestLogSummary(),
      });
      await writeLogDetails({
        "/test/logs/detailed.json": createTestLogInfo(),
      });

      const stats = await databaseService.getCacheStats({
        prefix: "/test/logs",
      });
      expect(stats.logFiles).toBe(3);
      expect(stats.logSummaries).toBe(2); // previewed + detailed
      expect(stats.logHeaders).toBe(1); // detailed only
    });

    test("should count sample summaries correctly", async () => {
      // Cache multiple log info with different number of samples
      await writeLogDetails({
        "/test/logs/eval1.json": createTestLogInfo({
          sampleSummaries: [
            createTestSampleSummary({ id: 1 }),
            createTestSampleSummary({ id: 2 }),
          ],
        }),
        "/test/logs/eval2.json": createTestLogInfo({
          sampleSummaries: [
            createTestSampleSummary({ id: 3 }),
            createTestSampleSummary({ id: 4 }),
            createTestSampleSummary({ id: 5 }),
          ],
        }),
      });

      const stats = await databaseService.getCacheStats({
        prefix: "/test/logs",
      });
      expect(stats.sampleSummaries).toBe(5); // Total samples across both files
    });
  });

  describe("onLogRowsChanged", () => {
    const file = "/test/logs/eval1.json";

    test("reports a commit that wrote log rows", async () => {
      const changed = vi.fn();
      const stop = databaseService.onLogRowsChanged(changed);

      await databaseService.writeLogs([{ name: file, mtime: 1 }]);

      await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
      stop();
    });

    test("does not report writes that leave log rows as they were", async () => {
      await databaseService.writeLogs([{ name: file, mtime: 1 }]);
      const changed = vi.fn();
      const stop = databaseService.onLogRowsChanged(changed);

      await databaseService.writeLogs([{ name: file, mtime: 1 }]);
      await databaseService.touchSyncScope("/test/logs");

      // Events arrive in commit order, so any for the writes above come first.
      await databaseService.writeLogs([{ name: file, mtime: 2 }]);
      await vi.waitFor(() => expect(changed).toHaveBeenCalled());
      expect(changed).toHaveBeenCalledTimes(1);
      stop();
    });

    test("does not report keyed writes that name no stored rows", async () => {
      await databaseService.writeLogs([{ name: file, mtime: 1 }]);
      const changed = vi.fn();
      const stop = databaseService.onLogRowsChanged(changed);

      await databaseService.resetDepth(["/test/logs/new.json"]);
      await databaseService.writeLogPreviews({});

      await databaseService.writeLogs([{ name: file, mtime: 2 }]);
      await vi.waitFor(() => expect(changed).toHaveBeenCalled());
      expect(changed).toHaveBeenCalledTimes(1);
      stop();
    });

    indexedDbTest(
      "reports Dexie's catch-all after a page comes back from the back/forward cache",
      () => {
        const changed = vi.fn();
        const stop = databaseService.onLogRowsChanged(changed);

        Dexie.on("storagemutated").fire({ all: new RangeSet(-Infinity, [[]]) });

        expect(changed).toHaveBeenCalledTimes(1);
        stop();
      }
    );

    test("a file's samples are gone by the time its row is reported cleared", async () => {
      await writeLogDetails({
        [file]: createTestLogInfo({
          sampleSummaries: [createTestSampleSummary()],
        }),
      });
      const samplesWhenReported: Promise<unknown>[] = [];
      const stop = databaseService.onLogRowsChanged(() => {
        samplesWhenReported.push(databaseService.readSampleSummaries({ file }));
      });

      await databaseService.clearCacheForFile(file);

      await vi.waitFor(() => expect(samplesWhenReported).toHaveLength(1));
      expect(await samplesWhenReported[0]).toEqual([]);
      stop();
    });

    indexedDbTest(
      "a file clear commits its row and its samples together",
      async () => {
        await writeLogDetails({ [file]: createTestLogInfo() });
        const commits: string[][] = [];
        const record = (parts: object) => {
          commits.push(tablesIn(parts));
        };
        Dexie.on("storagemutated", record);

        await databaseService.clearCacheForFile(file);
        await databaseService.readLogRow(file);
        Dexie.on("storagemutated").unsubscribe(record);

        expect(commits).toHaveLength(1);
        expect(new Set(commits[0])).toEqual(
          new Set(["logs", "sample_summaries"])
        );
      }
    );

    test("stops reporting once unsubscribed", async () => {
      const changed = vi.fn();
      databaseService.onLogRowsChanged(changed)();

      await databaseService.writeLogs([{ name: file, mtime: 1 }]);
      await databaseService.readLogRow(file);

      expect(changed).not.toHaveBeenCalled();
    });
  });

  describe("applyListing", () => {
    const scope = { prefix: "/test/logs" };
    const gone = "/test/logs/gone.json";
    const changed = "/test/logs/changed.json";
    const added = "/test/logs/added.json";

    const withSample = () =>
      createTestLogInfo({ sampleSummaries: [createTestSampleSummary()] });
    const storeTwoDetailedLogs = () =>
      writeLogDetails({ [gone]: withSample(), [changed]: withSample() });

    const samplesOf = (file: string) =>
      databaseService.readSampleSummaries({ file });

    const applyAndRead = async () => {
      await databaseService.applyListing(scope, {
        deleted: [gone],
        invalidated: [changed, added],
        listing: [
          { name: changed, mtime: 2 },
          { name: added, mtime: 3 },
        ],
      });
      return databaseService.readLogs(scope);
    };

    test("drops deleted files, resets changed ones and lists new ones, as one change", async () => {
      await storeTwoDetailedLogs();
      const committed = vi.fn();
      const stop = databaseService.onLogRowsChanged(committed);

      const rows = await applyAndRead().finally(stop);

      expect(rows?.map((row) => [row.name, row.depth])).toEqual([
        [added, "listed"],
        [changed, "listed"],
      ]);
      expect(await databaseService.readLogRow(gone)).toBeNull();
      expect(await samplesOf(gone)).toEqual([]);
      expect(await samplesOf(changed)).toEqual([]);
      expect(
        (await databaseService.getSyncScope(scope.prefix))?.last_synced
      ).toBeDefined();
      expect(committed).toHaveBeenCalledTimes(1);
    });

    indexedDbTest("writes every table in one commit", async () => {
      await storeTwoDetailedLogs();
      const commits: string[][] = [];
      const record = (parts: object) => {
        commits.push(tablesIn(parts));
      };
      Dexie.on("storagemutated", record);

      await applyAndRead().finally(() =>
        Dexie.on("storagemutated").unsubscribe(record)
      );

      expect(commits).toHaveLength(1);
      expect(new Set(commits[0])).toEqual(
        new Set(["logs", "sample_summaries", "sync_scopes"])
      );
    });

    test("leaves the database as it was when a step fails", async () => {
      await storeTwoDetailedLogs();

      // Two new rows under one name break the table's unique path index.
      await expect(
        databaseService.applyListing(scope, {
          deleted: [gone],
          invalidated: [changed],
          listing: [{ name: added }, { name: added }],
        })
      ).rejects.toThrow();

      expect((await databaseService.readLogRow(gone))?.depth).toBe("detailed");
      expect((await databaseService.readLogRow(changed))?.depth).toBe(
        "detailed"
      );
      expect(await samplesOf(changed)).not.toEqual([]);
    });

    test("without a listing, only drops and resets", async () => {
      await storeTwoDetailedLogs();

      await databaseService.applyListing(scope, {
        deleted: [gone],
        invalidated: [changed],
      });

      expect(await databaseService.readLogRow(gone)).toBeNull();
      expect((await databaseService.readLogRow(changed))?.depth).toBe("listed");
      expect(await databaseService.getSyncScope(scope.prefix)).toBeUndefined();
    });
  });

  describe("Concurrent writes", () => {
    const file = "/test/logs/eval1.json";

    // Each writer starts before the details write, so an unfenced
    // read-then-put reads the pre-details row and puts it back afterwards.
    test.each<[string, () => Promise<void>]>([
      [
        "writeLogPreviews",
        () =>
          databaseService.writeLogPreviews({ [file]: createTestLogSummary() }),
      ],
      [
        "writeLogs",
        () => databaseService.writeLogs([{ name: file, mtime: 2 }]),
      ],
    ])(
      "%s racing a details write keeps the details columns",
      async (_, write) => {
        await databaseService.writeLogs([{ name: file, mtime: 1 }]);

        await Promise.all([
          write(),
          writeLogDetails({ [file]: createTestLogInfo() }),
        ]);

        const row = await databaseService.readLogRow(file);
        expect(row?.depth).toBe("detailed");
        expect(row?.header).toBeDefined();
      }
    );
  });

  describe("Unified Database Scoping", () => {
    test("reads and clears are isolated per scope", async () => {
      await databaseService.writeLogs([
        { name: "/logs/a.eval" },
        { name: "/logs/important/b.eval" },
        { name: "/other/c.eval" },
      ]);

      // A nested dir's rows are visible to both the parent and the nested
      // scope — replicated once, shared.
      expect(await databaseService.readLogs({ prefix: "/logs" })).toHaveLength(
        2
      );
      expect(
        await databaseService.readLogs({ prefix: "/logs/important" })
      ).toHaveLength(1);

      await databaseService.clearScope({ prefix: "/logs" });
      expect(await databaseService.readLogs({ prefix: "/logs" })).toHaveLength(
        0
      );
      expect(await databaseService.readLogs({ prefix: "/other" })).toHaveLength(
        1
      );
    });

    test("scope prefixes are boundary-safe", async () => {
      await databaseService.writeLogs([
        { name: "/logs/important/a.eval" },
        { name: "/logs/important-2/b.eval" },
      ]);

      const files = await databaseService.readLogs({
        prefix: "/logs/important",
      });
      expect(files?.map((f) => f.name)).toEqual(["/logs/important/a.eval"]);
    });

    test("sync scopes record activation and listing syncs", async () => {
      await databaseService.touchSyncScope("/logs");
      let stats = await databaseService.getSyncScope("/logs");
      expect(stats?.last_accessed).toBeDefined();
      expect(stats?.last_synced).toBeUndefined();

      await databaseService.markScopeSynced("/logs");
      stats = await databaseService.getSyncScope("/logs");
      expect(stats?.last_synced).toBeDefined();

      await databaseService.clearScope({ prefix: "/logs" });
      expect(await databaseService.getSyncScope("/logs")).toBeUndefined();
    });

    test("clearAllData wipes every scope's rows and sync records", async () => {
      await databaseService.writeLogs([
        { name: "/logs/a.eval" },
        { name: "/other/b.eval" },
      ]);
      await databaseService.markScopeSynced("/logs");

      await databaseService.clearAllData();

      expect(await databaseService.readLogs({ prefix: "/logs" })).toHaveLength(
        0
      );
      expect(await databaseService.readLogs({ prefix: "/other" })).toHaveLength(
        0
      );
      expect(await databaseService.getSyncScope("/logs")).toBeUndefined();
    });

    test("clearScope sweeps nested scopes' sync records with their rows", async () => {
      await databaseService.markScopeSynced("/logs");
      await databaseService.markScopeSynced("/logs/important");
      await databaseService.markScopeSynced("/logs-other");

      await databaseService.clearScope({ prefix: "/logs" });

      expect(await databaseService.getSyncScope("/logs")).toBeUndefined();
      expect(
        await databaseService.getSyncScope("/logs/important")
      ).toBeUndefined();
      // Boundary-safe: a sibling '-suffix' scope survives.
      expect(
        (await databaseService.getSyncScope("/logs-other"))?.last_synced
      ).toBeDefined();
    });
  });

  describe("Depth Reset (invalidation)", () => {
    test("resetDepth keeps identity but drops content and summaries", async () => {
      await databaseService.writeLogs([
        { name: "/test/logs/eval1.json", task: "task-1", mtime: 42 },
      ]);
      await writeLogDetails({
        "/test/logs/eval1.json": createTestLogInfo({
          sampleSummaries: [createTestSampleSummary()],
        }),
      });
      await databaseService.resetDepth(["/test/logs/eval1.json"]);

      const row = await databaseService.readLogRow("/test/logs/eval1.json");
      expect(row?.name).toBe("/test/logs/eval1.json");
      // The detailed tier refreshed task from the payload before the reset.
      expect(row?.task).toBe("test-task");
      expect(row?.mtime).toBe(42);
      expect(row?.depth).toBe("listed");
      expect(row?.header).toBeUndefined();

      const summaries = await databaseService.readSampleSummaries({
        file: "/test/logs/eval1.json",
      });
      expect(summaries).toEqual([]);
    });
  });

  describe("Error Handling", () => {
    indexedDbTest(
      "should handle cache retrieval errors gracefully",
      async () => {
        // Close the underlying connection to make reads fail (Dexie rejects
        // on a closed connection)
        databaseService.close();

        const result = await databaseService.readLogs({ prefix: "/test/logs" });
        expect(result).toBeNull();
      }
    );
  });
});

describe("an in-memory database", () => {
  const file = "/test/logs/eval1.json";

  test("starts empty, whatever another one holds", async () => {
    await OpenDatabase.openInMemory().writeLogs([{ name: file, mtime: 1 }]);

    expect(await OpenDatabase.openInMemory().readLogRow(file)).toBeNull();
  });

  test("reports its own commits, and not another database's", async () => {
    const memory = OpenDatabase.openInMemory();
    const changed = vi.fn();
    memory.onLogRowsChanged(changed);

    await OpenDatabase.openInMemory().writeLogs([{ name: file, mtime: 1 }]);
    expect(changed).not.toHaveBeenCalled();

    await memory.writeLogs([{ name: file, mtime: 1 }]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  test("a listener that throws neither fails the write nor silences the others", async () => {
    const memory = OpenDatabase.openInMemory();
    const [before, after] = [vi.fn(), vi.fn()];
    memory.onLogRowsChanged(before);
    memory.onLogRowsChanged(() => {
      throw new Error("listener failed");
    });
    memory.onLogRowsChanged(after);

    await memory.writeLogs([{ name: file, mtime: 1 }]);

    expect(before).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    expect((await memory.readLogRow(file))?.mtime).toBe(1);
  });

  test("keeps every sample a log lists, even two that share an id and epoch", async () => {
    const memory = OpenDatabase.openInMemory();
    const twice = [
      createTestSampleSummary({ id: 1, epoch: 1, input: "first" }),
      createTestSampleSummary({ id: 1, epoch: 1, input: "second" }),
    ];
    await memory.writeLogDetails({
      [file]: prepareLogDetails(createTestLogInfo({ sampleSummaries: twice })),
    });

    const stored = await memory.readSampleSummaries({ file });

    expect(stored.map((record) => record.summary.input)).toEqual([
      "first",
      "second",
    ]);
  });

  test("finds a completed sample whose id is not a number that can be a stored key", async () => {
    const memory = OpenDatabase.openInMemory();
    await memory.writeLogDetails({
      [file]: prepareLogDetails(
        createTestLogInfo({
          sampleSummaries: [createTestSampleSummary({ id: NaN, epoch: 1 })],
        })
      ),
    });

    expect(await memory.hasCompletedSampleSummary(file, NaN, 1)).toBe(true);
    expect(await memory.hasCompletedSampleSummary(file, "NaN", 1)).toBe(true);
    expect(await memory.hasCompletedSampleSummary(file, "other", 1)).toBe(
      false
    );
  });
});
