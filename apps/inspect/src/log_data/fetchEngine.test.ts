import Dexie from "dexie";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LogFilesResponse, LogHandle } from "@tsmono/inspect-common";
import { testEvalSpec } from "@tsmono/inspect-common/testing";

import {
  ClientAPI,
  Log,
  LogDetails,
  LogHeader,
  LogPreview,
} from "../client/api/types";
import { DB_NAME, OpenDatabase } from "../client/database";
import { toLogHeader, toLogPreview } from "../client/utils/type-utils";
import { queryClient } from "../state/queryClient";
import { WorkResult } from "../utils/workQueue";

import {
  EngineDatabase,
  FetchEngine,
  FetchEngineDeps,
  LogsContentSink,
} from "./fetchEngine";
import { syncListing } from "./listingSync";
import { createLogsContentSink } from "./logsContent";
import {
  testClientAPI,
  testEngineDatabase,
  testLogDetails,
  testLogPreview,
} from "./testFixtures";

// --- fakes (no jsdom, no react-query) ---

const makeDetails = (
  name: string,
  status: "success" | "started" | "error" = "success",
  extra: Partial<LogDetails> = {}
): LogDetails =>
  testLogDetails({
    status,
    eval: testEvalSpec({
      eval_id: name,
      run_id: `run-${name}`,
      task: "task",
      model: "m",
    }),
    ...extra,
  });

// The stored/cached form of the same fixture (what a db row's header holds).
const makeHeader = (
  name: string,
  status: "success" | "started" | "error" = "success",
  extra: Record<string, unknown> = {}
): LogHeader => toLogHeader(makeDetails(name, status, extra));

const makePreview = (
  name: string,
  status: "success" | "started" = "success"
): LogPreview =>
  testLogPreview({
    eval_id: name,
    run_id: `run-${name}`,
    task: "task",
    model: "m",
    status,
  });

const handle = (name: string, mtime?: number): LogHandle =>
  mtime === undefined ? { name } : { name, mtime };

// Log row fixtures at each depth.
const listedRow = (h: LogHandle): Log => ({
  ...h,
  depth: "listed",
});

const previewedRow = (
  h: LogHandle,
  status: Log["status"] = "success"
): Log => ({
  ...h,
  depth: "previewed",
  status,
});

const detailedRow = (
  h: LogHandle,
  status: "success" | "started" | "error" = "success",
  extra: Record<string, unknown> = {}
): Log => ({
  ...h,
  depth: "detailed",
  status,
  header: makeHeader(h.name, status, extra),
});

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

const deferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

interface FakeApiOptions {
  /** When true, each get_log_details call blocks until released. */
  gated?: boolean;
  failFor?: string[];
  /** Files whose FIRST get_log_details attempt fails (retries succeed). */
  failDetailsOnceFor?: string[];
  /** Files that always fail get_log_summaries_settled (every attempt,
   *  including retries). */
  failSummaryFor?: string[];
  /** Dynamic per-call predicate for get_log_summaries_settled failures — lets
   *  a test flip failure on/off between separate preview requests. */
  failSummaryWhen?: (file: string) => boolean;
  /** Per-call get_log_details payload (nthCall is 1-based, per file) — lets a
   *  test give overlapping reads of the same file distinguishable results. */
  detailsFor?: (file: string, nthCall: number) => LogDetails;
}

const createFakeApi = (options: FakeApiOptions = {}) => {
  const detailCalls: { file: string; cached: boolean | undefined }[] = [];
  const summaryCalls: string[][] = [];
  const callOrder: string[] = [];
  const gates: Deferred<void>[] = [];

  const api = {
    get_log_details: vi.fn(async (file: string, cached?: boolean) => {
      detailCalls.push({ file, cached });
      // Captured at call time — an overlapping later call must not shift
      // this call's payload.
      const nthCall = detailCalls.filter((call) => call.file === file).length;
      callOrder.push(`detail:${file}`);
      if (options.gated) {
        const gate = deferred<void>();
        gates.push(gate);
        await gate.promise;
      }
      if (options.failFor?.includes(file)) {
        throw new Error(`fetch failed: ${file}`);
      }
      if (
        options.failDetailsOnceFor?.includes(file) &&
        detailCalls.filter((call) => call.file === file).length === 1
      ) {
        throw new Error(`transient fetch failure: ${file}`);
      }
      return options.detailsFor?.(file, nthCall) ?? makeDetails(file);
    }),
    get_log_summaries_settled: vi.fn(
      (files: string[]): Promise<WorkResult<LogPreview>[]> => {
        summaryCalls.push(files);
        callOrder.push(`preview:${files.join(",")}`);
        return Promise.resolve(
          files.map((file) =>
            options.failSummaryFor?.includes(file) ||
            options.failSummaryWhen?.(file)
              ? { ok: false, error: new Error(`summary failed: ${file}`) }
              : { ok: true, value: makePreview(file) }
          )
        );
      }
    ),
  };

  // Releasing a gate lets the worker claim the next item, which opens a new
  // gate asynchronously after the queue's inter-batch delay — so drain on a
  // fixed schedule rather than stopping the moment gates look empty (a gate
  // can still be a beat away from appearing). Synchronous fire-and-forget:
  // tests await the conditions they care about, not the drain.
  const releaseAll = () => {
    const drain = () => {
      while (gates.length > 0) {
        gates.shift()?.resolve();
      }
    };
    drain();
    let remaining = 100;
    const timer = setInterval(() => {
      drain();
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(timer);
      }
    }, 5);
  };

  return {
    api: testClientAPI(api),
    detailCalls,
    summaryCalls,
    callOrder,
    releaseAll,
    gates,
  };
};

// The engine's reads plus the writes the fake sink relays through.
type FakeDb = EngineDatabase &
  Pick<OpenDatabase, "readLogRows" | "resetDepth" | "clearCacheForFile">;

// Holds the unified Log rows keyed by name — the fake analogue of the v12
// `logs` table. Mutable so relayed writes (resets, deletes) are visible to
// later reads, exercising the real persistence round-trips.
const createFakeDb = (initialRows: Log[] = []): FakeDb => {
  const rows: Record<string, Log> = Object.fromEntries(
    initialRows.map((row) => [row.name, { ...row }])
  );

  return {
    readLogs: () =>
      Promise.resolve(Object.values(rows).map((row) => ({ ...row }))),
    readLogRow: (file: string) =>
      Promise.resolve(rows[file] ? { ...rows[file] } : null),
    readLogRows: (files: string[]) =>
      Promise.resolve(
        Object.fromEntries(
          files.flatMap((file) => {
            const row = rows[file];
            return row ? [[file, { ...row }] as const] : [];
          })
        )
      ),
    resetDepth: (files: string[]) => {
      for (const file of files) {
        const current = rows[file];
        if (current) {
          rows[file] = listedRow({
            name: current.name,
            task: current.task,
            task_id: current.task_id,
            mtime: current.mtime,
          });
        }
      }
      return Promise.resolve();
    },
    clearCacheForFile: (file: string) => {
      delete rows[file];
      return Promise.resolve();
    },
    getCacheStats: () =>
      Promise.resolve({
        logFiles: Object.keys(rows).length,
        logSummaries: 0,
        logHeaders: 0,
        sampleSummaries: 0,
      }),
  };
};

// `db`, when provided, is a realism relay — mirrors how the real sink
// (logsContent.ts) persists through to IndexedDB, so tests can exercise
// persistence round-trips (start()-time reset, invalidation resets) without
// a real database.
const createFakeSink = (db?: FakeDb) => {
  const calls = {
    replaceRows: [] as Log[][],
    mergeRows: [] as Record<string, Partial<Log>>[],
    setListing: [] as LogHandle[][],
    mergePreviews: [] as Record<string, LogPreview>[],
    listed: [] as LogHandle[][],
    writePreviews: [] as Record<string, LogPreview>[],
    writeDetails: [] as Record<string, LogDetails>[],
    reset: [] as string[][],
    deleted: [] as string[],
    clearAll: 0,
  };
  const sink: LogsContentSink = {
    replaceRows: (rows) => {
      calls.replaceRows.push(rows);
    },
    mergeRows: (patches) => {
      calls.mergeRows.push(patches);
    },
    setListing: (handles) => {
      calls.setListing.push(handles);
    },
    mergePreviews: (previews) => {
      calls.mergePreviews.push(previews);
    },
    applyListing: async ({ deleted, invalidated, listing }) => {
      calls.deleted.push(...deleted);
      if (invalidated.length > 0) {
        calls.reset.push(invalidated);
      }
      if (db) {
        await Promise.all(deleted.map((name) => db.clearCacheForFile(name)));
        await db.resetDepth(invalidated);
      }
      calls.listed.push(listing);
      const known: Record<string, Log> = db
        ? await db.readLogRows(listing.map((h) => h.name))
        : {};
      return listing.map((h) => known[h.name] ?? listedRow(h));
    },
    writePreviews: (previews) => {
      calls.writePreviews.push(previews);
      return Promise.resolve();
    },
    writeDetails: (details) => {
      calls.writeDetails.push(details);
      return Promise.resolve({});
    },
    clearAll: () => {
      calls.clearAll++;
      return Promise.resolve();
    },
  };
  return { sink, calls };
};

const createEngine = async (
  deps: Partial<Omit<FetchEngineDeps, "database">> & {
    api: ClientAPI;
    database?: FakeDb;
  },
  options: ConstructorParameters<typeof FetchEngine>[0] = {}
) => {
  const engine = new FetchEngine({
    flushDelayMs: 0,
    statsDelayMs: 0,
    ...options,
  });
  const { sink, calls } = createFakeSink(deps.database ?? undefined);
  await engine.start({
    api: deps.api,
    database: deps.database ?? null,
    sink: deps.sink ?? sink,
    logDir: deps.logDir ?? "dir/logs",
  });
  return { engine, sinkCalls: calls };
};

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// --- tests ---

describe("testEngineDatabase", () => {
  it("rejects un-stubbed reads without touching IndexedDB", async () => {
    const before = await Dexie.getDatabaseNames();
    const db = testEngineDatabase();

    await expect(db.readLogs({ prefix: "dir/logs" })).rejects.toThrow(
      "readLogs is not stubbed"
    );
    await expect(db.readLogRow("dir/logs/a.eval")).rejects.toThrow(
      "readLogRow is not stubbed"
    );
    await expect(db.getCacheStats({ prefix: "dir/logs" })).rejects.toThrow(
      "getCacheStats is not stubbed"
    );
    expect(await Dexie.getDatabaseNames()).toEqual(before);
  });
});

