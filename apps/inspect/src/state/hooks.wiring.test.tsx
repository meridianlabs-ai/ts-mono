// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { testEvalSpec } from "@tsmono/inspect-common/testing";

import {
  testClientAPI,
  testLogDetails,
  testSampleSummary,
} from "../client/api/testClientApi";
import { ClientAPI, LogDetails, RunningMetric } from "../client/api/types";
import { atRoute, startTestApp, stopTestApp } from "../test/testApp";

import {
  useSelectedRunningMetrics,
  useSelectedSampleSummaries,
  useSelectedScores,
} from "./hooks";
import {
  useSelectedLogDetail,
  useSelectedLogLoading,
} from "./selectedLogDetails";
import { storeImplementation } from "./store";

// The selection bindings read the route's log and delegate to the
// param-driven acquisition hooks; render them below a real route and
// selection over the real data layer, and assert what reaches them.

const LOG_DIR = "/logs";
const LOG_FILE = "/logs/run.eval";

const details = (overrides: Partial<LogDetails> = {}): LogDetails =>
  testLogDetails({
    eval: testEvalSpec({ task: "run-task" }),
    sampleSummaries: [testSampleSummary({ id: "s1" })],
    ...overrides,
  });

const start = (api: ClientAPI) => startTestApp({ logDir: LOG_DIR, api });

afterEach(async () => {
  cleanup();
  await stopTestApp();
});

describe("useSelectedRunningMetrics", () => {
  it("serves the selected running log's metrics", async () => {
    const metric: RunningMetric = { scorer: "match", name: "accuracy" };
    start(
      testClientAPI({
        get_log_details: () => Promise.resolve(details({ status: "started" })),
        get_log_info: () => Promise.resolve({ size: 1 }),
        get_log_pending_samples: () =>
          Promise.resolve({
            status: "OK",
            pendingSamples: { samples: [], refresh: 2, metrics: [metric] },
          }),
      })
    );

    const { result } = renderHook(() => useSelectedRunningMetrics(), {
      wrapper: atRoute("/logs/run.eval"),
    });

    await waitFor(() => expect(result.current.data).toEqual([metric]));
  });
});

describe("useSelectedLogDetail", () => {
  it("serves the selected log's header", async () => {
    const getLogDetails = vi.fn<ClientAPI["get_log_details"]>(() =>
      Promise.resolve(details())
    );
    start(testClientAPI({ get_log_details: getLogDetails }));

    const { result } = renderHook(() => useSelectedLogDetail(), {
      wrapper: atRoute("/logs/run.eval"),
    });

    await waitFor(() =>
      expect(result.current.data?.eval.task).toBe("run-task")
    );
    expect(getLogDetails.mock.calls[0]?.[0]).toBe(LOG_FILE);
  });
});

describe("useSelectedScores", () => {
  it("applies a score choice only to the log it was made on", async () => {
    start(testClientAPI({ get_log_details: () => Promise.resolve(details()) }));
    const choice = [{ name: "accuracy", scorer: "match" }];
    const setSelectedScores = (logFile: string) =>
      act(() =>
        storeImplementation
          ?.getState()
          .logActions.setSelectedScores(logFile, choice)
      );
    setSelectedScores("/logs/other.eval");

    const { result } = renderHook(
      () => ({ scores: useSelectedScores(), detail: useSelectedLogDetail() }),
      { wrapper: atRoute("/logs/run.eval") }
    );
    await waitFor(() => expect(result.current.detail.data).toBeDefined());
    expect(result.current.scores).toEqual([]);

    setSelectedScores(LOG_FILE);
    expect(result.current.scores).toEqual(choice);
  });
});

describe("useSelectedLogLoading", () => {
  it("is false when no file is selected", () => {
    start(testClientAPI());

    const { result } = renderHook(() => useSelectedLogLoading(), {
      wrapper: atRoute("/logs"),
    });

    expect(result.current).toBe(false);
  });
});

describe("useSelectedSampleSummaries", () => {
  it("serves the selected log's sample summaries", async () => {
    start(testClientAPI({ get_log_details: () => Promise.resolve(details()) }));

    const { result } = renderHook(() => useSelectedSampleSummaries(), {
      wrapper: atRoute("/logs/run.eval"),
    });

    await waitFor(() =>
      expect(result.current.data?.map((summary) => summary.id)).toEqual(["s1"])
    );
  });
});
