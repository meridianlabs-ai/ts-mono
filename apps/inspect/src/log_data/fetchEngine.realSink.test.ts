import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { LogHandle } from "@tsmono/inspect-common";
import { testEvalSpec } from "@tsmono/inspect-common/testing";

import { ClientAPI } from "../client/api/types";
import { DB_NAME } from "../client/database/schema";
import { OpenDatabase } from "../client/database/service";
import { queryClient } from "../state/queryClient";

import { FetchEngine } from "./fetchEngine";
import { syncListing } from "./listingSync";
import { createLogsContentSink, getLogRows, writeDetails } from "./logsContent";
import { testClientAPI, testLogDetails, testLogPreview } from "./testFixtures";

const details = (name: string) =>
  testLogDetails({ status: "success", eval: testEvalSpec({ eval_id: name }) });

// The view server's protocol (inspect_ai `get_log_files`): the whole dir
// when the client's count differs, else only files newer than its mtime.
const listingServer = (initial: LogHandle[]) => {
  const dir = { files: initial };
  const get_logs = vi.fn<ClientAPI["get_logs"]>((mtime, count) =>
    Promise.resolve(
      dir.files.length !== count
        ? { response_type: "full", files: dir.files }
        : {
            response_type: "incremental",
            files: dir.files.filter((file) => (file.mtime ?? Infinity) > mtime),
          }
    )
  );
  const api = testClientAPI({
    get_logs,
    get_log_summaries_settled: (files) =>
      Promise.resolve(files.map(() => ({ ok: true, value: testLogPreview() }))),
    get_log_details: (file) => Promise.resolve(details(file)),
  });
  return { dir, api, get_logs };
};

let db: OpenDatabase;
let engine: FetchEngine;

beforeEach(async () => {
  db = await OpenDatabase.open();
  engine = new FetchEngine({ flushDelayMs: 0, statsDelayMs: 0 });
});

afterEach(async () => {
  engine.stop();
  queryClient.clear();
  db.close();
  await Dexie.delete(DB_NAME);
});