describe("FetchEngine.ensure (detailed)", () => {
  it("fetches a missing log fresh and writes it through the sink (single-file mode: no database, no producer)", async () => {
    const { api, detailCalls } = createFakeApi();
    const { engine, sinkCalls } = await createEngine({ api });

    await engine.ensure("logs/a.eval", { depth: "detailed", priority: "user" });

    expect(detailCalls).toEqual([{ file: "logs/a.eval", cached: false }]);
    await vi.waitFor(() => {
      expect(sinkCalls.writeDetails).toEqual([
        { "logs/a.eval": makeDetails("logs/a.eval") },
      ]);
      expect(sinkCalls.mergePreviews.length).toBe(1);
    });
  });

  it("shares one in-flight fetch across concurrent callers", async () => {
    const fake = createFakeApi({ gated: true });
    const { engine } = await createEngine({ api: fake.api });

    const first = engine.ensure("a.eval", {
      depth: "detailed",
      priority: "user",
    });
    const second = engine.ensure("a.eval", {
      depth: "detailed",
      priority: "user",
    });
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(1));
    fake.releaseAll();

    await Promise.all([first, second]);
    expect(fake.detailCalls.length).toBe(1);
  });

  it("rejects the waiter when the fetch fails", async () => {
    const fake = createFakeApi({ failFor: ["a.eval"] });
    const { engine } = await createEngine({ api: fake.api });

    await expect(
      engine.ensure("a.eval", { depth: "detailed", priority: "user" })
    ).rejects.toThrow("fetch failed: a.eval");
  });

  it("rejects the waiter when the cache read fails", async () => {
    const fake = createFakeApi();
    const { engine } = await createEngine({
      api: fake.api,
      database: {
        ...createFakeDb(),
        readLogRow: () => Promise.reject(new Error("cache read failed")),
      },
    });

    await expect(
      engine.ensure("a.eval", { depth: "detailed", priority: "user" })
    ).rejects.toThrow("cache read failed");
  });

  it("read-through: cached completed details resolve immediately, then refresh in the background", async () => {
    const cached = detailedRow(handle("a.eval"), "success", {
      tags: ["cached"],
    });
    const fake = createFakeApi();
    const { engine, sinkCalls } = await createEngine({
      api: fake.api,
      database: createFakeDb([cached]),
    });

    const mergesAtStart = sinkCalls.mergeRows.length;
    await engine.ensure("a.eval", { depth: "detailed", priority: "user" });

    // The hit merges the cached row into the cache (beyond the start() seed).
    expect(sinkCalls.mergeRows.length).toBe(mergesAtStart + 1);
    expect(sinkCalls.mergeRows[mergesAtStart]).toEqual({ "a.eval": cached });
    // The background refresh still fetches fresh data and writes it through.
    await vi.waitFor(() => {
      expect(fake.detailCalls).toEqual([{ file: "a.eval", cached: false }]);
      expect(sinkCalls.writeDetails).toContainEqual({
        "a.eval": makeDetails("a.eval"),
      });
    });
  });

  it("read-through: a cached running log is not served stale", async () => {
    const cached = detailedRow(handle("a.eval"), "started");
    const fake = createFakeApi();
    const { engine, sinkCalls } = await createEngine({
      api: fake.api,
      database: createFakeDb([cached]),
    });

    const mergesAtStart = sinkCalls.mergeRows.length;
    await engine.ensure("a.eval", { depth: "detailed", priority: "user" });

    // The settle came from the network (fresh, success), not the stale row —
    // no read-through merge happened.
    expect(sinkCalls.mergeRows.length).toBe(mergesAtStart);
    expect(sinkCalls.writeDetails).toContainEqual({
      "a.eval": makeDetails("a.eval"),
    });
    expect(fake.detailCalls).toEqual([{ file: "a.eval", cached: false }]);
  });

  it("resolves against the listing key when given a relative suffix", async () => {
    const fake = createFakeApi();
    const { engine } = await createEngine({
      api: fake.api,
      database: createFakeDb([listedRow(handle("dir/logs/a.eval", 5))]),
    });

    await engine.ensure("logs/a.eval", { depth: "detailed", priority: "user" });

    expect(fake.detailCalls).toEqual([
      { file: "dir/logs/a.eval", cached: false },
    ]);
  });

  it("user-priority fetches front-run queued background work", async () => {
    const fake = createFakeApi({ gated: true });
    const { engine } = await createEngine(
      { api: fake.api },
      { concurrency: 1 }
    );

    const blocker = engine.ensure("blocker.eval", {
      depth: "detailed",
      priority: "background",
    });
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(1));
    const background = engine.ensure("background.eval", {
      depth: "detailed",
      priority: "background",
    });
    const user = engine.ensure("user.eval", {
      depth: "detailed",
      priority: "user",
    });
    fake.releaseAll();
    await Promise.all([blocker, background, user]);

    expect(fake.detailCalls.map((call) => call.file)).toEqual([
      "blocker.eval",
      "user.eval",
      "background.eval",
    ]);
  });

  it("a duplicate ensure bumps the queued item's priority", async () => {
    const fake = createFakeApi({ gated: true });
    const { engine } = await createEngine(
      { api: fake.api },
      { concurrency: 1 }
    );

    const blocker = engine.ensure("blocker.eval", {
      depth: "detailed",
      priority: "background",
    });
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(1));
    const c = engine.ensure("c.eval", {
      depth: "detailed",
      priority: "background",
    });
    const d = engine.ensure("d.eval", {
      depth: "detailed",
      priority: "elevated",
    });
    // Without the bump, d (elevated) would beat c (background).
    const cAgain = engine.ensure("c.eval", {
      depth: "detailed",
      priority: "user",
    });
    expect(cAgain).toBe(c);
    fake.releaseAll();
    await Promise.all([blocker, c, d]);

    expect(fake.detailCalls.map((call) => call.file)).toEqual([
      "blocker.eval",
      "c.eval",
      "d.eval",
    ]);
  });
});

describe("FetchEngine.start", () => {
  it("hydrates the cache from persisted rows (cache-only seed)", async () => {
    const rows = [
      detailedRow(handle("a.eval", 2)),
      listedRow(handle("b.eval", 1)),
    ];
    const { api } = createFakeApi();
    const { engine, sinkCalls } = await createEngine({
      api,
      database: createFakeDb(rows),
    });

    expect(sinkCalls.replaceRows).toEqual([rows]);
    expect(engine.listing()).toEqual(rows);
    // Seeding is cache-only: nothing is re-persisted or fetched.
    expect(sinkCalls.writeDetails).toEqual([]);
  });

  it("a start superseded while its readLogs settles never seeds the new session", async () => {
    // start() suspends on the database read; a stop()/start() (dir switch)
    // landing in that window must win regardless of which continuation lands
    // last — the superseded start bails instead of seeding the new session
    // with the old dir's rows.
    const rowsA = deferred<Log[]>();
    const dbA = testEngineDatabase({ readLogs: () => rowsA.promise });
    const rowB = previewedRow(handle("b.eval", 1));
    const engine = new FetchEngine({ flushDelayMs: 0, statsDelayMs: 0 });
    const sinkA = createFakeSink();
    const sinkB = createFakeSink();
    const { api } = createFakeApi();

    const startA = engine.start({
      api,
      database: dbA,
      sink: sinkA.sink,
      logDir: "dirA",
    });
    await engine.start({
      api,
      database: createFakeDb([rowB]),
      sink: sinkB.sink,
      logDir: "dirB",
    });
    rowsA.resolve([previewedRow(handle("a.eval", 1))]);
    await startA;

    expect(sinkA.calls.replaceRows).toEqual([]);
    expect(sinkB.calls.replaceRows).toEqual([[rowB]]);
    expect(engine.listing()).toEqual([rowB]);
  });
});

