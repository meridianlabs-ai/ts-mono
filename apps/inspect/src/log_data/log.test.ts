// @vitest-environment jsdom
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import Dexie from "dexie";
import { createElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { testEvalSpec } from "@tsmono/inspect-common/testing";
import { expectDefined } from "@tsmono/util";

import { ClientAPI, Log, LogDetails } from "../client/api/types";
import { DB_NAME } from "../client/database";
import { prepareLogDetails, toLogHeader } from "../client/utils/type-utils";
import { queryClient } from "../state/queryClient";
import { startTestApp } from "../test/testApp";

import { acquireDatabase, releaseDatabase } from "./databaseInstance";
import { engineFor, fetchLog, releaseEngine } from "./engineSession";
import { useLogHeader } from "./log";
import { applyListing, logKey, writeDetails } from "./logsContent";
import {
  listingChange,
  testClientAPI,
  testLogDetails,
  testSampleSummary,
} from "./testFixtures";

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
 * Resolve a dir-mode config for LOG_DIR with LOG_FILE in the synced listing,
 * as listing sync leaves it below the gate.
 */
const activate = async (api: ClientAPI) => {
  await applyListing(
    await acquireDatabase(),
    LOG_DIR,
    listingChange({ listing: [{ name: LOG_FILE }] })
  );
  startTestApp({ api, logDir: LOG_DIR, singleFileMode: false });
};

/** Persist a detailed row for LOG_FILE, as a previous session would have. */
const seedDetailedRow = async () => {
  const db = await acquireDatabase();
  await writeDetails(db, LOG_DIR, { [LOG_FILE]: makeDetails(LOG_FILE) });
  queryClient.clear();
  return db;
};

// Unless a test resolves its own config, the engine's fetch of a log never
// answers, so what a hook shows comes from the database alone.
beforeEach(() => {
  startTestApp({
    api: testClientAPI({ get_log_details: () => new Promise(() => {}) }),
    logDir: LOG_DIR,
    singleFileMode: false,
  });
});

afterEach(async () => {
  cleanup();
  releaseEngine();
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

  it("surfaces a failed fetch from the engine a dir gets after it is left and come back to", async () => {
    await activate(
      testClientAPI({ get_log_details: () => new Promise(() => {}) })
    );
    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "active" }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.loading).toBe(true));

    startTestApp({ logDir: "/elsewhere", singleFileMode: false });
    engineFor("/elsewhere");
    await activate(
      testClientAPI({
        get_log_details: () => Promise.reject(new Error("boom")),
      })
    );
    await fetchLog(LOG_DIR, LOG_FILE).catch(() => {});

    await waitFor(() => expect(result.current.error?.message).toBe("boom"));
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
      expect(
        engineFor(LOG_DIR)?.fetchState(LOG_FILE)?.details_fetch_error
      ).toBe("boom")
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
      expect(
        engineFor(LOG_DIR)?.fetchState(LOG_FILE)?.details_fetch_error
      ).toBe("boom")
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

  it("reports a failed refresh of a log whose stored copy was pruned", async () => {
    let fail = false;
    startTestApp({
      api: testClientAPI({
        get_log_details: () =>
          fail
            ? Promise.reject(new Error("boom"))
            : Promise.resolve(makeDetails(LOG_FILE)),
      }),
      logDir: LOG_DIR,
      singleFileMode: true,
    });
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
      expect(second.result.current.error?.message).toBe("boom")
    );
    expect(second.result.current.data).toBeUndefined();
  });

  it("surfaces a failed details fetch while the browser is offline", async () => {
    await activate(
      testClientAPI({
        get_log_details: () => Promise.reject(new Error("boom")),
      })
    );
    expect(await engineFor(LOG_DIR)?.listing()).toHaveLength(1);
    onlineManager.setOnline(false);

    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "active" }),
      { wrapper }
    );
    await waitFor(() =>
      expect(
        engineFor(LOG_DIR)?.fetchState(LOG_FILE)?.details_fetch_error
      ).toBe("boom")
    );

    await waitFor(() => expect(result.current.error?.message).toBe("boom"));
  });

  it("says why a fetched log could not be stored, instead of showing what the database does not hold", async () => {
    await activate(
      testClientAPI({
        get_log_details: (file) => Promise.resolve(makeDetails(file)),
      })
    );
    // Every write is refused, so no later commit rereads the log either.
    const db = await acquireDatabase();
    vi.spyOn(db, "writeLogDetails").mockRejectedValue(new Error("quota"));
    vi.spyOn(db, "writeLogPreviews").mockRejectedValue(new Error("quota"));

    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "active" }),
      { wrapper }
    );

    await waitFor(() => expect(result.current.error?.message).toBe("quota"));
  });

  it("a write the database refuses puts an open log back to its stored copy", async () => {
    const db = await seedDetailedRow();
    const shown: string[] = [];
    renderHook(
      () => {
        const status = useLogHeader(LOG_DIR, LOG_FILE, { demand: "passive" })
          .data?.status;
        if (status !== undefined && status !== shown.at(-1)) {
          shown.push(status);
        }
      },
      { wrapper }
    );
    await waitFor(() => expect(shown).toEqual(["success"]));
    // The seed's own reread passes first, so only the refused write can
    // cause the next one.
    await new Promise((resolve) => setTimeout(resolve, 650));
    vi.spyOn(db, "writeLogDetails").mockRejectedValue(new Error("quota"));

    const failures = await writeDetails(db, LOG_DIR, {
      [LOG_FILE]: { ...makeDetails(LOG_FILE), status: "error" },
    });

    expect(failures[LOG_FILE]?.message).toBe("quota");
    await waitFor(() => expect(shown).toEqual(["success", "error", "success"]));
  });

  it("surfaces a failed details fetch for a log no listing holds", async () => {
    startTestApp({
      api: testClientAPI({
        get_log_details: () => Promise.reject(new Error("boom")),
      }),
      logDir: LOG_DIR,
      singleFileMode: true,
    });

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

    await engineFor(LOG_DIR)?.applyListing({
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
    const ensure = vi.spyOn(
      expectDefined(engineFor(LOG_DIR), "engine"),
      "ensure"
    );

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
    const ensure = vi.spyOn(
      expectDefined(engineFor(LOG_DIR), "engine"),
      "ensure"
    );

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

  it("re-seeds from the database on remount after eviction, without an engine settle", async () => {
    // The engine fetches nothing: the database is the only source of the
    // header.
    await seedDetailedRow();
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
    second.unmount();
  });

  it.each([
    ["with samples", [testSampleSummary()]],
    ["without samples", []],
  ])(
    "shows details another tab stored while mounted (%s)",
    async (_, sampleSummaries) => {
      const details = { ...makeDetails(LOG_FILE), sampleSummaries };
      const db = await acquireDatabase();
      const { result } = renderHook(
        () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "passive" }),
        { wrapper }
      );
      await waitFor(() => expect(result.current.loading).toBe(true));

      await db.writeLogDetails({ [LOG_FILE]: prepareLogDetails(details) });

      await waitFor(() =>
        expect(result.current.data).toEqual(toLogHeader(details))
      );
    }
  );

  it("shows fetched details before their commit", async () => {
    const details = makeDetails(LOG_FILE);
    const db = await acquireDatabase();
    vi.spyOn(db, "writeLogDetails").mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "passive" }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.loading).toBe(true));

    // Never settles: the commit is held back above.
    writeDetails(db, LOG_DIR, { [LOG_FILE]: details }).catch(() => {});

    await waitFor(() =>
      expect(result.current.data).toEqual(toLogHeader(details))
    );
  });

  it("a read begun before details arrived does not land over them", async () => {
    const details = makeDetails(LOG_FILE);
    const db = await acquireDatabase();
    const readLog = db.readLog.bind(db);
    const held = Promise.withResolvers<void>();
    const staleRead = vi
      .spyOn(db, "readLog")
      .mockImplementationOnce(async (file) => {
        const stale = await readLog(file);
        await held.promise;
        return stale;
      });
    vi.spyOn(db, "writeLogDetails").mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(
      () => useLogHeader(LOG_DIR, LOG_FILE, { demand: "passive" }),
      { wrapper }
    );
    await waitFor(() => expect(staleRead).toHaveBeenCalled());

    // Never settles: the commit is held back above.
    writeDetails(db, LOG_DIR, { [LOG_FILE]: details }).catch(() => {});
    await waitFor(() =>
      expect(result.current.data).toEqual(toLogHeader(details))
    );
    held.resolve();
    await staleRead.mock.results[0]?.value;
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(result.current.data).toEqual(toLogHeader(details));
  });

  it("a deleted file's entry is removed", async () => {
    queryClient.setQueryData(logKey(LOG_DIR, LOG_FILE), {
      row: detailedRow(LOG_FILE),
      summaries: [],
    });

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
