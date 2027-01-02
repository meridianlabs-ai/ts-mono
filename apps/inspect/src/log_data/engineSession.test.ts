import Dexie from "dexie";
import { afterEach, describe, expect, test, vi } from "vitest";

import { LogFilesResponse } from "@tsmono/inspect-common/types";

import type { AppConfig } from "../app_config";
import { ClientAPI } from "../client/api/types";
import { DB_NAME, OpenDatabase } from "../client/database";
import { queryClient } from "../state/queryClient";
import { startTestApp } from "../test/testApp";

import {
  acquireDatabase,
  releaseDatabase,
  sessionDatabase,
} from "./databaseInstance";
import {
  engineFor,
  fetchLog,
  peekEngine,
  releaseEngine,
  syncLogs,
} from "./engineSession";
import { testClientAPI, testLogDetails, testLogPreview } from "./testFixtures";

const listing = (names: string[]): LogFilesResponse => ({
  files: names.map((name) => ({ name, mtime: 1 })),
  response_type: "full",
});

/** Resolve a dir-mode config for `logDir`, as the gate or a dir switch does. */
const configFor = (logDir: string, api: Partial<ClientAPI> = {}): AppConfig =>
  startTestApp({
    logDir,
    api: testClientAPI({
      get_logs: () => Promise.resolve(listing([])),
      get_log_summaries_settled: (files) =>
        Promise.resolve(
          files.map(() => ({ ok: true, value: testLogPreview() }))
        ),
      get_log_details: () => Promise.resolve(testLogDetails()),
      ...api,
    }),
    singleFileMode: false,
  });

const storedNames = async (logDir: string): Promise<string[]> => {
  const rows = await (await acquireDatabase()).readLogs({ prefix: logDir });
  return (rows ?? []).map((row) => row.name);
};

let stopFreshApp: (() => Promise<void>) | undefined;

afterEach(async () => {
  await stopFreshApp?.();
  stopFreshApp = undefined;
  releaseEngine();
  queryClient.clear();
  await releaseDatabase();
  await Dexie.delete(DB_NAME);
  vi.restoreAllMocks();
});