describe("FetchEngine.applyListing", () => {
  it("clears deleted files, resets invalidated rows to listed depth, activates the listing, and backfills", async () => {
    const kept = handle("kept.eval", 1);
    const changed = handle("changed.eval", 3);
    const added = handle("added.eval", 2);
    const fake = createFakeApi();
    const { engine, sinkCalls } = await createEngine({
      api: fake.api,
      database: createFakeDb([detailedRow(kept)]),
    });

    const full = await engine.applyListing({
      listing: [kept, changed, added],
      invalidated: ["changed.eval", "added.eval"],
      deleted: ["gone.eval"],
      persistListing: true,
    });

    // Deleted files are cleared outright; invalidated (changed or newly
    // discovered) rows keep their identity but drop back to listed depth.
    expect(sinkCalls.deleted).toEqual(["gone.eval"]);
    expect(sinkCalls.reset).toEqual([["changed.eval", "added.eval"]]);
    expect(sinkCalls.listed).toEqual([[kept, changed, added]]);
    expect(full.map((h) => h.name)).toEqual([
      "kept.eval",
      "changed.eval",
      "added.eval",
    ]);
    expect(engine.listing()).toEqual(full);

    // Invalidated + missing details and previews get fetched; kept has both.
    await vi.waitFor(() => {
      expect(fake.detailCalls.map((call) => call.file).sort()).toEqual([
        "added.eval",
        "changed.eval",
      ]);
      expect(fake.summaryCalls.flat().sort()).toEqual([
        "added.eval",
        "changed.eval",
      ]);
    });
  });

  it("fetches invalidated details fresh (a memoized remote file would re-serve the stale snapshot)", async () => {
    const changed = handle("changed.eval", 3);
    const fake = createFakeApi();
    const { engine } = await createEngine({
      api: fake.api,
      database: createFakeDb([detailedRow(changed, "started")]),
    });

    await engine.applyListing({
      listing: [changed],
      invalidated: ["changed.eval"],
      deleted: [],
      persistListing: true,
    });

    await vi.waitFor(() => {
      expect(fake.detailCalls).toEqual([
        { file: "changed.eval", cached: false },
      ]);
    });
  });

  it("keeps the fresh flag across detail-fetch retries (a retry must not re-serve the stale snapshot)", async () => {
    const changed = handle("changed.eval", 3);
    const fake = createFakeApi({ failDetailsOnceFor: ["changed.eval"] });
    const { engine } = await createEngine({
      api: fake.api,
      database: createFakeDb([detailedRow(changed, "started")]),
    });

    await engine.applyListing({
      listing: [changed],
      invalidated: ["changed.eval"],
      deleted: [],
      persistListing: true,
    });

    await vi.waitFor(() => {
      expect(fake.detailCalls).toEqual([
        { file: "changed.eval", cached: false },
        { file: "changed.eval", cached: false },
      ]);
    });
  });

  it("a mid-flight invalidation's fresh flag survives the older attempt's settle", async () => {
    const target = handle("x.eval", 1);
    const fake = createFakeApi({ gated: true });
    const { engine } = await createEngine(
      { api: fake.api, database: createFakeDb([listedRow(target)]) },
      { concurrency: 1 }
    );

    // Missing-details backfill: a non-fresh fetch of x.eval, gated in flight.
    await engine.applyListing({
      listing: [target],
      invalidated: [],
      deleted: [],
      persistListing: true,
    });
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(1));
    expect(fake.detailCalls[0]).toEqual({ file: "x.eval", cached: undefined });

    // While that attempt is in flight, the file changes on the server.
    await engine.applyListing({
      listing: [handle("x.eval", 2)],
      invalidated: ["x.eval"],
      deleted: [],
      persistListing: true,
    });

    fake.releaseAll();

    // The re-enqueued invalidation fetch must be fresh — the older attempt's
    // settle must not have consumed the flag the invalidation just set.
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(2));
    expect(fake.detailCalls[1]).toEqual({ file: "x.eval", cached: false });
  });

  it("re-fetches previews persisted as started (the run may have finished)", async () => {
    const running = handle("running.eval", 1);
    const fake = createFakeApi();
    const { engine } = await createEngine({
      api: fake.api,
      database: createFakeDb([previewedRow(running, "started")]),
    });

    await engine.applyListing({
      listing: [running],
      invalidated: [],
      deleted: [],
      persistListing: true,
    });

    await vi.waitFor(() => {
      expect(fake.summaryCalls.flat()).toEqual(["running.eval"]);
    });
  });

  it("rejects pending fetches for deleted files", async () => {
    const fake = createFakeApi({ gated: true });
    const { engine } = await createEngine(
      { api: fake.api, database: createFakeDb() },
      { concurrency: 1 }
    );

    const blocker = engine.ensure("blocker.eval", {
      depth: "detailed",
      priority: "background",
    });
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(1));
    const doomed = engine.ensure("doomed.eval", {
      depth: "detailed",
      priority: "background",
    });

    await engine.applyListing({
      listing: [],
      invalidated: [],
      deleted: ["doomed.eval"],
      persistListing: true,
    });

    await expect(doomed).rejects.toThrow("Log file deleted: doomed.eval");
    fake.releaseAll();
    await blocker;
    expect(fake.detailCalls.map((call) => call.file)).toEqual(["blocker.eval"]);
  });

  // F1a: on a cold db every file is invalidated/missing; details backfill
  // used to enqueue before preview backfill, so priority ties (both High)
  // broke by insertion order in details' favor — starving the listing's
  // paint behind every detail fetch.
  it("cold-listing apply claims previews before completing all details backfill (paint ordering)", async () => {
    const files = [handle("a.eval"), handle("b.eval"), handle("c.eval")];
    const fake = createFakeApi();
    const { engine } = await createEngine({
      api: fake.api,
      database: createFakeDb(files.map(listedRow)),
    });

    await engine.applyListing({
      listing: files,
      invalidated: [],
      deleted: [],
      persistListing: true,
    });

    await vi.waitFor(() => expect(fake.callOrder.length).toBeGreaterThan(0));
    expect(fake.callOrder[0]).toMatch(/^preview:/);
  });

  it("claims the entire preview tail before any missing-details backfill (cold dir)", async () => {
    // More files than the High preview first wave (25) so a lower-priority
    // preview tail exists; previewBatchSize 25 keeps the tail out of the
    // wave's batch; concurrency 1 makes the claim order strictly serial.
    const files = Array.from({ length: 28 }, (_, i) =>
      handle(`log-${String(i).padStart(2, "0")}.eval`)
    );
    const fake = createFakeApi();
    const { engine } = await createEngine(
      { api: fake.api, database: createFakeDb(files.map(listedRow)) },
      { concurrency: 1, previewBatchSize: 25 }
    );

    await engine.applyListing({
      listing: files,
      invalidated: [],
      deleted: [],
      persistListing: true,
    });

    await vi.waitFor(() => expect(fake.detailCalls).toHaveLength(files.length));
    // Every file's preview must land via the cheap batched endpoint before
    // any heavyweight detail fetch — when details outrank the preview tail
    // they claim first and the cross-kind coalesce cancels the tail's queued
    // previews outright (those rows then paint at details pace).
    expect([...fake.summaryCalls.flat()].sort()).toEqual(
      files.map((file) => file.name)
    );
    const kinds = fake.callOrder
      .map((call) => (call.startsWith("preview:") ? "p" : "d"))
      .join("");
    expect(kinds).toMatch(/^p+d+$/);
  });

  // F1b: the cross-kind coalesce removes a queued preview item on EVERY ok
  // details settle, but only the waitered branch used to repaint the
  // preview — a background (unwaitered) settle dropped the preview on the
  // floor entirely, leaving the file to thrash preview backfill forever.
  it("a background details success stashes a persisted preview for the log whose preview fetch it coalesced away", async () => {
    const target = handle("a.eval");
    const fake = createFakeApi({ gated: true });
    const { engine, sinkCalls } = await createEngine(
      {
        api: fake.api,
        // A previewed-depth row so backfill won't itself enqueue a preview —
        // the ONLY preview job is our explicit ensure(previewed) below.
        database: createFakeDb([previewedRow(target)]),
      },
      { concurrency: 1 }
    );

    const blocker = engine.ensure("blocker.eval", {
      depth: "detailed",
      priority: "background",
    });
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(1));

    // Unwaitered (background) details backfill for the same file — distinct
    // from the waitered branch already covered by "a successful details
    // fetch removes a queued preview fetch for the same log".
    await engine.applyListing({
      listing: [target],
      invalidated: [],
      deleted: [],
      persistListing: true,
    });
    // Enqueued AFTER the details backfill: both are Medium, ties break by
    // insertion order, so the details fetch claims first and the coalesce
    // has this still-queued preview to remove.
    await engine.ensure("a.eval", {
      depth: "previewed",
      priority: "background",
    });

    fake.releaseAll();
    await blocker;

    await vi.waitFor(() => {
      expect(sinkCalls.writePreviews).toContainEqual({
        "a.eval": toLogPreview(makeDetails("a.eval")),
      });
    });
    expect(fake.summaryCalls.flat()).not.toContain("a.eval");
  });
});

