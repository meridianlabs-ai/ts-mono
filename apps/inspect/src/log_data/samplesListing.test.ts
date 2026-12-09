// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import Dexie from "dexie";
import { createElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { testEvalSpec } from "@tsmono/inspect-common/testing";

import { LogDetails, SampleSummary } from "../client/api/types";
import { DB_NAME, OpenDatabase } from "../client/database";
import { queryClient } from "../state/queryClient";

import { acquireDatabase, releaseDatabase } from "./databaseInstance";
import { applyListing, writeDetails } from "./logsContent";
import { useSamplesListing } from "./samplesListing";
import {
  listingChange,
  testLogDetails,
  testSampleSummary,
} from "./testFixtures";

const LOG_DIR = "/logs";
const FILE_A = "/logs/2026-01-01T00-00-00_task-a_A.eval";
const FILE_B = "/logs/sub/2026-01-02T00-00-00_task-b_B.eval";

const summary = (
  id: string,
  overrides: Partial<SampleSummary> = {}
): SampleSummary =>
  testSampleSummary({
    id,
    input: `input-${id}`,
    target: `target-${id}`,
    ...overrides,
  });

const payload = (
  file: string,
  status: LogDetails["status"],
  sampleSummaries: SampleSummary[]
): LogDetails =>
  testLogDetails({
    status,
    eval: testEvalSpec({
      eval_id: `eval-${file}`,
      run_id: `run-${file}`,
      created: "2026-01-01T00:00:00Z",
      task: "task",
      task_id: `tid-${file}`,
      task_version: 1,
      model: "mockllm/model",
    }),
    sampleSummaries,
  });

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client: queryClient }, children);

let db: OpenDatabase;

beforeEach(async () => {
  db = await acquireDatabase();
});

afterEach(async () => {
  await releaseDatabase();
  // The database name is a constant — cross-test isolation comes from
  // deleting it outright.
  await Dexie.delete(DB_NAME);
  queryClient.clear();
});

describe("details ingestion (sink split)", () => {
  it("splits a payload into a header row and summary rows", async () => {
    await writeDetails(db, LOG_DIR, {
      [FILE_A]: payload(FILE_A, "started", [
        summary("s1"),
        summary("s2", { error: "boom", limit: "time" }),
      ]),
    });

    const row = await db.readLogRow(FILE_A);
    expect(row).not.toBeNull();
    expect(row?.depth).toBe("detailed");
    expect(row?.header).not.toHaveProperty("sampleSummaries");
    expect(row?.header?.sampleCount).toBe(2);
    expect(row?.header?.sampleErrorCount).toBe(1);
    expect(row?.header?.sampleLimits).toEqual(["time"]);

    const rows = await db.readSampleSummaries({ file: FILE_A });
    expect(rows.map((row) => row.summary.id).sort()).toEqual(["s1", "s2"]);
  });

  it("re-ingestion replaces the file's summary rows (mid-run append)", async () => {
    await writeDetails(db, LOG_DIR, {
      [FILE_A]: payload(FILE_A, "started", [summary("s1")]),
    });
    await writeDetails(db, LOG_DIR, {
      [FILE_A]: payload(FILE_A, "started", [
        summary("s1", { completed: true }),
        summary("s2"),
      ]),
    });

    const rows = await db.readSampleSummaries({ file: FILE_A });
    expect(rows.map((row) => row.summary.id).sort()).toEqual(["s1", "s2"]);
    const logRow = await db.readLogRow(FILE_A);
    expect(logRow?.header?.sampleCount).toBe(2);
  });

  it("a deleted file's summary rows are removed", async () => {
    await writeDetails(db, LOG_DIR, {
      [FILE_A]: payload(FILE_A, "success", [summary("s1")]),
    });
    await applyListing(db, LOG_DIR, listingChange({ deleted: [FILE_A] }));
    const rows = await db.readSampleSummaries({ file: FILE_A });
    expect(rows).toEqual([]);
  });
});

