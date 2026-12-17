// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import Dexie from "dexie";
import { createElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { testEvalSpec } from "@tsmono/inspect-common/testing";

import {
  LogDetails,
  PendingSampleResponse,
  SampleSummary,
} from "../client/api/types";
import { DB_NAME } from "../client/database";
import { queryClient } from "../state/queryClient";
import { startTestApp } from "../test/testApp";

import { acquireDatabase, releaseDatabase } from "./databaseInstance";
import { fetchEngine } from "./fetchEngine";
import { useLogHeader } from "./log";
import { pendingSamplesKey } from "./pendingSamples";
import {
  activateFetchEngine,
  deactivateFetchEngine,
} from "./replicationControl";
import { mergeSampleSummaries, useSampleSummaries } from "./sampleSummaries";
import {
  testClientAPI,
  testLogDetails,
  testSampleSummary,
} from "./testFixtures";

describe("mergeSampleSummaries", () => {
  test("keeps pending-only completed samples on the streaming path", () => {
    const result = mergeSampleSummaries(
      [],
      [createSampleSummary({ completed: true })]
    );

    expect(result).toHaveLength(1);
    const merged = result[0];
    if (merged === undefined) throw new Error("expected a merged summary");
    expect(merged.completed).toBe(false);
  });

  test("prefers log summaries over pending summaries for the same sample", () => {
    const logSummary = createSampleSummary({
      input: "from log",
      completed: true,
    });
    const pendingSummary = createSampleSummary({
      input: "from pending",
      completed: false,
    });

    expect(mergeSampleSummaries([logSummary], [pendingSummary])).toEqual([
      logSummary,
    ]);
  });

  test("preserves completed:true for pending samples that errored before any work", () => {
    const result = mergeSampleSummaries(
      [],
      [
        createSampleSummary({
          id: "errored-before-start",
          completed: true,
          error: "RuntimeError: server.py exited before becoming ready",
        }),
      ]
    );

    expect(result).toHaveLength(1);
    const merged = result[0];
    if (merged === undefined) throw new Error("expected a merged summary");
    expect(merged.completed).toBe(true);
    expect(merged.error).toBe(
      "RuntimeError: server.py exited before becoming ready"
    );
  });
});

const createSampleSummary = (
  overrides: Partial<SampleSummary> = {}
): SampleSummary =>
  testSampleSummary({
    id: "it_has_begun (hard)",
    target: "target",
    ...overrides,
  });

describe("useSampleSummaries during a running eval", () => {
  const LOG_DIR = "/logs";
  const FILE = "run.eval";

  // Mutable "server" state the fake api serves from — tests advance the run
  // by reassigning these between poll ticks. `serverInfo.size` is the log
  // file's stat: it grows when a flush becomes readable (the zip is
  // append-only mid-run), independently of the buffer's etag.
  let serverDetails: LogDetails;
  let serverBuffer: { etag: string; samples: SampleSummary[] };
  let serverInfo: { size: number };

  const details = (sampleSummaries: SampleSummary[]): LogDetails =>
    testLogDetails({
      status: "started",
      eval: testEvalSpec({
        eval_id: "eval-run",
        run_id: "run-run",
        created: "2026-01-01T00:00:00Z",
        task: "task",
        task_id: "tid-run",
        task_version: 1,
        model: "mockllm/model",
      }),
      sampleSummaries,
    });

  const api = testClientAPI({
    get_log_details: vi.fn(() => Promise.resolve(serverDetails)),
    get_log_info: vi.fn(() => Promise.resolve(serverInfo)),
    get_log_pending_samples: vi.fn(
      (_file: string, etag?: string): Promise<PendingSampleResponse> =>
        Promise.resolve(
          etag === serverBuffer.etag
            ? { status: "NotModified" }
            : {
                status: "OK",
                pendingSamples: {
                  samples: serverBuffer.samples,
                  refresh: 2,
                  etag: serverBuffer.etag,
                },
              }
        )
    ),
  });

  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);

  beforeEach(async () => {
    await acquireDatabase();
    // What <AppConfigGate> and <FetchEngineController> do: resolve the
    // config, then start the engine from it (acquisition paths only await
    // readiness).
    activateFetchEngine(
      startTestApp({ api, logDir: LOG_DIR, singleFileMode: false })
    );
  });

  afterEach(async () => {
    cleanup();
    deactivateFetchEngine();
    fetchEngine.stop();
    await releaseDatabase();
    await Dexie.delete(DB_NAME);
    queryClient.clear();
    vi.clearAllMocks();
  });

  test("a log switch never hands back the previous log's summaries", async () => {
    serverDetails = details([createSampleSummary({ id: "s1" })]);
    serverBuffer = { etag: "e1", samples: [] };
    serverInfo = { size: 100 };
    // The next log's details never arrive, so the listing keeps the previous
    // log's rows as placeholder data.
    vi.mocked(api.get_log_details).mockImplementation((file: string) =>
      file === "other.eval"
        ? new Promise<LogDetails>(() => {})
        : Promise.resolve(serverDetails)
    );

    const { result, rerender } = renderHook(
      ({ file }: { file: string }) => useSampleSummaries(LOG_DIR, file),
      { wrapper, initialProps: { file: FILE } }
    );
    await waitFor(
      () => expect(result.current.data?.map((s) => s.id)).toEqual(["s1"]),
      { timeout: 3000 }
    );

    rerender({ file: "other.eval" });
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toBeUndefined();
  });

  test("a poll tick surfaces newly flushed summaries alongside the buffer", async () => {
    // The run begins: nothing flushed to the log yet, sample 1 in the buffer.
    serverDetails = details([]);
    serverBuffer = {
      etag: "e1",
      samples: [createSampleSummary({ id: "s1", completed: false })],
    };
    serverInfo = { size: 100 };

    const shown: (string | number)[][] = [];
    const { result } = renderHook(
      () => {
        const summaries = useSampleSummaries(LOG_DIR, FILE);
        shown.push(summaries.data?.map((s) => s.id) ?? []);
        return summaries;
      },
      { wrapper }
    );

    await waitFor(
      () => {
        expect(result.current.data?.map((s) => s.id)).toEqual(["s1"]);
      },
      { timeout: 3000 }
    );
    const sinceShown = shown.length;

    // The run progresses: sample 1 flushes to the log (growing it), sample 2
    // starts.
    serverDetails = details([
      createSampleSummary({ id: "s1", completed: true }),
    ]);
    serverBuffer = {
      etag: "e2",
      samples: [createSampleSummary({ id: "s2", completed: false })],
    };
    serverInfo = { size: 150 };
    await queryClient.refetchQueries({
      queryKey: pendingSamplesKey(LOG_DIR, FILE),
    });

    // The flushed sample must appear alongside the buffered one — losing it
    // collapses the samples tab into the single-sample inline view mid-run.
    await waitFor(
      () => {
        expect(result.current.data?.map((s) => s.id).sort()).toEqual([
          "s1",
          "s2",
        ]);
      },
      { timeout: 3000 }
    );
    const flushed = result.current.data?.find((s) => s.id === "s1");
    expect(flushed?.completed).toBe(true);
    // Never off screen between leaving the buffer and arriving from the log.
    expect(
      shown.slice(sinceShown).filter((ids) => !ids.includes("s1"))
    ).toEqual([]);
  });

  test("a finished run's status never shows without the samples stored with it", async () => {
    serverDetails = details([]);
    serverBuffer = {
      etag: "e1",
      samples: [createSampleSummary({ id: "s1", completed: false })],
    };
    serverInfo = { size: 100 };

    const shown: [string | undefined, (string | number)[]][] = [];
    const { result } = renderHook(
      () => {
        const status = useLogHeader(LOG_DIR, FILE, { demand: "passive" }).data
          ?.status;
        const summaries = useSampleSummaries(LOG_DIR, FILE);
        shown.push([status, summaries.data?.map((s) => s.id) ?? []]);
        return status;
      },
      { wrapper }
    );
    await waitFor(() => expect(shown.at(-1)).toEqual(["started", ["s1"]]), {
      timeout: 3000,
    });

    serverDetails = {
      ...details([createSampleSummary({ id: "s1", completed: true })]),
      status: "success",
    };
    serverInfo = { size: 150 };
    await queryClient.refetchQueries({
      queryKey: pendingSamplesKey(LOG_DIR, FILE),
    });
    await waitFor(() => expect(result.current).toBe("success"), {
      timeout: 3000,
    });

    expect(shown.filter(([status]) => status === "success")).not.toEqual([]);
    expect(
      shown.filter(([status, ids]) => status === "success" && ids.length === 0)
    ).toEqual([]);
  });

  // Guards against a live failure (validated against `inspect view` with a
  // slow mockllm eval) when watching a running eval that was opened before
  // any sample had flushed. useSampleSummaries merges two sources: the log's
  // SamplesListingRow[] (useSamplesListing — SampleSummary rows ingested by
  // writeDetails from a LogDetails payload, i.e. the .eval zip read) and
  // PendingSamples.samples (usePendingSamples — the polled /pending-samples
  // response in the react-query cache).
  //
  // The failing sequence when the details re-read is triggered by buffer
  // transitions instead of file changes:
  //
  //   1. Viewer opens mid-sample-1.
  //          .eval zip: [] (nothing flushed yet).
  //          Server pending buffer: [s1].
  //          SamplesListingRow[]: [].
  //          PendingSamples.samples: [s1].
  //          Merged: [s1]
  //          totalSampleCount === 1
  //      so SamplesTab renders the inline single-sample view.
  //   2. Sample 1 finishes; the buffer transitions before the flush is readable
  //      (it only ever holds the currently running sample).
  //          .eval zip: [] (s1's flush not yet readable).
  //          Server pending buffer: [s2].
  //          SamplesListingRow[]: [].
  //          PendingSamples.samples: [s1] (client hasn't polled yet).
  //          Merged: [s1]
  //          totalSampleCount === 1
  //      so the buffer change is observable BEFORE s1 is readable.
  //   3. The next poll tick gets 200-OK (etag changed) and fires the one and only
  //      get_log_details re-read (`void fetchEngine.ensure(detailed)`), which
  //      races the flush and reads the pre-flush zip.
  //          .eval zip: [] (still pre-flush at read time).
  //          Server pending buffer: [s2].
  //          SamplesListingRow[]: [] (ingested from the raced read).
  //          PendingSamples.samples: [s2].
  //          Merged: [s2]
  //          totalSampleCount === 1
  //      so the settled side of the merge stays empty.
  //   4. Moments later the flush lands, but the buffer etag stays constant for
  //      all of sample 2's lifetime.
  //          .eval zip: [s1].
  //          Server pending buffer: [s2] (etag unchanged).
  //          SamplesListingRow[]: [] (nothing re-reads).
  //          PendingSamples.samples: [s2].
  //          Merged: [s2]
  //          totalSampleCount === 1
  //      so every subsequent tick is NotModified and nothing re-reads details.
  //   5. Steady state for the rest of the sample.
  //          .eval zip: [s1].
  //          Server pending buffer: [s2].
  //          SamplesListingRow[]: [].
  //          PendingSamples.samples: [s2].
  //          Merged: [s2] (should be [s1, s2])
  //          totalSampleCount === 1
  //      so the inline view persists ("RUNNING (1 SAMPLES)") — permanently one
  //      flush behind. A page reload at any point shows the correct list,
  //      proving the data was there all along.
  //
  // The contract asserted here: the flushed sample must still CONVERGE onto
  // the SamplesListingRow[] side of the merge without another buffer
  // transition. The poll achieves this by probing the file itself
  // (get_log_info) every tick and re-reading details when it changed —
  // trigger on file change, not buffer change. (The pre-log_data viewer
  // converged via awaited OK-tick re-reads plus per-tick re-reads while the
  // buffer 404'd, stopping only when a freshly re-read status said
  // not-started.)
  test("summaries converge when the flush becomes readable only after the buffer transition", async () => {
    // The run begins: nothing flushed, sample 1 in the buffer.
    serverDetails = details([]);
    serverBuffer = {
      etag: "e1",
      samples: [createSampleSummary({ id: "s1", completed: false })],
    };
    serverInfo = { size: 100 };

    const { result } = renderHook(() => useSampleSummaries(LOG_DIR, FILE), {
      wrapper,
    });
    await waitFor(
      () => expect(result.current.data?.map((s) => s.id)).toEqual(["s1"]),
      { timeout: 3000 }
    );

    // Sample 1 leaves the buffer (sample 2 starts) BEFORE its flush is
    // readable in the log — the file is unchanged at the transition tick, so
    // a details read now would see no summaries.
    serverBuffer = {
      etag: "e2",
      samples: [createSampleSummary({ id: "s2", completed: false })],
    };
    await queryClient.refetchQueries({
      queryKey: pendingSamplesKey(LOG_DIR, FILE),
    });
    await waitFor(() =>
      expect(result.current.data?.map((s) => s.id)).toEqual(["s2"])
    );

    // The flush lands moments later, growing the file; the buffer stays
    // unchanged for the whole next sample (NotModified ticks only).
    serverDetails = details([
      createSampleSummary({ id: "s1", completed: true }),
    ]);
    serverInfo = { size: 180 };
    await queryClient.refetchQueries({
      queryKey: pendingSamplesKey(LOG_DIR, FILE),
    });

    // The flushed sample must still arrive — without file-change-triggered
    // re-reads the list stays one sample behind for the rest of the run.
    await waitFor(
      () => {
        expect(result.current.data?.map((s) => s.id).sort()).toEqual([
          "s1",
          "s2",
        ]);
      },
      { timeout: 4000 }
    );
  });
});