describe("FetchEngine.applyListing", () => {
  it("tells the sink whether the listing is the whole dir's", async () => {
    const fake = createFakeApi();
    const { sink } = createFakeSink();
    const applied = vi.fn<LogsContentSink["applyListing"]>((change) =>
      sink.applyListing(change)
    );
    const { engine } = await createEngine({
      api: fake.api,
      sink: { ...sink, applyListing: applied },
    });

    await engine.applyListing({
      listing: [handle("a.eval", 1)],
      invalidated: [],
      deleted: [],
      complete: true,
      persistListing: true,
    });

    expect(applied.mock.calls[0]?.[0].complete).toBe(true);
  });

  it("keeps its listing when a change fails to apply, so the next sync retries it", async () => {
    const fake = createFakeApi();
    const { sink, calls } = createFakeSink();
    const failing = vi.fn<LogsContentSink["applyListing"]>((change) =>
      sink.applyListing(change)
    );
    const { engine } = await createEngine({
      api: fake.api,
      sink: { ...sink, applyListing: failing },
    });
    const listed = (names: string[], deleted: string[] = []) => ({
      listing: names.map((name) => handle(name, 1)),
      invalidated: [],
      deleted,
      persistListing: true,
    });
    const names = () => engine.listing().map((row) => row.name);
    await engine.applyListing(listed(["kept.eval", "gone.eval"]));
    failing.mockRejectedValueOnce(new Error("quota"));
    const next = listed(["kept.eval"], ["gone.eval"]);

    await expect(engine.applyListing(next)).rejects.toThrow("quota");
    expect(names()).toEqual(["kept.eval", "gone.eval"]);

    await engine.applyListing(next);
    expect(names()).toEqual(["kept.eval"]);
    expect(calls.deleted).toEqual(["gone.eval"]);
  });

  it("still answers a waiting request for a changed file when the change fails to apply", async () => {
    const fake = createFakeApi({ gated: true });
    const { sink } = createFakeSink();
    const failing = vi.fn<LogsContentSink["applyListing"]>((change) =>
      sink.applyListing(change)
    );
    const { engine } = await createEngine(
      { api: fake.api, sink: { ...sink, applyListing: failing } },
      { concurrency: 1 }
    );
    // One worker, held on another file: the request for a.eval stays queued.
    const busy = engine.ensure("busy.eval", {
      depth: "detailed",
      priority: "user",
    });
    await vi.waitFor(() => expect(fake.gates).toHaveLength(1));
    const waiting = engine.ensure("a.eval", {
      depth: "detailed",
      priority: "user",
    });
    failing.mockRejectedValueOnce(new Error("quota"));

    await expect(
      engine.applyListing({
        listing: [handle("a.eval", 2)],
        invalidated: ["a.eval"],
        deleted: [],
        persistListing: true,
      })
    ).rejects.toThrow("quota");
    fake.releaseAll();

    await expect(Promise.all([busy, waiting])).resolves.toBeDefined();
  });

  it("reads a changed file again, fresh, when its change fails to apply mid-read", async () => {
    const fake = createFakeApi({ gated: true });
    const { sink } = createFakeSink();
    const failing = vi.fn<LogsContentSink["applyListing"]>((change) =>
      sink.applyListing(change)
    );
    const { engine } = await createEngine({
      api: fake.api,
      sink: { ...sink, applyListing: failing },
    });
    const waiting = engine.ensure("a.eval", {
      depth: "detailed",
      priority: "user",
    });
    await vi.waitFor(() => expect(fake.gates).toHaveLength(1));
    failing.mockRejectedValueOnce(new Error("quota"));

    await expect(
      engine.applyListing({
        listing: [handle("a.eval", 2)],
        invalidated: ["a.eval"],
        deleted: [],
        persistListing: true,
      })
    ).rejects.toThrow("quota");
    fake.releaseAll();
    await waiting;

    await vi.waitFor(() =>
      expect(fake.detailCalls).toEqual([
        { file: "a.eval", cached: false },
        { file: "a.eval", cached: false },
      ])
    );
  });

  describe("details fetched before a file changed", () => {
    const written = (calls: { writeDetails: Record<string, LogDetails>[] }) =>
      calls.writeDetails.flatMap((batch) =>
        Object.values(batch).map((details) => details.eval.eval_id)
      );
    const versioned = {
      detailsFor: (file: string, nthCall: number) =>
        makeDetails(`${file}#${nthCall}`),
    };
    const listed = (mtime: number, invalidated: string[] = []) => ({
      listing: [handle("a.eval", mtime)],
      invalidated,
      deleted: [],
      persistListing: true,
    });

    it("are not written when they settle while the change is applied", async () => {
      const fake = createFakeApi({ gated: true, ...versioned });
      const { sink, calls } = createFakeSink();
      const { engine } = await createEngine(
        {
          api: fake.api,
          sink: {
            ...sink,
            applyListing: async (change) => {
              if (change.invalidated.includes("a.eval")) {
                fake.gates.shift()?.resolve();
                await tick();
                await tick();
              }
              return sink.applyListing(change);
            },
          },
        },
        { concurrency: 2 }
      );
      await engine.applyListing(listed(1));
      await vi.waitFor(() => expect(fake.gates).toHaveLength(1));

      await engine.applyListing(listed(2, ["a.eval"]));
      await vi.waitFor(() => expect(fake.gates).toHaveLength(1));
      fake.gates[0]?.resolve();

      await vi.waitFor(() => expect(written(calls)).toContain("a.eval#2"));
      expect(written(calls)).toEqual(["a.eval#2"]);
    });

    it("are not written when they were waiting to be flushed", async () => {
      const fake = createFakeApi({ gated: true, ...versioned });
      const { sink, calls } = createFakeSink();
      const firstFlush = deferred<void>();
      let flushes = 0;
      const { engine } = await createEngine(
        {
          api: fake.api,
          sink: {
            ...sink,
            // The first flush stays in flight, so later results wait behind it.
            writeDetails: async (details) => {
              flushes += 1;
              if (flushes === 1) {
                await firstFlush.promise;
              }
              return sink.writeDetails(details);
            },
          },
        },
        { concurrency: 1 }
      );
      const both = (bMtime: number, invalidated: string[] = []) => ({
        listing: [handle("a.eval", 1), handle("b.eval", bMtime)],
        invalidated,
        deleted: [],
        persistListing: true,
      });
      const fetchesOf = (file: string) =>
        fake.detailCalls.filter((call) => call.file === file).length;
      const releaseNext = async () => {
        await vi.waitFor(() => expect(fake.gates).toHaveLength(1));
        fake.gates.shift()?.resolve();
        await tick();
      };
      await engine.applyListing(both(1));
      await releaseNext();
      await vi.waitFor(() => expect(flushes).toBe(1));
      await releaseNext();
      expect(fetchesOf("b.eval")).toBe(1);

      // b.eval's first result is waiting behind the flush when it changes;
      // its replacement is still being fetched when the flush ends.
      await engine.applyListing(both(2, ["b.eval"]));
      await vi.waitFor(() => expect(fetchesOf("b.eval")).toBe(2));
      firstFlush.resolve();
      await tick();
      await tick();

      expect(written(calls)).not.toContain("b.eval#1");
      fake.releaseAll();
      await vi.waitFor(() => expect(written(calls)).toContain("b.eval#2"));
    });

    /** An engine that already knows a.eval at mtime 1, as after a sync. */
    const knowing = (
      fake: ReturnType<typeof createFakeApi>,
      wrap: (sink: LogsContentSink) => LogsContentSink = (sink) => sink
    ) => {
      const database = createFakeDb([listedRow(handle("a.eval", 1))]);
      const { sink, calls } = createFakeSink(database);
      return createEngine(
        { api: fake.api, database, sink: wrap(sink) },
        { concurrency: 1 }
      ).then(({ engine }) => ({ engine, calls }));
    };
    const waitFor = (engine: FetchEngine, file: string) => {
      const state = { settled: false };
      const promise = engine
        .ensure(file, { depth: "detailed", priority: "user" })
        .finally(() => {
          state.settled = true;
        });
      return { state, promise };
    };

    it("leave a waiting caller waiting for the read that replaces them", async () => {
      const fake = createFakeApi({ gated: true, ...versioned });
      const { engine, calls } = await knowing(fake);
      const caller = waitFor(engine, "a.eval");
      await vi.waitFor(() => expect(fake.gates).toHaveLength(1));

      await engine.applyListing(listed(2, ["a.eval"]));
      fake.gates.shift()?.resolve();
      await tick();
      await tick();
      expect(written(calls)).toEqual([]);
      expect(caller.state.settled).toBe(false);

      fake.releaseAll();
      await caller.promise;
      await vi.waitFor(() => expect(written(calls)).toEqual(["a.eval#2"]));
    });

    it("are replaced ahead of older backfill work when a caller is waiting", async () => {
      const fake = createFakeApi({ gated: true, ...versioned });
      const { engine } = await knowing(fake);
      // Backfill for files an earlier sync listed is already queued at
      // High behind the one busy worker.
      const earlier = ["b.eval", "c.eval"];
      await engine.applyListing({
        listing: [handle("a.eval", 1), ...earlier.map((n) => handle(n, 1))],
        invalidated: earlier,
        deleted: [],
        persistListing: true,
      });
      await vi.waitFor(() => expect(fake.gates).toHaveLength(1));
      const caller = waitFor(engine, "a.eval");
      // Let the caller's own read reach the queue before the change removes it.
      await tick();

      await engine.applyListing({
        listing: [handle("a.eval", 2), ...earlier.map((n) => handle(n, 1))],
        invalidated: ["a.eval"],
        deleted: [],
        persistListing: true,
      });
      fake.gates.shift()?.resolve();
      await vi.waitFor(() => expect(fake.detailCalls).toHaveLength(2));

      expect(fake.detailCalls[1]?.file).toBe("a.eval");
      fake.releaseAll();
      await caller.promise;
    });

    it("do not take a preview that is being fetched down with them when they succeed", async () => {
      // Details finishing drops the queued preview they make redundant, but
      // one already in flight may be newer and still reports.
      const previews: (() => void)[] = [];
      const api = testClientAPI({
        get_log_details: (file) => Promise.resolve(makeDetails(file)),
        get_log_summaries_settled: (files) =>
          new Promise((resolve) =>
            previews.push(() =>
              resolve(
                files.map(() => ({
                  ok: true,
                  value: testLogPreview({ eval_id: "fetched preview" }),
                }))
              )
            )
          ),
      });
      const { sink, calls } = createFakeSink();
      const { engine } = await createEngine({ api, sink }, { concurrency: 2 });
      await engine.applyListing(listed(1, ["a.eval"]));
      await vi.waitFor(() => expect(previews).toHaveLength(1));
      await vi.waitFor(() => expect(calls.writeDetails).toHaveLength(1));

      previews[0]?.();

      await vi.waitFor(() =>
        expect(
          calls.writePreviews.flatMap((batch) =>
            Object.values(batch).map((preview) => preview.eval_id)
          )
        ).toContain("fetched preview")
      );
    });

    it("are replaced ahead of the backfill when a caller is waiting", async () => {
      const fake = createFakeApi({ gated: true, ...versioned });
      const { engine } = await knowing(fake);
      const caller = waitFor(engine, "a.eval");
      await vi.waitFor(() => expect(fake.gates).toHaveLength(1));
      const others = ["b.eval", "c.eval", "d.eval"];

      await engine.applyListing({
        listing: [
          ...others.map((name) => handle(name, 1)),
          handle("a.eval", 2),
        ],
        invalidated: [...others, "a.eval"],
        deleted: [],
        persistListing: true,
      });
      fake.gates.shift()?.resolve();
      await vi.waitFor(() => expect(fake.detailCalls).toHaveLength(2));

      expect(fake.detailCalls[1]?.file).toBe("a.eval");
      fake.releaseAll();
      await caller.promise;
    });

    it("are replaced by one read, not two, when a worker is free", async () => {
      const fake = createFakeApi({ gated: true, ...versioned });
      const database = createFakeDb([listedRow(handle("a.eval", 1))]);
      const { sink, calls } = createFakeSink(database);
      const { engine } = await createEngine({ api: fake.api, database, sink });
      const caller = waitFor(engine, "a.eval");
      await vi.waitFor(() => expect(fake.gates).toHaveLength(1));

      await engine.applyListing(listed(2, ["a.eval"]));
      await tick();
      fake.releaseAll();
      await caller.promise;
      await tick();

      expect(fake.detailCalls.map((call) => call.file)).toEqual([
        "a.eval",
        "a.eval",
      ]);
      expect(written(calls)).toEqual(["a.eval#2"]);
    });

    it("leave a deletion error for a log that was shown from the cache", async () => {
      // Its caller was answered from the stored row; only the refresh behind
      // that answer is still in flight when the file is deleted.
      const fake = createFakeApi({ gated: true, ...versioned });
      const database = createFakeDb([detailedRow(handle("a.eval", 1))]);
      const { sink } = createFakeSink(database);
      const { engine } = await createEngine({ api: fake.api, database, sink });
      await engine.ensure("a.eval", { depth: "detailed", priority: "user" });
      await vi.waitFor(() => expect(fake.gates).toHaveLength(1));

      await engine.applyListing({
        listing: [],
        invalidated: [],
        deleted: ["a.eval"],
        persistListing: true,
      });

      expect(engine.fetchState("a.eval")?.details_fetch_error).toBe(
        "Log file deleted: a.eval"
      );
      fake.releaseAll();
    });

    it("are not written when the file was deleted, and its caller is told why", async () => {
      const fake = createFakeApi({ gated: true, ...versioned });
      const { engine, calls } = await knowing(fake);
      const caller = waitFor(engine, "a.eval");
      await vi.waitFor(() => expect(fake.gates).toHaveLength(1));

      await engine.applyListing({
        listing: [],
        invalidated: [],
        deleted: ["a.eval"],
        persistListing: true,
      });
      await expect(caller.promise).rejects.toThrow("Log file deleted: a.eval");
      fake.releaseAll();
      await tick();
      await tick();

      expect(written(calls)).toEqual([]);
      expect(engine.listing()).toEqual([]);
      // A view waiting on the header reads its error from here.
      expect(engine.fetchState("a.eval")?.details_fetch_error).toBe(
        "Log file deleted: a.eval"
      );
    });

    it("are not written when the change failed to apply; the caller gets the next read", async () => {
      const fake = createFakeApi({ gated: true, ...versioned });
      const failing = vi.fn<LogsContentSink["applyListing"]>();
      const { engine, calls } = await knowing(fake, (sink) => ({
        ...sink,
        applyListing: failing.mockImplementation((change) =>
          sink.applyListing(change)
        ),
      }));
      const caller = waitFor(engine, "a.eval");
      await vi.waitFor(() => expect(fake.gates).toHaveLength(1));
      failing.mockRejectedValueOnce(new Error("quota"));

      await expect(engine.applyListing(listed(2, ["a.eval"]))).rejects.toThrow(
        "quota"
      );
      fake.gates.shift()?.resolve();
      await tick();
      await tick();
      expect(caller.state.settled).toBe(false);

      fake.releaseAll();
      await caller.promise;
      expect(written(calls)).toEqual(["a.eval#2"]);
    });

    it("do not clear the error of the read that replaced them", async () => {
      // Only the first read waits to be answered; every later one fails.
      const first = Promise.withResolvers<LogDetails>();
      let reads = 0;
      const api = testClientAPI({
        get_log_details: () => {
          reads += 1;
          return reads === 1
            ? first.promise
            : Promise.reject(new Error("boom"));
        },
        get_log_summaries_settled: (files) =>
          Promise.resolve(
            files.map((file) => ({ ok: true, value: makePreview(file) }))
          ),
      });
      const database = createFakeDb([listedRow(handle("a.eval", 1))]);
      const { sink, calls } = createFakeSink(database);
      const { engine } = await createEngine(
        { api, database, sink },
        { concurrency: 2 }
      );
      await engine.applyListing(listed(1));
      await vi.waitFor(() => expect(reads).toBe(1));

      await engine.applyListing(listed(2, ["a.eval"]));
      await vi.waitFor(() =>
        expect(engine.fetchState("a.eval")?.details_fetch_error).toBe("boom")
      );
      first.resolve(makeDetails("a.eval#old"));
      await tick();
      await tick();

      expect(engine.fetchState("a.eval")?.details_fetch_error).toBe("boom");
      expect(written(calls)).toEqual([]);
    });

    it("are not retried for a deleted file, and the reason stays on record", async () => {
      const fake = createFakeApi({
        gated: true,
        ...versioned,
        failFor: ["a.eval"],
      });
      const { engine } = await knowing(fake);
      const caller = waitFor(engine, "a.eval");
      await vi.waitFor(() => expect(fake.gates).toHaveLength(1));

      await engine.applyListing({
        listing: [],
        invalidated: [],
        deleted: ["a.eval"],
        persistListing: true,
      });
      await expect(caller.promise).rejects.toThrow("Log file deleted: a.eval");
      fake.gates.shift()?.resolve();
      await new Promise((resolve) => setTimeout(resolve, 150));

      expect(fake.detailCalls).toHaveLength(1);
      expect(engine.fetchState("a.eval")?.details_fetch_error).toBe(
        "Log file deleted: a.eval"
      );
    });

    it("includes a preview that was being fetched", async () => {
      const batches: ((eval_id: string) => void)[] = [];
      const api = testClientAPI({
        get_log_details: (file) => Promise.resolve(makeDetails(file)),
        get_log_summaries_settled: (files) =>
          new Promise((resolve) =>
            batches.push((eval_id) =>
              resolve(
                files.map(() => ({
                  ok: true,
                  value: testLogPreview({ eval_id }),
                }))
              )
            )
          ),
      });
      const database = createFakeDb([listedRow(handle("a.eval", 1))]);
      const { sink, calls } = createFakeSink(database);
      const { engine } = await createEngine(
        { api, database, sink },
        { concurrency: 2 }
      );
      await engine.applyListing(listed(1));
      await vi.waitFor(() => expect(batches).toHaveLength(1));

      await engine.applyListing(listed(2, ["a.eval"]));
      await vi.waitFor(() => expect(batches).toHaveLength(2));
      batches[0]?.("before the change");
      await tick();
      batches[1]?.("after the change");

      const previewed = () =>
        calls.writePreviews.flatMap((batch) =>
          Object.values(batch).map((preview) => preview.eval_id)
        );
      await vi.waitFor(() => expect(previewed()).toContain("after the change"));
      expect(previewed()).not.toContain("before the change");
    });

    it("leave no preview behind when one was waiting to be flushed", async () => {
      // After the change the file's own preview can't be fetched, so nothing
      // newer replaces what the old read left staged.
      const state = { changed: false };
      const fake = createFakeApi({
        gated: true,
        ...versioned,
        failSummaryWhen: (file) => state.changed && file === "b.eval",
      });
      const { sink, calls } = createFakeSink();
      const firstFlush = deferred<void>();
      let flushes = 0;
      const { engine } = await createEngine(
        {
          api: fake.api,
          sink: {
            ...sink,
            // The first flush stays in flight, so later previews wait.
            writePreviews: async (previews) => {
              flushes += 1;
              if (flushes === 1) {
                await firstFlush.promise;
              }
              return sink.writePreviews(previews);
            },
          },
        },
        { concurrency: 1 }
      );
      const both = (bMtime: number, invalidated: string[] = []) => ({
        listing: [handle("a.eval", 1), handle("b.eval", bMtime)],
        invalidated,
        deleted: [],
        persistListing: true,
      });
      await engine.applyListing(both(1));
      await vi.waitFor(() => expect(flushes).toBe(1));
      const previewed = () =>
        calls.writePreviews.flatMap((batch) =>
          Object.values(batch).map((preview) => preview.eval_id)
        );
      const releaseNext = async () => {
        await vi.waitFor(() => expect(fake.gates).toHaveLength(1));
        fake.gates.shift()?.resolve();
        await tick();
      };
      await releaseNext();
      await releaseNext();

      // The preview derived from b.eval's first read is staged behind the
      // held flush when the file changes.
      state.changed = true;
      await engine.applyListing(both(2, ["b.eval"]));
      firstFlush.resolve();
      await tick();
      await tick();

      expect(previewed()).not.toContain("b.eval#1");
      fake.releaseAll();
    });
  });
});