describe("a log dir's fetch engine", () => {
  test("is made at the first ask and kept while the dir is", () => {
    configFor("dirA");

    const engine = engineFor("dirA");

    expect(engine).toBeDefined();
    expect(engineFor("dirA")).toBe(engine);
  });

  test("a log opened before the first sync is kept when the listing does not name it", async () => {
    configFor("dirA");
    await fetchLog("dirA", "dirA/sub/x.eval");
    await vi.waitFor(async () =>
      expect(await storedNames("dirA")).toEqual(["dirA/sub/x.eval"])
    );

    await syncLogs("dirA");

    expect(await storedNames("dirA")).toEqual(["dirA/sub/x.eval"]);
    expect(
      engineFor("dirA")?.fetchState("dirA/sub/x.eval")?.details_fetch_error
    ).toBeUndefined();
  });

  test("a log opened after a failed first database open is kept when the listing does not name it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(OpenDatabase, "open").mockRejectedValueOnce(
      new Error("idb hiccup")
    );
    configFor("dirA");
    await expect(fetchLog("dirA", "dirA/sub/x.eval")).rejects.toThrow(
      "idb hiccup"
    );
    await fetchLog("dirA", "dirA/sub/x.eval");
    await vi.waitFor(async () =>
      expect(await storedNames("dirA")).toEqual(["dirA/sub/x.eval"])
    );

    await syncLogs("dirA");

    expect(await storedNames("dirA")).toEqual(["dirA/sub/x.eval"]);
    expect(
      engineFor("dirA")?.fetchState("dirA/sub/x.eval")?.details_fetch_error
    ).toBeUndefined();
  });

  test("a sync in flight when the dir changes writes nothing and fetches nothing", async () => {
    const listedA = Promise.withResolvers<LogFilesResponse>();
    const previewsA = vi.fn<ClientAPI["get_log_summaries_settled"]>();
    const detailsA = vi.fn<ClientAPI["get_log_details"]>();
    configFor("dirA", {
      get_logs: () => listedA.promise,
      get_log_summaries_settled: previewsA,
      get_log_details: detailsA,
    });
    const syncA = syncLogs("dirA");

    const detailsB = vi.fn(() => Promise.resolve(testLogDetails()));
    configFor("dirB", {
      get_logs: () => Promise.resolve(listing(["dirB/b.eval"])),
      get_log_details: detailsB,
    });
    await syncLogs("dirB");
    listedA.resolve(listing(["dirA/a.eval"]));

    expect(await syncA).toEqual([]);
    expect(await storedNames("dirA")).toEqual([]);
    expect(await storedNames("dirB")).toEqual(["dirB/b.eval"]);
    const listed = await engineFor("dirB")?.listing();
    expect(listed?.map((row) => row.name)).toEqual(["dirB/b.eval"]);
    await vi.waitFor(() => expect(detailsB).toHaveBeenCalled());
    expect(previewsA).not.toHaveBeenCalled();
    expect(detailsA).not.toHaveBeenCalled();
  });

  test("a sync queued behind one in flight when the dir changes asks the server nothing", async () => {
    const listedA = Promise.withResolvers<LogFilesResponse>();
    const getLogsA = vi.fn(() => listedA.promise);
    configFor("dirA", { get_logs: getLogsA });
    const running = syncLogs("dirA");
    await vi.waitFor(() => expect(getLogsA).toHaveBeenCalledTimes(1));
    const queued = syncLogs("dirA");

    configFor("dirB");
    await syncLogs("dirB");
    listedA.resolve(listing(["dirA/a.eval"]));

    expect(await Promise.all([running, queued])).toEqual([[], []]);
    expect(getLogsA).toHaveBeenCalledTimes(1);
  });

  test("a sync in flight when the dir is left and come back to is answered by the dir's new engine", async () => {
    const listedOld = Promise.withResolvers<LogFilesResponse>();
    const getLogsOld = vi.fn(() => listedOld.promise);
    configFor("dirA", { get_logs: getLogsOld });
    const sync = syncLogs("dirA");
    await vi.waitFor(() => expect(getLogsOld).toHaveBeenCalled());
    configFor("dirB");
    await syncLogs("dirB");
    const getLogsNew = vi.fn(() => Promise.resolve(listing(["dirA/new.eval"])));
    configFor("dirA", { get_logs: getLogsNew });

    listedOld.resolve(listing(["dirA/old.eval"]));

    expect((await sync).map((row) => row.name)).toEqual(["dirA/new.eval"]);
    expect(await storedNames("dirA")).toEqual(["dirA/new.eval"]);
    expect(getLogsNew).toHaveBeenCalledTimes(1);
  });

  test("a status read makes and stops no engine", async () => {
    configFor("dirA");
    expect(peekEngine()).toBeUndefined();
    const engineA = engineFor("dirA");
    expect(peekEngine()).toBe(engineA);

    configFor("dirB");

    expect(peekEngine()).toBeUndefined();
    await expect(
      engineA?.ensure("dirA/a.eval", { depth: "previewed", priority: "user" })
    ).resolves.toBeUndefined();
  });

  test("a fetch waiting when the dir changes is rejected", async () => {
    configFor("dirA", { get_log_details: () => new Promise(() => {}) });
    const pending = fetchLog("dirA", "dirA/a.eval");
    const stopped = expect(pending).rejects.toThrow("Fetch engine stopped");

    configFor("dirB");
    await syncLogs("dirB");

    await stopped;
  });

  test("a caller holding a dir the config has left gets no request and no error", async () => {
    const getLogsA = vi.fn(() => Promise.resolve(listing([])));
    const detailsA = vi.fn(() => Promise.resolve(testLogDetails()));
    const detailsB = vi.fn(() => Promise.resolve(testLogDetails()));
    configFor("dirA", { get_logs: getLogsA, get_log_details: detailsA });
    configFor("dirB", { get_log_details: detailsB });

    await expect(syncLogs("dirA")).resolves.toEqual([]);
    await expect(fetchLog("dirA", "dirA/a.eval")).resolves.toBeUndefined();
    expect(engineFor("dirA")).toBeUndefined();
    await expect(syncLogs("dirB")).resolves.toEqual([]);
    expect(getLogsA).not.toHaveBeenCalled();
    expect(detailsA).not.toHaveBeenCalled();
    expect(detailsB).not.toHaveBeenCalled();
  });

  test("a failed database open is tried again by the next sync", async () => {
    // A transient IndexedDB failure must not pin the session broken: the
    // listing query polls, so the next tick opens the database again.
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(OpenDatabase, "open").mockRejectedValueOnce(
      new Error("idb hiccup")
    );
    configFor("dirA");

    await expect(syncLogs("dirA")).rejects.toThrow("idb hiccup");
    await expect(syncLogs("dirA")).resolves.toEqual([]);
  });

  test("requests that arrive during a sync share one more sync after it", async () => {
    const first = Promise.withResolvers<LogFilesResponse>();
    const getLogs = vi
      .fn<ClientAPI["get_logs"]>()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(listing([]));
    configFor("dirA", { get_logs: getLogs });

    const running = syncLogs("dirA");
    await vi.waitFor(() => expect(getLogs).toHaveBeenCalledTimes(1));
    const during = [syncLogs("dirA"), syncLogs("dirA")];
    first.resolve(listing([]));
    await Promise.all([running, ...during]);

    expect(getLogs).toHaveBeenCalledTimes(2);
  });

  test("a single-file session stores what it fetches in memory, and nothing in IndexedDB", async () => {
    const open = vi.spyOn(OpenDatabase, "open");
    startTestApp({
      logDir: "dirA",
      api: testClientAPI({
        get_log_details: () => Promise.resolve(testLogDetails()),
      }),
      singleFileMode: true,
    });

    await fetchLog("dirA", "file.eval");

    expect(open).not.toHaveBeenCalled();
    const stored = await sessionDatabase();
    await vi.waitFor(async () =>
      expect(await stored.readLogRow("file.eval")).toMatchObject({
        name: "file.eval",
        depth: "detailed",
      })
    );
    expect(await indexedDB.databases()).toEqual([]);
  });

  test("a session's first sync has the lists read again, though it changed nothing", async () => {
    // Fresh modules: the list refetcher is a module singleton, and another
    // file's fake timers can leave its clock ahead of the real one.
    vi.resetModules();
    const { QueryObserver } = await import("@tanstack/react-query");
    const app = await import("../test/testApp");
    stopFreshApp = app.stopTestApp;
    const { queryClient } = await import("../state/queryClient");
    const { syncLogs } = await import("./engineSession");
    const { databaseLogsListingKeyRoot, logListingsSettled } =
      await import("./databaseListings");
    const { readLogsOverview } = await import("./logsListingRead");
    app.startTestApp({
      logDir: "dirA",
      api: testClientAPI({ get_logs: () => Promise.resolve(listing([])) }),
      singleFileMode: false,
    });
    const observer = new QueryObserver(queryClient, {
      queryKey: [...databaseLogsListingKeyRoot, "overview"],
      queryFn: () =>
        readLogsOverview("dirA", {
          showRetriedLogs: false,
          isCandidate: () => true,
        }),
    });
    const unmount = observer.subscribe(() => {});
    await vi.waitFor(() =>
      expect(observer.getCurrentResult().data?.synced).toBe(false)
    );

    await syncLogs("dirA");
    await logListingsSettled();
    unmount();

    expect(observer.getCurrentResult().data?.synced).toBe(true);
  });
});