describe("FetchEngine against the real sink", () => {
  test("a cache hit on one log does not drop the rest of the listing", async () => {
    const logDir = "/logs";
    const fileA = "/logs/a.eval";
    const fileB = "/logs/b.eval";
    await writeDetails(db, logDir, {
      [fileA]: details(fileA),
      [fileB]: details(fileB),
    });
    queryClient.clear();

    await engine.start({
      api: testClientAPI({
        get_log_details: () => Promise.resolve(details(fileA)),
      }),
      database: db,
      sink: createLogsContentSink(db, logDir),
      logDir,
    });

    expect(getLogRows(logDir).map((row) => row.name)).toEqual([fileA, fileB]);

    // A completed header is already persisted, so this resolves through the
    // cache-hit path rather than waiting for the background details refresh.
    await engine.ensure(fileA, { depth: "detailed", priority: "user" });

    expect(getLogRows(logDir).map((row) => row.name)).toEqual([fileA, fileB]);
  });

  test("a log moved while the viewer was closed is reconciled by the next session's first sync", async () => {
    const logDir = "/logs";
    // A listing names each task from the file name; the header's task
    // replaces it once the log's content lands.
    const kept = { name: "/logs/a.eval", mtime: 10, task: "from-file-name" };
    const { dir, api, get_logs } = listingServer([
      kept,
      { name: "/logs/b.eval", mtime: 20 },
    ]);
    const session = () =>
      engine.start({
        api,
        database: db,
        sink: createLogsContentSink(db, logDir),
        logDir,
      });

    await session();
    await syncListing(api, engine);
    const headerTask = details(kept.name).eval.task;
    await vi.waitFor(async () =>
      expect((await db.readLogRow(kept.name))?.task).toBe(headerTask)
    );
    engine.stop();
    queryClient.clear();

    // `mv` keeps the mtime, so neither the count nor the newest mtime moves.
    dir.files = [kept, { name: "/logs/archive/b.eval", mtime: 20 }];

    await session();
    await syncListing(api, engine);

    const expected = ["/logs/a.eval", "/logs/archive/b.eval"];
    expect(
      getLogRows(logDir)
        .map((row) => row.name)
        .sort()
    ).toEqual(expected);
    const stored = await db.readLogs({ prefix: logDir });
    expect(stored?.map((row) => row.name).sort()).toEqual(expected);
    // The unchanged log keeps what its header said.
    expect((await db.readLogRow(kept.name))?.task).toBe(headerTask);

    // Only the first sync asks for everything.
    await syncListing(api, engine);
    expect(get_logs).toHaveBeenLastCalledWith(20, 2);
  });

  test("a sync that replaces a file changes the stored rows in one commit", async () => {
    const logDir = "/logs";
    const kept = { name: "/logs/a.eval", mtime: 10 };
    const { dir, api } = listingServer([
      kept,
      { name: "/logs/b.eval", mtime: 20 },
    ]);
    const session = () =>
      engine.start({
        api,
        database: db,
        sink: createLogsContentSink(db, logDir),
        logDir,
      });
    await session();
    await syncListing(api, engine);
    engine.stop();
    queryClient.clear();
    // A full listing, as a new session's first sync gets: one gone, one new.
    dir.files = [kept, { name: "/logs/c.eval", mtime: 30 }];
    await session();
    const reads: Promise<number>[] = [];
    const stop = db.onLogRowsChanged(() => {
      reads.push(
        db.readLogs({ prefix: logDir }).then((rows) => rows?.length ?? -1)
      );
    });

    await syncListing(api, engine);
    await db.readLogRow(kept.name);
    stop();
    const rowCommits = await Promise.all(reads);

    // Never the one log left by the delete alone.
    expect(rowCommits[0]).toBe(2);
    expect(rowCommits).not.toContain(1);
  });

  test("details read before a file was rewritten reach neither the cache nor the database", async () => {
    const logDir = "/logs";
    const name = "/logs/a.eval";
    const dir = { mtime: 10 };
    const reads: { finish: () => void }[] = [];
    const api = testClientAPI({
      get_logs: () =>
        Promise.resolve({
          response_type: "full",
          files: [{ name, mtime: dir.mtime }],
        }),
      get_log_summaries_settled: (files) =>
        Promise.resolve(
          files.map(() => ({ ok: true, value: testLogPreview() }))
        ),
      // Each read answers with the content that was there when it began.
      get_log_details: () => {
        const content = details(`${name}@${dir.mtime}`);
        return new Promise((resolve) =>
          reads.push({ finish: () => resolve(content) })
        );
      },
    });
    const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
    // The first read answers after the rewrite's reset has committed, while
    // the sync is still reading the rows back.
    const readLogs = db.readLogs.bind(db);
    vi.spyOn(db, "readLogs").mockImplementation(async (scope) => {
      if (dir.mtime === 20) {
        reads[0]?.finish();
        await pause();
      }
      return readLogs(scope);
    });
    await engine.start({
      api,
      database: db,
      sink: createLogsContentSink(db, logDir),
      logDir,
    });
    await syncListing(api, engine);
    await vi.waitFor(() => expect(reads).toHaveLength(1));

    dir.mtime = 20;
    await syncListing(api, engine);
    await vi.waitFor(() => expect(reads).toHaveLength(2));
    await pause();
    expect((await db.readLogRow(name))?.header).toBeUndefined();
    expect(getLogRows(logDir)[0]?.header).toBeUndefined();

    reads[1]?.finish();
    await vi.waitFor(async () =>
      expect((await db.readLogRow(name))?.header?.eval.eval_id).toBe(
        `${name}@20`
      )
    );
    expect(getLogRows(logDir)[0]?.header?.eval.eval_id).toBe(`${name}@20`);
  });

  test("a file added mid-session leaves the other logs' header task alone", async () => {
    const logDir = "/logs";
    const kept = { name: "/logs/a.eval", mtime: 10, task: "from-file-name" };
    const { dir, api } = listingServer([kept]);
    await engine.start({
      api,
      database: db,
      sink: createLogsContentSink(db, logDir),
      logDir,
    });
    await syncListing(api, engine);
    const headerTask = details(kept.name).eval.task;
    await vi.waitFor(async () =>
      expect((await db.readLogRow(kept.name))?.task).toBe(headerTask)
    );

    // The count changes, so the server answers with the whole listing.
    dir.files = [kept, { name: "/logs/b.eval", mtime: 20 }];
    await syncListing(api, engine);

    expect((await db.readLogRow(kept.name))?.task).toBe(headerTask);
    expect(getLogRows(logDir).find((row) => row.name === kept.name)?.task).toBe(
      headerTask
    );
  });

  test("an older details read that settles last does not replace a newer one", async () => {
    const logDir = "/logs";
    const file = "/logs/a.eval";
    const reads: ((task: string) => void)[] = [];
    // Held, so the log stays at listed depth and every sync backfills its
    // details again.
    let releasePreviews = () => {};
    const previews = new Promise<void>((resolve) => {
      releasePreviews = resolve;
    });
    const api = testClientAPI({
      get_logs: (_mtime, count) =>
        Promise.resolve(
          count === 1
            ? { response_type: "incremental", files: [] }
            : { response_type: "full", files: [{ name: file, mtime: 10 }] }
        ),
      get_log_summaries_settled: (files) =>
        previews.then(() =>
          files.map(() => ({ ok: true, value: testLogPreview() }))
        ),
      get_log_details: () =>
        new Promise((resolve) =>
          reads.push((task) =>
            resolve(
              testLogDetails({
                status: "success",
                eval: testEvalSpec({ task }),
              })
            )
          )
        ),
    });
    const sink = createLogsContentSink(db, logDir);
    const written: string[] = [];
    const writes: Promise<unknown>[] = [];
    await engine.start({
      api,
      database: db,
      sink: {
        ...sink,
        writeDetails: (payloads) => {
          written.push(...Object.values(payloads).map((d) => d.eval.task));
          const write = sink.writeDetails(payloads);
          writes.push(write);
          return write;
        },
      },
      logDir,
    });

    await syncListing(api, engine);
    await vi.waitFor(() => expect(reads).toHaveLength(1));
    await syncListing(api, engine);
    await vi.waitFor(() => expect(reads).toHaveLength(2));

    reads[1]?.("newer");
    await vi.waitFor(() => expect(written).toEqual(["newer"]));
    reads[0]?.("older");
    releasePreviews();
    // Idle means every read's completion has been handled; then drain the
    // writes those completions started, including any that queued behind one.
    await vi.waitFor(() => expect(engine.getStatus().syncing).toBe(false));
    for (let drained = -1; drained < writes.length;) {
      drained = writes.length;
      await Promise.all(writes);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    expect(written).toEqual(["newer"]);
    expect((await db.readLogRow(file))?.header?.eval.task).toBe("newer");
  });
});