describe("FetchEngine.applyListing epoch fencing", () => {
  it("discards an update whose sync began before a restart (dir switch)", async () => {
    const fake = createFakeApi();
    const { engine } = await createEngine({ api: fake.api });
    const stale = engine.epoch();

    // Dir switch: restart binds the next session's sink.
    const { sink, calls } = createFakeSink();
    await engine.start({
      api: fake.api,
      database: null,
      sink,
      logDir: "dir/logs",
    });
    const before = engine.listing();

    const result = await engine.applyListing({
      listing: [handle("old-dir.eval", 1)],
      invalidated: ["old-dir.eval"],
      deleted: ["gone.eval"],
      persistListing: true,
      epoch: stale,
    });

    expect(result).toEqual(before);
    expect(engine.listing()).toEqual(before);
    expect(engine.getStatus().lastSyncedAt).toBeUndefined();
    expect(calls.deleted).toEqual([]);
    expect(calls.reset).toEqual([]);
    expect(calls.listed).toEqual([]);
    expect(calls.setListing).toEqual([]);
  });

  it("stops mutating when a restart lands mid-apply", async () => {
    const fake = createFakeApi();
    const gate = deferred<void>();
    const { sink: firstSink, calls: firstCalls } = createFakeSink();
    const gatedSink: LogsContentSink = {
      ...firstSink,
      applyListing: async (change) => {
        await gate.promise;
        return firstSink.applyListing(change);
      },
    };
    const engine = new FetchEngine({ flushDelayMs: 0, statsDelayMs: 0 });
    await engine.start({
      api: fake.api,
      database: null,
      sink: gatedSink,
      logDir: "dir/logs",
    });

    const applied = engine.applyListing({
      listing: [handle("old-dir.eval", 1)],
      invalidated: [],
      deleted: ["gone.eval"],
      persistListing: true,
      epoch: engine.epoch(),
    });

    const { sink: secondSink, calls: secondCalls } = createFakeSink();
    await engine.start({
      api: fake.api,
      database: null,
      sink: secondSink,
      logDir: "dir/logs",
    });
    gate.resolve();

    // The in-flight change drains into the old session's sink; everything
    // after the restart is discarded.
    const result = await applied;
    expect(firstCalls.deleted).toEqual(["gone.eval"]);
    expect(result).toEqual([]);
    expect(engine.listing()).toEqual([]);
    expect(secondCalls.listed).toEqual([]);
    expect(secondCalls.setListing).toEqual([]);
  });

  it("a listing sync resolving after a dir switch cannot mutate the new session (regression)", async () => {
    const fake = createFakeApi();
    const gate = deferred<LogFilesResponse>();
    const api: ClientAPI = {
      ...fake.api,
      get_logs: vi.fn(() => gate.promise),
    };
    const { engine } = await createEngine({ api });

    const sync = syncListing(api, engine);

    // Dir switch while the server read is in flight.
    const { sink, calls } = createFakeSink();
    await engine.start({ api, database: null, sink, logDir: "dir/logs" });
    gate.resolve({
      files: [handle("old-dir.eval", 1)],
      response_type: "full",
    });

    expect(await sync).toEqual([]);
    expect(engine.listing()).toEqual([]);
    expect(calls.listed).toEqual([]);
    expect(calls.setListing).toEqual([]);
    expect(calls.reset).toEqual([]);
  });
});

describe("FetchEngine preview backfill discovery (applyListing)", () => {
  it("queues preview fetches for rows below previewed depth or persisted as started", async () => {
    const done = handle("done.eval", 1);
    const running = handle("running.eval", 2);
    const missing = handle("missing.eval", 3);
    const fake = createFakeApi();
    const { engine } = await createEngine({
      api: fake.api,
      database: createFakeDb([
        previewedRow(done),
        previewedRow(running, "started"),
        listedRow(missing),
      ]),
    });

    await engine.applyListing({
      listing: [done, running, missing],
      invalidated: [],
      deleted: [],
      persistListing: true,
    });

    await vi.waitFor(() => {
      expect(fake.summaryCalls.flat().sort()).toEqual([
        "missing.eval",
        "running.eval",
      ]);
    });
  });
});

