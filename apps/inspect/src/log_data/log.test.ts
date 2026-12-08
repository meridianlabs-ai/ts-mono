// @vitest-environment jsdom
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import Dexie from "dexie";
import { createElement, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { testEvalSpec } from "@tsmono/inspect-common/testing";

import { ClientAPI, Log, LogDetails } from "../client/api/types";
import { DB_NAME } from "../client/database";
import { toLogHeader } from "../client/utils/type-utils";
import { queryClient } from "../state/queryClient";
import { startTestApp } from "../test/testApp";

import { acquireDatabase, releaseDatabase } from "./databaseInstance";
import { fetchEngine } from "./fetchEngine";
import { useLogHeader } from "./log";
import { applyListing, logKey, logsKey, writeDetails } from "./logsContent";
import {
  activateFetchEngine,
  deactivateFetchEngine,
} from "./replicationControl";
import { listingChange, testClientAPI, testLogDetails } from "./testFixtures";

const LOG_DIR = "/logs";
const LOG_FILE = "/logs/log.eval";

const makeDetails = (name: string): LogDetails =>
  testLogDetails({
    eval: testEvalSpec({
      eval_id: name,
      run_id: `run-${name}`,
      task: "task",
      model: "m",
    }),
  });

const detailedRow = (name: string): Log => ({
  name,
  depth: "detailed",
  status: "success",
  header: toLogHeader(makeDetails(name)),
});

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client: queryClient }, children);

/**
 * Start the real engine for LOG_DIR with LOG_FILE in the synced listing, as
 * listing sync and <FetchEngineController> leave it below the gate.
 */
const activate = async (api: ClientAPI) => {
  await applyListing(
    await acquireDatabase(),
    LOG_DIR,
    listingChange({ listing: [{ name: LOG_FILE }] })
  );
  activateFetchEngine(
    startTestApp({ api, logDir: LOG_DIR, singleFileMode: false })
  );
};

/** Persist a detailed row for LOG_FILE, as a previous session would have. */
const seedDetailedRow = async () => {
  const db = await acquireDatabase();
  await writeDetails(db, LOG_DIR, { [LOG_FILE]: makeDetails(LOG_FILE) });
  queryClient.clear();
  return db;
};

afterEach(async () => {
  cleanup();
  deactivateFetchEngine();
  await releaseDatabase();
  await Dexie.delete(DB_NAME);
  queryClient.clear();
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
});