describe("useSamplesListing", () => {
  it("rows appear after ingestion and update on re-ingestion, never emptying between settles", async () => {
    const observedLengths: number[] = [];
    const { result } = renderHook(
      () => {
        const rows = useSamplesListing({
          logDir: LOG_DIR,
          scope: { prefix: LOG_DIR },
        });
        // A render without settled data shows an empty list — count it as 0
        // so the no-flash invariant below covers loading states too.
        observedLengths.push(rows.data?.length ?? 0);
        return rows;
      },
      { wrapper }
    );

    await writeDetails(db, LOG_DIR, {
      [FILE_A]: payload(FILE_A, "started", [summary("s1"), summary("s2")]),
    });
    await waitFor(() => expect(result.current.data).toHaveLength(2));
    expect(result.current.data?.[0]?.log.status).toBe("started");

    await writeDetails(db, LOG_DIR, {
      [FILE_A]: payload(FILE_A, "success", [
        summary("s1"),
        summary("s2"),
        summary("s3"),
      ]),
    });
    await waitFor(() => expect(result.current.data).toHaveLength(3));
    expect(result.current.data?.[0]?.log.status).toBe("success");

    // Once rows have landed, no render may see an empty list again.
    const firstNonEmpty = observedLengths.findIndex((length) => length > 0);
    expect(firstNonEmpty).toBeGreaterThanOrEqual(0);
    expect(
      observedLengths.slice(firstNonEmpty).every((length) => length > 0)
    ).toBe(true);
  });

  it("prefix scope: aggregates files under the prefix and picks up newly ingested files", async () => {
    await writeDetails(db, LOG_DIR, {
      [FILE_A]: payload(FILE_A, "success", [summary("a1")]),
    });

    const { result } = renderHook(
      () => useSamplesListing({ logDir: LOG_DIR, scope: { prefix: "/logs" } }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.data).toHaveLength(1));

    await writeDetails(db, LOG_DIR, {
      [FILE_B]: payload(FILE_B, "success", [summary("b1"), summary("b2")]),
    });
    await waitFor(() => expect(result.current.data).toHaveLength(3));

    const byFile = new Map(
      (result.current.data ?? []).map((row) => [
        `${row.logFile}:${row.summary.id}`,
        row,
      ])
    );
    expect(byFile.has(`${FILE_A}:a1`)).toBe(true);
    expect(byFile.has(`${FILE_B}:b2`)).toBe(true);
    // Log context is joined in the query — consumers never join by name.
    expect(byFile.get(`${FILE_A}:a1`)?.log.task).toBe("task");
    expect(byFile.get(`${FILE_A}:a1`)?.log.created).toBe(
      "2026-01-01T00:00:00Z"
    );
  });

  it("marks the samples of a retried run, which a neighbour with no samples can decide", async () => {
    const retried = "/logs/2026-01-01T00-00-00_task_A.eval";
    const rerun = "/logs/2026-01-02T00-00-00_task_B.eval";
    const sameTask = (file: string, sampleSummaries: SampleSummary[]) => ({
      ...payload(file, "success", sampleSummaries),
      eval: { ...payload(file, "success", []).eval, task_id: "shared" },
    });
    await writeDetails(db, LOG_DIR, {
      [retried]: sameTask(retried, [summary("a1")]),
      [rerun]: sameTask(rerun, []),
    });
    await writeDetails(db, LOG_DIR, {
      [FILE_B]: payload(FILE_B, "success", [summary("b1")]),
    });

    const { result } = renderHook(
      () => useSamplesListing({ logDir: LOG_DIR, scope: { prefix: "/logs" } }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.data).toHaveLength(2));

    const retriedOf = (file: string) =>
      result.current.data?.find((row) => row.logFile === file)?.log.retried;
    expect(retriedOf(retried)).toBe(true);
    expect(retriedOf(FILE_B)).toBe(false);
  });

  it("prefix scope excludes files outside the prefix", async () => {
    await writeDetails(db, LOG_DIR, {
      [FILE_A]: payload(FILE_A, "success", [summary("a1")]),
      [FILE_B]: payload(FILE_B, "success", [summary("b1")]),
    });

    const { result } = renderHook(
      () =>
        useSamplesListing({ logDir: LOG_DIR, scope: { prefix: "/logs/sub" } }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(result.current.data?.[0]?.logFile).toBe(FILE_B);
  });
});