describe("FetchEngine unified queue (previews + details share one queue)", () => {
  it("a user details ensure claims before a queued Medium preview backfill", async () => {
    const fake = createFakeApi({ gated: true });
    const { engine } = await createEngine(
      { api: fake.api },
      { concurrency: 1 }
    );

    const blocker = engine.ensure("blocker.eval", {
      depth: "detailed",
      priority: "background",
    });
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(1));

    await engine.ensure("backfill.eval", {
      depth: "previewed",
      priority: "background",
    });
    const user = engine.ensure("user.eval", {
      depth: "detailed",
      priority: "user",
    });

    fake.releaseAll();
    await Promise.all([blocker, user]);
    await vi.waitFor(() => expect(fake.summaryCalls.length).toBeGreaterThan(0));

    expect(fake.callOrder).toEqual([
      "detail:blocker.eval",
      "detail:user.eval",
      "preview:backfill.eval",
    ]);
  });

  it("isolates a bad file in a preview batch — the other previews still land", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const handles = Array.from({ length: 24 }, (_, i) =>
      handle(`log${i}.eval`)
    );
    const failing = "log5.eval";
    // Details fail for every file so no details success can land a derived
    // preview for the failing file — writePreviews reflects the preview
    // batch alone.
    const fake = createFakeApi({
      failSummaryFor: [failing],
      failFor: handles.map((h) => h.name),
    });
    const { engine, sinkCalls } = await createEngine({
      api: fake.api,
      database: createFakeDb(handles.map(listedRow)),
    });

    await engine.applyListing({
      listing: handles,
      invalidated: [],
      deleted: [],
      persistListing: true,
    });

    await vi.waitFor(() => {
      const written = sinkCalls.writePreviews.reduce<
        Record<string, LogPreview>
      >((acc, batch) => ({ ...acc, ...batch }), {});
      expect(Object.keys(written)).toHaveLength(23);
      expect(written[failing]).toBeUndefined();
    });
    errorSpy.mockRestore();
  });

  it("a successful details fetch removes a queued preview fetch for the same log", async () => {
    const fake = createFakeApi({ gated: true });
    const { engine } = await createEngine(
      { api: fake.api },
      { concurrency: 1 }
    );

    const blocker = engine.ensure("blocker.eval", {
      depth: "detailed",
      priority: "background",
    });
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(1));

    await engine.ensure("a.eval", {
      depth: "previewed",
      priority: "background",
    });
    const details = engine.ensure("a.eval", {
      depth: "detailed",
      priority: "user",
    });

    fake.releaseAll();
    await Promise.all([blocker, details]);
    await tick();

    expect(fake.summaryCalls).toEqual([]);
  });

  it("ensure(previewed) dedupes with a queued preview backfill (no double fetch)", async () => {
    const target = handle("a.eval");
    const fake = createFakeApi({ gated: true });
    const { engine } = await createEngine(
      { api: fake.api, database: createFakeDb([listedRow(target)]) },
      { concurrency: 1 }
    );

    const blocker = engine.ensure("blocker.eval", {
      depth: "detailed",
      priority: "background",
    });
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(1));

    await engine.applyListing({
      listing: [target],
      invalidated: [],
      deleted: [],
      persistListing: true,
    });
    await engine.ensure("a.eval", { depth: "previewed", priority: "user" });

    fake.releaseAll();
    await blocker;
    await vi.waitFor(() => expect(fake.summaryCalls.length).toBeGreaterThan(0));

    expect(
      fake.summaryCalls.flat().filter((file) => file === "a.eval")
    ).toHaveLength(1);
  });
});

describe("FetchEngine status", () => {
  it("reports syncing while queued work is processing and notifies subscribers", async () => {
    const fake = createFakeApi({ gated: true });
    const { engine } = await createEngine({ api: fake.api });
    const seen: boolean[] = [];
    engine.subscribeStatus(() => seen.push(engine.getStatus().syncing));

    expect(engine.getStatus().syncing).toBe(false);
    const fetching = engine.ensure("a.eval", {
      depth: "detailed",
      priority: "user",
    });
    await vi.waitFor(() => expect(engine.getStatus().syncing).toBe(true));
    fake.releaseAll();
    await fetching;
    await tick();

    expect(engine.getStatus().syncing).toBe(false);
    expect(seen[0]).toBe(true);
    expect(seen[seen.length - 1]).toBe(false);
  });
});

describe("FetchEngine lastSyncedAt", () => {
  it("is set by a listing sync, not by hydration, and cleared by clear or restart", async () => {
    const hydrated = handle("hydrated.eval", 1);
    const fake = createFakeApi();
    const { engine } = await createEngine({
      api: fake.api,
      database: createFakeDb([detailedRow(hydrated)]),
    });
    const sync = () =>
      engine.applyListing({
        listing: [hydrated],
        invalidated: [],
        deleted: [],
        persistListing: false,
      });

    expect(engine.listing()).toHaveLength(1);
    expect(engine.getStatus().lastSyncedAt).toBeUndefined();

    await sync();
    expect(engine.getStatus().lastSyncedAt).toBeTypeOf("number");

    engine.clearData();
    expect(engine.getStatus().lastSyncedAt).toBeUndefined();

    await sync();
    engine.stop();
    expect(engine.getStatus().lastSyncedAt).toBeUndefined();
  });
});

describe("FetchEngine.stop", () => {
  it("rejects pending waiters and drops queued work", async () => {
    const fake = createFakeApi({ gated: true });
    const { engine } = await createEngine(
      { api: fake.api },
      { concurrency: 1 }
    );

    const blocker = engine.ensure("blocker.eval", {
      depth: "detailed",
      priority: "background",
    });
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(1));
    const queued = engine.ensure("queued.eval", {
      depth: "detailed",
      priority: "background",
    });

    engine.stop();
    fake.releaseAll();

    await expect(blocker).rejects.toThrow("Fetch engine stopped");
    await expect(queued).rejects.toThrow("Fetch engine stopped");
    await tick();
    expect(fake.detailCalls.map((call) => call.file)).toEqual(["blocker.eval"]);
    expect(() =>
      engine.ensure("a.eval", { depth: "detailed", priority: "user" })
    ).toThrow("Fetch engine used before start()");
  });
});

describe("FetchEngine fetch-state (retrieval errors)", () => {
  it("records a background preview failure without writing a preview", async () => {
    const fake = createFakeApi({ failSummaryFor: ["bad.eval"] });
    const { engine, sinkCalls } = await createEngine({ api: fake.api });

    await engine.ensure("bad.eval", {
      depth: "previewed",
      priority: "background",
    });

    await vi.waitFor(() => {
      expect(engine.fetchState("bad.eval")).toMatchObject({
        preview_fetch_error: "summary failed: bad.eval",
        preview_attempts: 1,
      });
    });
    expect(sinkCalls.writePreviews.some((batch) => "bad.eval" in batch)).toBe(
      false
    );
  });

  it("a subsequent successful preview clears the recorded error", async () => {
    let failing = true;
    const fake = createFakeApi({
      failSummaryWhen: (file) => failing && file === "flaky.eval",
    });
    const { engine } = await createEngine({ api: fake.api });

    await engine.ensure("flaky.eval", {
      depth: "previewed",
      priority: "background",
    });
    await vi.waitFor(() => {
      expect(engine.fetchState("flaky.eval")?.preview_attempts).toBe(1);
    });

    failing = false;
    await engine.ensure("flaky.eval", {
      depth: "previewed",
      priority: "background",
    });

    await vi.waitFor(() => {
      expect(engine.fetchState("flaky.eval")).toMatchObject({
        preview_fetch_error: undefined,
        preview_attempts: 0,
      });
    });
  });

  it("a waitered details failure both rejects the caller and records the error", async () => {
    const fake = createFakeApi({ failFor: ["a.eval"] });
    const { engine } = await createEngine({ api: fake.api });

    await expect(
      engine.ensure("a.eval", { depth: "detailed", priority: "user" })
    ).rejects.toThrow("fetch failed: a.eval");

    expect(engine.fetchState("a.eval")).toMatchObject({
      details_fetch_error: "fetch failed: a.eval",
      details_attempts: 1,
    });
  });

  it("stops backfilling a file after kMaxFetchAttempts settled failures (row retains the error)", async () => {
    const target = handle("bad.eval");
    // Details fail too: a details success would land a derived preview and
    // clear the preview error per F4 (covered by its own test), which would
    // muddy this test's isolated assertion.
    const fake = createFakeApi({
      failSummaryFor: ["bad.eval"],
      failFor: ["bad.eval"],
    });
    const { engine } = await createEngine({
      api: fake.api,
      database: createFakeDb([listedRow(target)]),
    });

    for (let i = 0; i < 5; i++) {
      await engine.ensure("bad.eval", {
        depth: "previewed",
        priority: "background",
      });
      await vi.waitFor(() => {
        expect(engine.fetchState("bad.eval")?.preview_attempts).toBe(i + 1);
      });
    }

    fake.summaryCalls.length = 0;
    await engine.applyListing({
      listing: [target],
      invalidated: [],
      deleted: [],
      persistListing: true,
    });
    await tick();

    expect(fake.summaryCalls.flat()).not.toContain("bad.eval");
    expect(engine.fetchState("bad.eval")).toMatchObject({
      preview_fetch_error: "summary failed: bad.eval",
      preview_attempts: 5,
    });
  });

  it("clears a changed file's fetch error before its cached content is dropped", async () => {
    const fake = createFakeApi({ failFor: ["a.eval"] });
    const { sink } = createFakeSink();
    const seen: { engine?: FetchEngine; errorAtReset?: string } = {
      errorAtReset: "the change was not applied",
    };
    const { engine } = await createEngine({
      api: fake.api,
      sink: {
        ...sink,
        applyListing: (change) => {
          seen.errorAtReset =
            seen.engine?.fetchState("a.eval")?.details_fetch_error;
          return sink.applyListing(change);
        },
      },
    });
    seen.engine = engine;
    await expect(
      engine.ensure("a.eval", { depth: "detailed", priority: "user" })
    ).rejects.toThrow();
    expect(engine.fetchState("a.eval")?.details_fetch_error).toBeDefined();

    await engine.applyListing({
      listing: [handle("a.eval", 2)],
      invalidated: ["a.eval"],
      deleted: [],
      persistListing: true,
    });

    expect(seen.errorAtReset).toBeUndefined();
  });

  it("invalidation clears a log's fetch state so backfill retries from scratch", async () => {
    const target = handle("bad.eval");
    const fake = createFakeApi({ failFor: ["bad.eval"] });
    const { engine, sinkCalls } = await createEngine({
      api: fake.api,
      database: createFakeDb([listedRow(target)]),
    });

    for (let i = 0; i < 5; i++) {
      await expect(
        engine.ensure("bad.eval", { depth: "detailed", priority: "background" })
      ).rejects.toThrow();
    }
    expect(engine.fetchState("bad.eval")?.details_attempts).toBe(5);

    // A later backfill pass gives up on it.
    fake.detailCalls.length = 0;
    await engine.applyListing({
      listing: [target],
      invalidated: [],
      deleted: [],
      persistListing: true,
    });
    await tick();
    expect(fake.detailCalls.map((call) => call.file)).not.toContain("bad.eval");

    // The file changes on the server: invalidation clears its fetch state
    // (the row keeps its identity and drops back to listed depth).
    await engine.applyListing({
      listing: [target],
      invalidated: ["bad.eval"],
      deleted: [],
      persistListing: true,
    });
    expect(sinkCalls.reset).toContainEqual(["bad.eval"]);
    expect(engine.fetchState("bad.eval")).toBeUndefined();

    // Confirm the reset actually landed — a fresh failure records attempts
    // starting from 1, not 6.
    await expect(
      engine.ensure("bad.eval", { depth: "detailed", priority: "background" })
    ).rejects.toThrow();
    expect(engine.fetchState("bad.eval")?.details_attempts).toBe(1);
  });

  it("a new session forgets the last one's failures and retries", async () => {
    const fake = createFakeApi({ failFor: ["a.eval"] });
    const db = createFakeDb([listedRow(handle("a.eval"))]);
    const { sink } = createFakeSink(db);
    const engine = new FetchEngine({ flushDelayMs: 0, statsDelayMs: 0 });
    const deps = { api: fake.api, database: db, sink, logDir: "dir/logs" };
    await engine.start(deps);

    await expect(
      engine.ensure("a.eval", { depth: "detailed", priority: "user" })
    ).rejects.toThrow();
    expect(engine.fetchState("a.eval")).toMatchObject({
      details_fetch_error: "fetch failed: a.eval",
      details_attempts: 1,
    });

    engine.stop();
    await engine.start(deps);

    expect(engine.fetchState("a.eval")).toBeUndefined();
    await expect(
      engine.ensure("a.eval", { depth: "detailed", priority: "user" })
    ).rejects.toThrow();
    expect(engine.fetchState("a.eval")?.details_attempts).toBe(1);
  });
});