describe("useLogHeader", () => {
  it("reports loading while there is neither data nor a retrieval error", async () => {
    // The engine's details fetch stays in flight.
    const getLogDetails = vi.fn(() => new Promise<LogDetails>(() => {}));
    await activate(testClientAPI({ get_log_details: getLogDetails }));

    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "passive" }),
      {
        wrapper,
      }
    );

    await waitFor(() => expect(getLogDetails).toHaveBeenCalled());
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toBeUndefined();
    expect(result.current.error).toBeUndefined();
  });

  it("is not loading when no file is given", () => {
    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, undefined, { demand: "passive" }),
      {
        wrapper,
      }
    );

    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBeUndefined();
    expect(result.current.error).toBeUndefined();
  });

  it("surfaces a failed details fetch when the log has no header", async () => {
    await activate(
      testClientAPI({
        get_log_details: () => Promise.reject(new Error("boom")),
      })
    );

    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "passive" }),
      {
        wrapper,
      }
    );

    await waitFor(() => expect(result.current.error?.message).toBe("boom"));
    expect(result.current.data).toBeUndefined();
    expect(result.current.loading).toBe(false);
  });

  it("a cached header wins over a failed refresh", async () => {
    await seedDetailedRow();
    const getLogDetails = vi.fn(() => Promise.reject(new Error("boom")));
    await activate(testClientAPI({ get_log_details: getLogDetails }));

    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "active" }),
      {
        wrapper,
      }
    );

    await waitFor(() =>
      expect(result.current.data).toEqual(detailedRow(LOG_FILE).header)
    );
    await waitFor(() => expect(getLogDetails).toHaveBeenCalled());
    await waitFor(() =>
      expect(fetchEngine.fetchState(LOG_FILE)?.details_fetch_error).toBe("boom")
    );
    expect(result.current.data).toEqual(detailedRow(LOG_FILE).header);
    expect(result.current.error).toBeUndefined();
    expect(result.current.loading).toBe(false);
  });

  it("never reports a failed refresh while a cached log's row is still loading", async () => {
    await seedDetailedRow();
    await activate(
      testClientAPI({
        get_log_details: () => Promise.reject(new Error("boom")),
      })
    );
    const first = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "active" }),
      { wrapper }
    );
    await waitFor(() =>
      expect(fetchEngine.fetchState(LOG_FILE)?.details_fetch_error).toBe("boom")
    );
    first.unmount();
    // The idle entry is evicted, so the next mount re-reads the row.
    queryClient.removeQueries({ queryKey: logKey(LOG_DIR, LOG_FILE) });

    const errors: (Error | undefined)[] = [];
    const second = renderHook(
      () => {
        const header = useLogHeader(LOG_DIR, LOG_FILE, { demand: "passive" });
        errors.push(header.error);
        return header;
      },
      { wrapper }
    );
    await waitFor(() => expect(second.result.current.data).toBeDefined());

    expect(errors.filter((error) => error !== undefined)).toEqual([]);
  });

  it("serves the listing's header when the log's own entry was evicted and the refresh fails", async () => {
    let fail = false;
    activateFetchEngine(
      startTestApp({
        api: testClientAPI({
          get_log_details: () =>
            fail
              ? Promise.reject(new Error("boom"))
              : Promise.resolve(makeDetails(LOG_FILE)),
        }),
        logDir: LOG_DIR,
        singleFileMode: true,
      })
    );
    const first = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "active" }),
      { wrapper }
    );
    await waitFor(() => expect(first.result.current.data).toBeDefined());
    first.unmount();
    queryClient.removeQueries({ queryKey: logKey(LOG_DIR, LOG_FILE) });
    fail = true;

    const second = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "active" }),
      { wrapper }
    );
    await waitFor(() =>
      expect(fetchEngine.fetchState(LOG_FILE)?.details_fetch_error).toBe("boom")
    );

    expect(second.result.current.error).toBeUndefined();
    expect(second.result.current.data).toBeDefined();
  });

  it("surfaces a failed details fetch while the browser is offline", async () => {
    await activate(
      testClientAPI({
        get_log_details: () => Promise.reject(new Error("boom")),
      })
    );
    // The engine has hydrated, so nothing pushes the row into the entry
    // the hook is about to create.
    await vi.waitFor(() => expect(fetchEngine.listing()).toHaveLength(1));
    onlineManager.setOnline(false);

    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "active" }),
      { wrapper }
    );
    await waitFor(() =>
      expect(fetchEngine.fetchState(LOG_FILE)?.details_fetch_error).toBe("boom")
    );

    await waitFor(() => expect(result.current.error?.message).toBe("boom"));
  });

  it("surfaces a failed details fetch for a log no listing holds", async () => {
    activateFetchEngine(
      startTestApp({
        api: testClientAPI({
          get_log_details: () => Promise.reject(new Error("boom")),
        }),
        logDir: LOG_DIR,
        singleFileMode: true,
      })
    );

    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "active" }),
      { wrapper }
    );

    await waitFor(() => expect(result.current.error?.message).toBe("boom"));
  });

  it("reports that the log was deleted while its header was loading", async () => {
    const read = Promise.withResolvers<LogDetails>();
    const get_log_details = vi.fn<ClientAPI["get_log_details"]>(
      () => read.promise
    );
    await activate(testClientAPI({ get_log_details }));
    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "active" }),
      { wrapper }
    );
    await waitFor(() => expect(get_log_details).toHaveBeenCalled());

    await fetchEngine.applyListing({
      listing: [],
      invalidated: [],
      deleted: [LOG_FILE],
      persistListing: true,
    });

    await waitFor(() =>
      expect(result.current.error?.message).toBe(
        `Log file deleted: ${LOG_FILE}`
      )
    );
    // Free the engine's worker for the tests that follow.
    read.resolve(makeDetails(LOG_FILE));
  });

  it("demands exactly one engine fetch per (dir, file) mount", async () => {
    // Hold the network read, so re-renders land while the fetch is in flight
    // (a re-demand then would be a new engine request, not a cache hit).
    const details = Promise.withResolvers<LogDetails>();
    const getLogDetails = vi.fn(() => details.promise);
    await activate(testClientAPI({ get_log_details: getLogDetails }));
    const ensure = vi.spyOn(fetchEngine, "ensure");

    const { result, rerender } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "passive" }),
      {
        wrapper,
      }
    );

    await waitFor(() => expect(getLogDetails).toHaveBeenCalledTimes(1));
    rerender();
    rerender();
    details.resolve(makeDetails(LOG_FILE));
    await waitFor(() => expect(result.current.data).toBeDefined());
    // And after landing: a re-demand on any render would be another ensure.
    rerender();
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(ensure.mock.calls[0]?.[0]).toBe(LOG_FILE);
    expect(getLogDetails).toHaveBeenCalledTimes(1);
  });

  it("passive demand on a cached log does not refresh it", async () => {
    await seedDetailedRow();
    const getLogDetails = vi.fn(() => Promise.resolve(makeDetails(LOG_FILE)));
    await activate(testClientAPI({ get_log_details: getLogDetails }));
    const ensure = vi.spyOn(fetchEngine, "ensure");

    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "passive" }),
      { wrapper }
    );

    await waitFor(() => expect(result.current.data).toBeDefined());
    // A cache hit settles the demand and issues any refresh in the same
    // step, so once the demand has settled a refresh would have been made.
    await waitFor(() => expect(ensure).toHaveBeenCalledTimes(1));
    await ensure.mock.results[0]?.value;
    expect(getLogDetails).not.toHaveBeenCalled();
  });

  it("active demand on a cached log refreshes it in the background (the selection binding)", async () => {
    await seedDetailedRow();
    const getLogDetails = vi.fn(() => Promise.resolve(makeDetails(LOG_FILE)));
    await activate(testClientAPI({ get_log_details: getLogDetails }));

    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "active" }),
      {
        wrapper,
      }
    );

    await waitFor(() => expect(getLogDetails).toHaveBeenCalledTimes(1));
    expect(result.current.data).toBeDefined();
  });

  it("re-seeds from the Dexie row on remount after eviction, without an engine settle", async () => {
    // No engine is active: the database is the only source of the header.
    const db = await seedDetailedRow();
    const readLogRow = vi.spyOn(db, "readLogRow");
    const header = detailedRow(LOG_FILE).header;

    const first = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "passive" }),
      {
        wrapper,
      }
    );
    await waitFor(() => expect(first.result.current.data).toEqual(header));
    first.unmount();

    // Simulate gc eviction of the idle entry.
    queryClient.removeQueries({ queryKey: logKey(LOG_DIR, LOG_FILE) });

    const second = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "passive" }),
      {
        wrapper,
      }
    );
    await waitFor(() => expect(second.result.current.data).toEqual(header));
    expect(readLogRow).toHaveBeenCalledTimes(2);
    second.unmount();
  });

  it("receives sink pushes while mounted", async () => {
    const details = makeDetails(LOG_FILE);
    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "passive" }),
      {
        wrapper,
      }
    );
    await waitFor(() => expect(result.current.loading).toBe(true));

    await writeDetails(await acquireDatabase(), LOG_DIR, {
      [LOG_FILE]: details,
    });

    // The cache holds the stored form: the payload's header + sample facts.
    await waitFor(() =>
      expect(result.current.data).toEqual(toLogHeader(details))
    );
  });
});

describe("details sink per-entity pushes", () => {
  it("a background writeDetails for an unobserved log creates NO per-entity entry", async () => {
    const details = makeDetails("bg.eval");

    await writeDetails(await acquireDatabase(), LOG_DIR, {
      "bg.eval": details,
    });

    expect(
      queryClient.getQueryCache().find({ queryKey: logKey(LOG_DIR, "bg.eval") })
    ).toBeUndefined();
    // The subsystem-internal row collection still gets the detailed row.
    const rows = queryClient.getQueryData<Log[]>(logsKey(LOG_DIR));
    expect(rows?.map((row) => [row.name, row.depth])).toEqual([
      ["bg.eval", "detailed"],
    ]);
    expect(rows?.[0]?.header).toEqual(toLogHeader(details));
  });

  it("a deleted file's per-entity entry is removed", async () => {
    const row = detailedRow(LOG_FILE);
    queryClient.setQueryData(logKey(LOG_DIR, LOG_FILE), row);

    await applyListing(
      await acquireDatabase(),
      LOG_DIR,
      listingChange({ deleted: [LOG_FILE] })
    );

    expect(
      queryClient.getQueryCache().find({ queryKey: logKey(LOG_DIR, LOG_FILE) })
    ).toBeUndefined();
  });
});