// F2: passive demand (ensure-presence, e.g. a sample-adjacent mount) must
// not force a background refresh of a cached log; active demand (the
// selection binding) must.
describe("FetchEngine passive vs active demand (F2)", () => {
  it("a passive fetch on a cache hit enqueues no refresh", async () => {
    const cached = detailedRow(handle("a.eval"));
    const fake = createFakeApi();
    const { engine, sinkCalls } = await createEngine({
      api: fake.api,
      database: createFakeDb([cached]),
    });

    const mergesAtStart = sinkCalls.mergeRows.length;
    await engine.ensure("a.eval", {
      depth: "detailed",
      priority: "user",
      demand: "passive",
    });

    expect(sinkCalls.mergeRows.length).toBe(mergesAtStart + 1);
    expect(sinkCalls.mergeRows[mergesAtStart]).toEqual({ "a.eval": cached });
    await tick();
    expect(fake.detailCalls).toEqual([]);
  });

  it("an active fetch on a cache hit refreshes in the background (default demand)", async () => {
    const fake = createFakeApi();
    const { engine } = await createEngine({
      api: fake.api,
      database: createFakeDb([detailedRow(handle("a.eval"))]),
    });

    await engine.ensure("a.eval", { depth: "detailed", priority: "user" });

    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(1));
  });

  it("a passive fetch that misses the cache still fetches (it needs the data)", async () => {
    const fake = createFakeApi();
    const { engine } = await createEngine({ api: fake.api });

    await engine.ensure("a.eval", {
      depth: "detailed",
      priority: "background",
      demand: "passive",
    });

    expect(fake.detailCalls.length).toBe(1);
  });
});

// F4: details success must also clear a stale PREVIEW fetch-state — the
// coalesced/derived preview (F1b) means the file has moved on even though
// its preview never itself re-succeeded.
describe("FetchEngine clears stale preview fetch-state on details success (F4)", () => {
  it("a details success clears a preview fetch-state that hit the gating cap", async () => {
    const target = handle("bad.eval");
    const fake = createFakeApi({ failSummaryFor: ["bad.eval"] });
    const { engine, sinkCalls } = await createEngine({
      api: fake.api,
      database: createFakeDb([listedRow(target)]),
    });

    for (let i = 0; i < 5; i++) {
      await engine.ensure("bad.eval", {
        depth: "previewed",
        priority: "background",
      });
      await vi.waitFor(() => {
        expect(engine.fetchState("bad.eval")?.preview_attempts).toBe(i + 1);
      });
    }

    // Details succeed (the fake api only fails preview summaries).
    await engine.ensure("bad.eval", { depth: "detailed", priority: "user" });

    expect(engine.fetchState("bad.eval")).toMatchObject({
      preview_fetch_error: undefined,
      preview_attempts: 0,
    });
    // F1b: the coalesced preview is derived from the details success, so the
    // file stops thrashing preview backfill.
    await vi.waitFor(() => {
      expect(sinkCalls.writePreviews.some((batch) => "bad.eval" in batch)).toBe(
        true
      );
    });
  });
});

// F5: a batch claimed before stop() must not pollute the session started by
// the following start() — recording, waiter interaction, and re-queueing all
// belong to the torn-down session's epoch.
describe("FetchEngine generation drops post-restart in-flight settles (F5)", () => {
  it("an in-flight fetch across stop()/start() settles into the void — nothing lands in the new session", async () => {
    const fakeA = createFakeApi({ gated: true });
    const dbA = createFakeDb([listedRow(handle("a.eval"))]);
    const { sink: sinkA } = createFakeSink(dbA);
    const engine = new FetchEngine({ flushDelayMs: 0, statsDelayMs: 0 });
    await engine.start({
      api: fakeA.api,
      database: dbA,
      sink: sinkA,
      logDir: "dir/logs",
    });

    const inFlight = engine.ensure("a.eval", {
      depth: "detailed",
      priority: "user",
    });
    await vi.waitFor(() => expect(fakeA.detailCalls.length).toBe(1));

    // Dir switch mid-flight: stop() rejects the old waiter; start() points
    // the engine at an entirely different session.
    engine.stop();
    const fakeB = createFakeApi();
    const dbB = createFakeDb([listedRow(handle("b.eval"))]);
    const { sink: sinkB, calls: callsB } = createFakeSink(dbB);
    await engine.start({
      api: fakeB.api,
      database: dbB,
      sink: sinkB,
      logDir: "dir/logs",
    });

    await expect(inFlight).rejects.toThrow("Fetch engine stopped");

    // The old batch's network call finally resolves, well after the switch.
    fakeA.releaseAll();
    await vi.waitFor(() =>
      expect(fakeA.api.get_log_details).toHaveResolvedTimes(1)
    );
    // Let the engine's post-settle continuations (which must all be
    // generation-discarded) run before asserting nothing landed.
    await tick();
    await tick();

    expect(engine.fetchState("a.eval")).toBeUndefined();
    expect(callsB.writeDetails.some((batch) => "a.eval" in batch)).toBe(false);
    expect(await dbB.readLogRow("a.eval")).toBeNull();
  });
});

// F8: overlapping details reads of the same log (a backfill read racing an
// invalidation's fresh re-read) had no ingest ordering — the two settles
// shared one claim-epoch key, so whichever settled second was spuriously
// dropped: a pre-change read settling first committed its stale snapshot AND
// discarded the fresh read's data.
describe("FetchEngine generation-stamped details ingest (F8)", () => {
  // Arrange the shared race setup: a gated backfill read of x.eval in
  // flight on slot 1. Read 1 (opened pre-change) sees the running
  // snapshot; read 2 (however it is opened) sees the finished run.
  const setupStaleRead = async () => {
    const target = handle("x.eval", 1);
    const fake = createFakeApi({
      gated: true,
      detailsFor: (file, nthCall) =>
        makeDetails(file, nthCall === 1 ? "started" : "success"),
    });
    const { engine, sinkCalls } = await createEngine(
      { api: fake.api, database: createFakeDb([listedRow(target)]) },
      { concurrency: 2 }
    );

    // Missing-details backfill read, gated in flight.
    await engine.applyListing({
      listing: [target],
      invalidated: [],
      deleted: [],
      persistListing: true,
    });
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(1));
    return { engine, fake, sinkCalls };
  };
  type F8Ctx = Awaited<ReturnType<typeof setupStaleRead>>;

  // The file changes on the server while the stale read is in flight — the
  // invalidation enqueues a fresh re-read, claimed on the second slot.
  const invalidateWithFreshRead = async ({ engine, fake }: F8Ctx) => {
    await engine.applyListing({
      listing: [handle("x.eval", 2)],
      invalidated: ["x.eval"],
      deleted: [],
      persistListing: true,
    });
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(2));
  };

  const writtenDetails = ({ sinkCalls }: F8Ctx) =>
    sinkCalls.writeDetails.reduce<Record<string, LogDetails>>(
      (acc, batch) => ({ ...acc, ...batch }),
      {}
    );

  it("a stale overlapping read settling before the fresh one does not win", async () => {
    const ctx = await setupStaleRead();
    await invalidateWithFreshRead(ctx);

    // The stale read settles FIRST, then the fresh one.
    ctx.fake.gates.shift()?.resolve();
    await tick();
    ctx.fake.gates.shift()?.resolve();

    // The fresh read's data must be what ends up written — not the stale
    // snapshot, and not nothing (the fresh settle must not be dropped).
    await vi.waitFor(() => {
      expect(writtenDetails(ctx)["x.eval"]).toEqual(
        makeDetails("x.eval", "success")
      );
    });
  });

  it("a stale overlapping read settling after the fresh one does not overwrite it", async () => {
    const ctx = await setupStaleRead();
    await invalidateWithFreshRead(ctx);

    // The fresh read settles FIRST this time; the stale one trails.
    const staleGate = ctx.fake.gates.shift();
    ctx.fake.gates.shift()?.resolve();
    await vi.waitFor(() => {
      expect(
        ctx.sinkCalls.writeDetails.some((batch) => "x.eval" in batch)
      ).toBe(true);
    });
    staleGate?.resolve();
    await tick();
    await tick();

    expect(writtenDetails(ctx)["x.eval"]).toEqual(
      makeDetails("x.eval", "success")
    );
  });

  it("a waitered fetch overlapped by an in-flight stale read resolves with the fresh read's data", async () => {
    const ctx = await setupStaleRead();

    // A user opens the log: a second read on the second slot, waitered.
    const waited = ctx.engine.ensure("x.eval", {
      depth: "detailed",
      priority: "user",
    });
    await vi.waitFor(() => expect(ctx.fake.detailCalls.length).toBe(2));

    // The stale backfill read settles first — it must neither resolve the
    // waiter with its snapshot nor strand it; the fresh read settles it.
    ctx.fake.gates.shift()?.resolve();
    await tick();
    ctx.fake.gates.shift()?.resolve();
    await waited;

    expect(writtenDetails(ctx)["x.eval"]).toEqual(
      makeDetails("x.eval", "success")
    );
  });
});

// F7: a throttled flush arriving while one was in flight used to return
// without rescheduling — background (unwaitered) results sat in the staging
// map indefinitely (observed live: fresh summaries read but never written).
describe("FetchEngine batched flush trailing coalesce (F7)", () => {
  it("a background details settle staged during an in-flight flush is still written", async () => {
    const fake = createFakeApi({ gated: true });
    const { sink, calls } = createFakeSink();
    const writeGate = deferred<void>();
    let firstWrite = true;
    const gatedSink: LogsContentSink = {
      ...sink,
      writeDetails: async (details) => {
        const wait = firstWrite ? writeGate.promise : Promise.resolve();
        firstWrite = false;
        await wait;
        return sink.writeDetails(details);
      },
    };
    const engine = new FetchEngine({
      flushDelayMs: 0,
      statsDelayMs: 0,
      concurrency: 1,
    });
    await engine.start({
      api: fake.api,
      database: null,
      sink: gatedSink,
      logDir: "dir/logs",
    });

    await engine.applyListing({
      listing: [handle("a.eval"), handle("b.eval")],
      invalidated: [],
      deleted: [],
      persistListing: true,
    });

    // a.eval settles (background) → its flush starts and blocks on the gate.
    await vi.waitFor(() => expect(fake.gates.length).toBe(1));
    fake.gates.shift()?.resolve();
    await vi.waitFor(() => expect(firstWrite).toBe(false));

    // b.eval settles while that flush is in flight — its own flush attempt
    // hits the in-flight guard.
    await vi.waitFor(() => expect(fake.gates.length).toBe(1));
    fake.gates.shift()?.resolve();
    await tick();
    await tick();

    writeGate.resolve();

    await vi.waitFor(() => {
      const written = calls.writeDetails.reduce<Record<string, LogDetails>>(
        (acc, batch) => ({ ...acc, ...batch }),
        {}
      );
      expect(written["b.eval"]).toEqual(makeDetails("b.eval"));
    });
  });

  it("a background preview settle staged during an in-flight flush is still written", async () => {
    const fake = createFakeApi();
    const { sink, calls } = createFakeSink();
    const writeGate = deferred<void>();
    let firstWrite = true;
    const gatedSink: LogsContentSink = {
      ...sink,
      writePreviews: async (previews) => {
        const wait = firstWrite ? writeGate.promise : Promise.resolve();
        firstWrite = false;
        await wait;
        return sink.writePreviews(previews);
      },
    };
    const engine = new FetchEngine({
      flushDelayMs: 0,
      statsDelayMs: 0,
      concurrency: 1,
    });
    await engine.start({
      api: fake.api,
      database: null,
      sink: gatedSink,
      logDir: "dir/logs",
    });

    // a.eval's preview settles → its flush starts and blocks on the gate.
    await engine.ensure("a.eval", {
      depth: "previewed",
      priority: "background",
    });
    await vi.waitFor(() => expect(firstWrite).toBe(false));

    // b.eval's preview settles while that flush is in flight.
    await engine.ensure("b.eval", {
      depth: "previewed",
      priority: "background",
    });
    await vi.waitFor(() => expect(fake.summaryCalls.length).toBe(2));
    await tick();
    await tick();

    writeGate.resolve();

    await vi.waitFor(() => {
      const written = calls.writePreviews.reduce<Record<string, LogPreview>>(
        (acc, batch) => ({ ...acc, ...batch }),
        {}
      );
      expect(written["b.eval"]).toEqual(makePreview("b.eval"));
    });
  });
});

// F6: the dedupe-join branch used to ignore opts entirely — a `fresh: true`
// join was silently dropped instead of re-arming for the next fetch.
describe("FetchEngine opts.fresh on dedupe-join (F6)", () => {
  it("a fresh fetch joining an in-flight fetch does not throw and shares the settle", async () => {
    const fake = createFakeApi({ gated: true });
    const { engine } = await createEngine({ api: fake.api });

    const first = engine.ensure("a.eval", {
      depth: "detailed",
      priority: "user",
    });
    await vi.waitFor(() => expect(fake.detailCalls.length).toBe(1));
    // The in-flight attempt already consumed its own fresh flag at read
    // time, so this can't retroactively change ITS cached param — it must
    // re-arm `_freshDetails` for the NEXT fetch instead of being dropped.
    const second = engine.ensure("a.eval", {
      depth: "detailed",
      priority: "user",
      fresh: true,
    });

    fake.releaseAll();
    await Promise.all([first, second]);

    expect(fake.detailCalls.length).toBe(1);
  });
});

describe("FetchEngine records details that fetch but fail ingestion", () => {
  it("caps the attempts of a background details payload the sink rejects", async () => {
    const fake = createFakeApi();
    const { sink } = createFakeSink();
    const rejectingSink: LogsContentSink = {
      ...sink,
      writeDetails: async (details) => {
        await sink.writeDetails(details);
        const failures: Record<string, Error> = {};
        if ("bad.eval" in details) {
          failures["bad.eval"] = new Error("derive failed");
        }
        return failures;
      },
    };
    const { engine } = await createEngine({
      api: fake.api,
      sink: rejectingSink,
    });

    await engine.applyListing({
      listing: [handle("bad.eval"), handle("good.eval")],
      invalidated: [],
      deleted: [],
      persistListing: true,
    });

    // What a mounted `useLogHeader` does: read the error when told to.
    let reported: string | undefined;
    engine.subscribeStatus(() => {
      reported = engine.fetchState("bad.eval")?.details_fetch_error;
    });

    await vi.waitFor(() => {
      expect(engine.fetchState("bad.eval")).toMatchObject({
        details_fetch_error: "derive failed",
        details_attempts: 5,
      });
    });
    expect(reported).toBe("derive failed");
    expect(engine.fetchState("good.eval")?.details_fetch_error).toBeUndefined();
  });

  it("drops an ingest failure from before the file changed", async () => {
    const fake = createFakeApi();
    const { sink } = createFakeSink();
    const ingest = deferred<Record<string, Error>>();
    let ingesting = false;
    const { engine } = await createEngine({
      api: fake.api,
      sink: {
        ...sink,
        writeDetails: (details) => {
          ingesting = true;
          return sink.writeDetails(details).then(() => ingest.promise);
        },
        // The old file's ingestion fails while its content is being reset.
        applyListing: async (change) => {
          if (change.invalidated.includes("a.eval")) {
            ingest.resolve({ "a.eval": new Error("derive failed") });
            await tick();
          }
          return sink.applyListing(change);
        },
      },
    });
    await engine.applyListing({
      listing: [handle("a.eval")],
      invalidated: [],
      deleted: [],
      persistListing: true,
    });
    await vi.waitFor(() => expect(ingesting).toBe(true));

    await engine.applyListing({
      listing: [handle("a.eval", 2)],
      invalidated: ["a.eval"],
      deleted: [],
      persistListing: true,
    });

    expect(engine.fetchState("a.eval")).toBeUndefined();
  });

  it("drops an ingest failure for a file that was deleted meanwhile", async () => {
    const fake = createFakeApi();
    const { sink } = createFakeSink();
    const ingest = deferred<Record<string, Error>>();
    let ingesting = false;
    const { engine } = await createEngine({
      api: fake.api,
      sink: {
        ...sink,
        writeDetails: (details) => {
          ingesting = true;
          return sink.writeDetails(details).then(() => ingest.promise);
        },
        applyListing: async (change) => {
          if (change.deleted.includes("a.eval")) {
            ingest.resolve({ "a.eval": new Error("derive failed") });
            await tick();
          }
          return sink.applyListing(change);
        },
      },
    });
    await engine.applyListing({
      listing: [handle("a.eval")],
      invalidated: [],
      deleted: [],
      persistListing: true,
    });
    await vi.waitFor(() => expect(ingesting).toBe(true));

    await engine.applyListing({
      listing: [],
      invalidated: [],
      deleted: ["a.eval"],
      persistListing: true,
    });

    // Only the deletion is on record, not the old file's failure.
    expect(engine.fetchState("a.eval")?.details_fetch_error).toBe(
      "Log file deleted: a.eval"
    );
  });

  it("drops an ingest failure that resolves after a newer read of the log was claimed", async () => {
    const fake = createFakeApi();
    const { sink } = createFakeSink();
    const writeGate = deferred<void>();
    let firstWrite = true;
    const gatedSink: LogsContentSink = {
      ...sink,
      writeDetails: async (details) => {
        const stale = firstWrite;
        firstWrite = false;
        await sink.writeDetails(details);
        if (!stale) {
          return {};
        }
        await writeGate.promise;
        const failures: Record<string, Error> = {};
        failures["a.eval"] = new Error("derive failed");
        return failures;
      },
    };
    const { engine } = await createEngine({ api: fake.api, sink: gatedSink });

    await engine.applyListing({
      listing: [handle("a.eval")],
      invalidated: [],
      deleted: [],
      persistListing: true,
    });
    await vi.waitFor(() => expect(firstWrite).toBe(false));

    // The file changed and a fresh read landed while the old flush was
    // still ingesting.
    await engine.applyListing({
      listing: [handle("a.eval", 2)],
      invalidated: ["a.eval"],
      deleted: [],
      persistListing: true,
    });
    await engine.ensure("a.eval", { depth: "detailed", priority: "user" });
    writeGate.resolve();
    await tick();
    await tick();

    expect(engine.fetchState("a.eval")?.details_fetch_error).toBeUndefined();
  });

  it("rejects the waiter and keeps the worker alive when the preview can't be derived", async () => {
    const fake = createFakeApi({
      detailsFor: (file) =>
        file === "bad.eval"
          ? Object.defineProperty(makeDetails(file), "status", {
              get: () => {
                throw new Error("malformed header");
              },
            })
          : makeDetails(file),
    });
    const { engine, sinkCalls } = await createEngine({ api: fake.api });

    await expect(
      engine.ensure("bad.eval", { depth: "detailed", priority: "user" })
    ).rejects.toThrow("malformed header");
    expect(engine.fetchState("bad.eval")).toMatchObject({
      details_fetch_error: "malformed header",
      details_attempts: 5,
    });

    await engine.ensure("good.eval", { depth: "detailed", priority: "user" });
    expect(sinkCalls.writeDetails).toContainEqual({
      "good.eval": makeDetails("good.eval"),
    });
  });
});

describe("FetchEngine backfill over the real database", () => {
  const engine = new FetchEngine({ statsDelayMs: 0 });
  let dbHandle: OpenDatabase | undefined;

  afterEach(async () => {
    engine.stop();
    dbHandle?.close();
    queryClient.clear();
    await Dexie.delete(DB_NAME);
  });

  it("leaves every backfilled row detailed, so the next sync fetches nothing", async () => {
    const logDir = "file:///logs";
    const listing = Array.from({ length: 60 }, (_, i) =>
      handle(`${logDir}/f${i}.eval`, 1)
    );
    const names = listing.map((h) => h.name);
    const db = await OpenDatabase.open();
    dbHandle = db;
    const fake = createFakeApi();
    await engine.start({
      api: fake.api,
      database: db,
      sink: createLogsContentSink(db, logDir),
      logDir,
    });

    // A cold dir: every file is new, so the listing invalidates all of them.
    await engine.applyListing({
      listing,
      invalidated: names,
      deleted: [],
      persistListing: true,
    });
    await vi.waitFor(() => {
      expect(fake.detailCalls).toHaveLength(60);
      expect(engine.getStatus().syncing).toBe(false);
    });
    await vi.waitFor(async () => {
      const rows = await db.readLogRows(names);
      expect(names.filter((name) => rows[name]?.header === undefined)).toEqual(
        []
      );
    });

    await engine.applyListing({
      listing,
      invalidated: [],
      deleted: [],
      persistListing: true,
    });
    await vi.waitFor(() => expect(engine.getStatus().syncing).toBe(false));
    expect(fake.detailCalls).toHaveLength(60);
  });
});
