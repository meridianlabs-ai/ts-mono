import { strToU8, zipSync } from "fflate";
import { describe, expect, test, vi } from "vitest";

import {
  testAssistantMessage,
  testEvalLog,
  testEvalPlan,
  testEvalSample,
  testEvalSpec,
} from "@tsmono/inspect-common/testing";
import { EvalSample } from "@tsmono/inspect-common/types";

import { DirectFetchError } from "../remote/remotePendingSampleData";

import { clientApi } from "./client-api";
import { testLogPreview } from "./testClientApi";
import {
  EditLogResult,
  LogContents,
  LogDetails,
  LogPreview,
  LogViewAPI,
  SampleData,
  SampleDataResponse,
} from "./types";

const emptySampleData: SampleData = {
  events: [],
  attachments: [],
  message_pool: [],
  call_pool: [],
};

const okResponse = (has_more = false): SampleDataResponse => ({
  status: "OK",
  sampleData: emptySampleData,
  has_more,
});

/**
 * A real in-memory .eval (header, empty summaries, and any `samples`) served
 * through the byte-range api, the way a view server serves one. Each open of
 * the zip stats the file first, so `get_log_info` calls count opens; its etag
 * (changed with `setEtag`, as another writer would) is what the client
 * lifts onto `LogDetails.etag`. `rewrite` replaces the file's bytes in place.
 */
const evalLogApi = (
  status: LogDetails["status"] = "success",
  etag?: string
) => {
  const zip = (samples: EvalSample[]) =>
    zipSync({
      "header.json": strToU8(
        JSON.stringify({
          version: 2,
          status,
          eval: testEvalSpec(),
          plan: testEvalPlan(),
        })
      ),
      "summaries.json": strToU8("[]"),
      ...Object.fromEntries(
        samples.map((sample) => [
          `samples/${sample.id}_epoch_${sample.epoch}.json`,
          strToU8(JSON.stringify(sample)),
        ])
      ),
    });
  let bytes = zip([]);
  let currentEtag = etag;
  const get_log_info = vi.fn<LogViewAPI["get_log_info"]>(() =>
    Promise.resolve({ size: bytes.length, etag: currentEtag })
  );
  const api: Pick<LogViewAPI, "get_log_info" | "get_log_bytes"> = {
    get_log_info,
    get_log_bytes: (_file, start, end) =>
      Promise.resolve(bytes.slice(start, end + 1)),
  };
  return {
    api,
    opens: get_log_info,
    setEtag: (next: string) => {
      currentEtag = next;
    },
    rewrite: (samples: EvalSample[]) => {
      bytes = zip(samples);
    },
  };
};

const baseApi = (): LogViewAPI => ({
  client_events: vi.fn().mockResolvedValue([]),
  get_eval_set: vi.fn().mockResolvedValue(undefined),
  get_flow: vi.fn().mockResolvedValue(undefined),
  get_logs: vi.fn().mockResolvedValue({ files: [], response_type: "full" }),
  get_log_contents: vi.fn(),
  get_log_info: vi.fn(),
  get_log_bytes: vi.fn(),
  get_log_summaries: vi.fn().mockResolvedValue([]),
  log_message: vi.fn(),
  download_file: vi.fn(),
  open_log_file: vi.fn(),
  get_app_config: vi
    .fn()
    .mockResolvedValue({ inspect_version: "test", scout_version: null }),
});

describe("concurrent JSON log reads", () => {
  const contents = (task: string): LogContents => {
    const parsed = testEvalLog({
      eval: testEvalSpec({ task }),
      samples: [
        testEvalSample({
          id: 1,
          epoch: 1,
          messages: [testAssistantMessage({ content: task })],
        }),
      ],
    });
    return { raw: JSON.stringify(parsed), parsed };
  };

  test.each(["red", "blue"])(
    "keeps logs isolated when %s finishes first",
    async (first) => {
      const red = Promise.withResolvers<LogContents>();
      const blue = Promise.withResolvers<LogContents>();
      const fetch = vi.fn((file: string) =>
        file === "red.json" ? red.promise : blue.promise
      );
      const client = clientApi({ ...baseApi(), get_log_contents: fetch });
      const redDetail = client.get_log_details("red.json");
      const blueDetail = client.get_log_details("blue.json");
      const blueSample = client.get_log_sample("blue.json", 1, 1);
      if (first === "red") {
        red.resolve(contents("red"));
        await redDetail;
        blue.resolve(contents("blue"));
      } else {
        blue.resolve(contents("blue"));
        // Flush resolution without waiting on a possibly misrouted client read.
        await blue.promise;
        red.resolve(contents("red"));
      }
      const [a, b, sample] = await Promise.all([
        redDetail,
        blueDetail,
        blueSample,
      ]);
      expect(a.eval.task).toBe("red");
      expect(b.eval.task).toBe("blue");
      expect(sample?.messages[0]?.content).toBe("blue");
      expect(fetch.mock.calls.map(([file]) => file)).toEqual([
        "red.json",
        "blue.json",
      ]);
    }
  );

  test("a failing log does not fail another log and can be retried", async () => {
    const red = Promise.withResolvers<LogContents>();
    const blue = Promise.withResolvers<LogContents>();
    let attempts = 0;
    const client = clientApi({
      ...baseApi(),
      get_log_contents: (file) => {
        if (file === "blue.json") return blue.promise;
        return ++attempts === 1
          ? red.promise
          : Promise.resolve(contents("red"));
      },
    });
    const reads = Promise.allSettled([
      client.get_log_details("red.json"),
      client.get_log_details("blue.json"),
    ]);
    red.reject(new Error("red failed"));
    blue.resolve(contents("blue"));
    const results = await reads;
    expect(results[0].status).toBe("rejected");
    expect(results[1]).toMatchObject({
      status: "fulfilled",
      value: { eval: { task: "blue" } },
    });
    expect((await client.get_log_details("red.json")).eval.task).toBe("red");
  });
});

describe("clientApi.get_log_sample_data path selection", () => {
  test("pins to direct on the first call when the probe succeeds", async () => {
    const direct = vi.fn().mockResolvedValue(okResponse(true));
    const proxy = vi.fn().mockResolvedValue(okResponse());
    const api: LogViewAPI = {
      ...baseApi(),
      eval_log_sample_data: proxy,
      eval_log_sample_data_direct: direct,
    };
    const client = clientApi(api);

    const first = await client.get_log_sample_data!("log.eval", "s1", 0);
    const second = await client.get_log_sample_data!("log.eval", "s1", 0);

    expect(first?.has_more).toBe(true);
    expect(second?.has_more).toBe(true);
    expect(direct).toHaveBeenCalledTimes(2);
    expect(proxy).not.toHaveBeenCalled();
  });

  test("pins to proxy when the probe returns undefined and never probes again", async () => {
    const direct = vi.fn().mockResolvedValue(undefined);
    const proxy = vi.fn().mockResolvedValue(okResponse());
    const api: LogViewAPI = {
      ...baseApi(),
      eval_log_sample_data: proxy,
      eval_log_sample_data_direct: direct,
    };
    const client = clientApi(api);

    await client.get_log_sample_data!("log.eval", "s1", 0);
    await client.get_log_sample_data!("log.eval", "s1", 0);

    expect(direct).toHaveBeenCalledTimes(1);
    expect(proxy).toHaveBeenCalledTimes(2);
  });

  test("uses proxy when the API doesn't expose the direct method", async () => {
    const proxy = vi.fn().mockResolvedValue(okResponse());
    const api: LogViewAPI = {
      ...baseApi(),
      eval_log_sample_data: proxy,
    };
    const client = clientApi(api);

    await client.get_log_sample_data!("log.eval", "s1", 0);

    expect(proxy).toHaveBeenCalledTimes(1);
  });

  test("falls back to proxy when the direct probe can't fetch segments (CORS)", async () => {
    const direct = vi
      .fn()
      .mockRejectedValue(new DirectFetchError("Failed to fetch segment"));
    const proxy = vi.fn().mockResolvedValue(okResponse());
    const api: LogViewAPI = {
      ...baseApi(),
      eval_log_sample_data: proxy,
      eval_log_sample_data_direct: direct,
    };
    const client = clientApi(api);

    const first = await client.get_log_sample_data!("log.eval", "s1", 0);
    const second = await client.get_log_sample_data!("log.eval", "s1", 0);

    expect(first?.status).toBe("OK");
    expect(second?.status).toBe("OK");
    // Probed direct once, then pinned proxy for this log.
    expect(direct).toHaveBeenCalledTimes(1);
    expect(proxy).toHaveBeenCalledTimes(2);
  });

  test("real errors from the direct probe bubble up and don't pin a path", async () => {
    const direct = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(okResponse());
    const proxy = vi.fn().mockResolvedValue(okResponse());
    const api: LogViewAPI = {
      ...baseApi(),
      eval_log_sample_data: proxy,
      eval_log_sample_data_direct: direct,
    };
    const client = clientApi(api);

    await expect(
      client.get_log_sample_data!("log.eval", "s1", 0)
    ).rejects.toThrow("network");

    // Next call retries the probe (no path was pinned).
    await client.get_log_sample_data!("log.eval", "s1", 0);
    expect(direct).toHaveBeenCalledTimes(2);
    expect(proxy).not.toHaveBeenCalled();
  });

  test("pins per-log_file independently", async () => {
    const direct = vi
      .fn()
      .mockResolvedValueOnce(okResponse()) // log A: probe ok
      .mockResolvedValueOnce(undefined) // log B: not supported
      .mockResolvedValueOnce(okResponse()); // log A: follow-up
    const proxy = vi.fn().mockResolvedValue(okResponse());
    const api: LogViewAPI = {
      ...baseApi(),
      eval_log_sample_data: proxy,
      eval_log_sample_data_direct: direct,
    };
    const client = clientApi(api);

    await client.get_log_sample_data!("a.eval", "s1", 0);
    await client.get_log_sample_data!("b.eval", "s1", 0);
    await client.get_log_sample_data!("a.eval", "s1", 0);
    await client.get_log_sample_data!("b.eval", "s1", 0);

    expect(direct).toHaveBeenCalledTimes(3); // a-probe, b-probe, a-followup
    expect(proxy).toHaveBeenCalledTimes(2); // b-first (after probe), b-followup
  });
});

describe("clientApi.edit_log cache invalidation", () => {
  // The user-facing concern: after a successful edit, the next read on the
  // SAME log must return fresh data. For .eval files (the common case)
  // this requires invalidating `loadedEvalFile`, the parsed-zip cache
  // sitting between `get_log_details` and the underlying log fetcher.
  // Without that, refreshLog() returns a stale RemoteLogFile and the UI
  // shows the pre-edit tags. The JSON path uses no cache in
  // get_log_details, so we don't exercise it here.

  const okEdit: EditLogResult = { log: testEvalLog() };
  const okUpdate = {
    edits: [],
    provenance: {
      author: "a",
      metadata: {} satisfies Record<string, never>,
      timestamp: "2026-01-01T00:00:00Z",
    },
  };

  test("subsequent reads on the same .eval file re-open after an edit", async () => {
    const { api: evalApi, opens } = evalLogApi();

    const edit_log = vi
      .fn<NonNullable<LogViewAPI["edit_log"]>>()
      .mockResolvedValue(okEdit);
    const client = clientApi({ ...baseApi(), ...evalApi, edit_log });

    await client.get_log_details("log.eval", true);
    await client.get_log_details("log.eval", true);
    // Sanity: second read was a cache hit.
    expect(opens).toHaveBeenCalledTimes(1);

    await client.edit_log!("log.eval", okUpdate);

    await client.get_log_details("log.eval", true);
    // Edit invalidated the cache → next read re-opened the zip and would
    // pick up the new header bytes from disk.
    expect(opens).toHaveBeenCalledTimes(2);
  });

  test("an edit on a different log preserves the cached one", async () => {
    const { api: evalApi, opens } = evalLogApi();

    const edit_log = vi
      .fn<NonNullable<LogViewAPI["edit_log"]>>()
      .mockResolvedValue(okEdit);
    const client = clientApi({ ...baseApi(), ...evalApi, edit_log });

    await client.get_log_details("a.eval", true);
    // Edit a different file — `a.eval`'s cache should survive.
    await client.edit_log!("b.eval", okUpdate);
    await client.get_log_details("a.eval", true);

    expect(opens).toHaveBeenCalledTimes(1);
  });

  test("a failed edit does not invalidate the cache", async () => {
    // Cache is dropped only after the underlying call resolves; a
    // rejection propagates without disturbing the cached reader. This
    // matters so a 412 conflict doesn't trigger an unnecessary refetch.
    const { api: evalApi, opens } = evalLogApi();

    const edit_log = vi
      .fn<NonNullable<LogViewAPI["edit_log"]>>()
      .mockRejectedValue(new Error("412 Precondition Failed"));
    const client = clientApi({ ...baseApi(), ...evalApi, edit_log });

    await client.get_log_details("log.eval", true);
    await expect(client.edit_log!("log.eval", okUpdate)).rejects.toThrow("412");
    await client.get_log_details("log.eval", true);

    expect(opens).toHaveBeenCalledTimes(1);
  });
});

describe("clientApi.get_log_details running-log caching", () => {
  // A memoized RemoteLogFile is a snapshot of the zip's central directory
  // at open time — it can never see samples flushed after the open. For a
  // RUNNING log the zip is still being appended, so re-serving the snapshot
  // for cached reads leaves live views permanently stale (any consumer that
  // reads without an explicit cached=false lands on it).

  test("a running log is not re-served from the memoized remote file", async () => {
    const { api: evalApi, opens } = evalLogApi("started");
    const client = clientApi({ ...baseApi(), ...evalApi });

    await client.get_log_details("log.eval", true);
    await client.get_log_details("log.eval", true);

    // Each read re-opened the zip — a fresh central directory that sees
    // newly flushed samples.
    expect(opens).toHaveBeenCalledTimes(2);
  });

  test("a completed log stays memoized across cached reads", async () => {
    const { api: evalApi, opens } = evalLogApi("success");
    const client = clientApi({ ...baseApi(), ...evalApi });

    await client.get_log_details("log.eval", true);
    await client.get_log_details("log.eval", true);

    expect(opens).toHaveBeenCalledTimes(1);
  });
});

describe("clientApi.get_log_sample for a sample missing from the zip", () => {
  test("re-opens the zip uncached, and reads a sample still missing as undefined", async () => {
    const log = evalLogApi();
    log.rewrite([testEvalSample({ id: 1, epoch: 1 })]);
    const client = clientApi({ ...baseApi(), ...log.api });
    await client.get_log_sample("log.eval", 1, 1);

    log.rewrite([
      testEvalSample({ id: 1, epoch: 1 }),
      testEvalSample({ id: 2, epoch: 1, input: "appended" }),
    ]);
    expect((await client.get_log_sample("log.eval", 2, 1))?.input).toBe(
      "appended"
    );
    expect(await client.get_log_sample("log.eval", 3, 1)).toBeUndefined();
  });
});

describe("clientApi after a log is rewritten in place", () => {
  test("a fresh details read replaces the memoized reader for the next sample read", async () => {
    const log = evalLogApi();
    log.rewrite([testEvalSample({ id: 1, epoch: 1, input: "before" })]);
    const client = clientApi({ ...baseApi(), ...log.api });
    expect((await client.get_log_sample("log.eval", 1, 1))?.input).toBe(
      "before"
    );

    const after = "after the rewrite, and longer so the entry changes size";
    log.rewrite([testEvalSample({ id: 1, epoch: 1, input: after })]);
    await client.get_log_details("log.eval", false);

    expect((await client.get_log_sample("log.eval", 1, 1))?.input).toBe(after);
  });

  test("a slow read that opened the old file does not replace a newer reader", async () => {
    const before = [testEvalSample({ id: 1, epoch: 1, input: "before" })];
    const log = evalLogApi();
    log.rewrite(before);
    // The file as the slow read sees it: unchanged, and answered on `release`.
    const old = evalLogApi();
    old.rewrite(before);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let source = log;
    const answer = async <T>(read: (from: typeof log) => Promise<T>) => {
      const from = source;
      const value = await read(from);
      if (from === old) await gate;
      return value;
    };
    const client = clientApi({
      ...baseApi(),
      get_log_info: (file) => answer((from) => from.api.get_log_info(file)),
      get_log_bytes: (file, start, end) =>
        answer((from) => from.api.get_log_bytes(file, start, end)),
    });
    await client.get_log_sample("log.eval", 1, 1);

    source = old;
    const slowRead = client.get_log_details("log.eval", false);
    await vi.waitFor(() => expect(old.opens).toHaveBeenCalledTimes(1));

    source = log;
    const after = "after the rewrite, and longer so the entry changes size";
    log.rewrite([testEvalSample({ id: 1, epoch: 1, input: after })]);
    await client.get_log_details("log.eval", false);

    source = old;
    release();
    await slowRead;
    source = log;

    expect((await client.get_log_sample("log.eval", 1, 1))?.input).toBe(after);
  });
});

describe("clientApi.edit_log etag plumbing", () => {
  // Concern: the API layer accepts `if_match_etag` and returns
  // `result.etag`, but the dialogs call `edit_log(file, update)` with no
  // third argument. If the middleware also threw `result.etag` away,
  // the server's If-Match / 412 protection would be unreachable from
  // the shipped UI — only tests and external callers would ever
  // exercise it.
  //
  // The middleware therefore persists `result.etag` per-log and
  // re-supplies it as `if_match_etag` on the next call when the caller
  // doesn't pass one explicitly. These tests pin that behavior.

  const okUpdate = {
    edits: [],
    provenance: {
      author: "a",
      metadata: {} satisfies Record<string, never>,
      timestamp: "2026-01-01T00:00:00Z",
    },
  };
  const okLog = testEvalLog();

  test("carries the etag from a successful edit forward to the next edit on the same log", async () => {
    const edit_log = vi
      .fn<NonNullable<LogViewAPI["edit_log"]>>()
      .mockResolvedValueOnce({ log: okLog, etag: "etag-after-first" })
      .mockResolvedValueOnce({ log: okLog, etag: "etag-after-second" });
    const client = clientApi({ ...baseApi(), edit_log });

    // First edit: nothing cached yet, so no If-Match is sent.
    await client.edit_log!("log.eval", okUpdate);
    expect(edit_log).toHaveBeenNthCalledWith(
      1,
      "log.eval",
      okUpdate,
      undefined
    );

    // Second edit: caller again passes nothing, but the middleware
    // should re-supply the etag returned by the previous call so the
    // server's concurrent-edit protection can actually fire.
    await client.edit_log!("log.eval", okUpdate);
    expect(edit_log).toHaveBeenNthCalledWith(
      2,
      "log.eval",
      okUpdate,
      "etag-after-first"
    );
  });

  test("an explicit if_match_etag from the caller wins over the cached one", async () => {
    const edit_log = vi
      .fn<NonNullable<LogViewAPI["edit_log"]>>()
      .mockResolvedValue({ log: okLog, etag: "from-server" });
    const client = clientApi({ ...baseApi(), edit_log });

    await client.edit_log!("log.eval", okUpdate);
    await client.edit_log!("log.eval", okUpdate, "caller-supplied");
    expect(edit_log).toHaveBeenNthCalledWith(
      2,
      "log.eval",
      okUpdate,
      "caller-supplied"
    );
  });

  test("etag cache is keyed by log file — an edit on one log doesn't leak to another", async () => {
    const edit_log = vi
      .fn<NonNullable<LogViewAPI["edit_log"]>>()
      .mockResolvedValue({ log: okLog, etag: "etag-foo" });
    const client = clientApi({ ...baseApi(), edit_log });

    await client.edit_log!("foo.eval", okUpdate);
    // Different log → no cached etag for `bar.eval` yet.
    await client.edit_log!("bar.eval", okUpdate);
    expect(edit_log).toHaveBeenNthCalledWith(
      2,
      "bar.eval",
      okUpdate,
      undefined
    );
  });

  test("a failed edit doesn't poison the cache — the next attempt still uses the last good etag", async () => {
    const edit_log = vi
      .fn<NonNullable<LogViewAPI["edit_log"]>>()
      .mockResolvedValueOnce({ log: okLog, etag: "good" })
      .mockRejectedValueOnce(new Error("400 invalid"))
      .mockResolvedValueOnce({ log: okLog, etag: "good2" });
    const client = clientApi({ ...baseApi(), edit_log });

    await client.edit_log!("log.eval", okUpdate);
    await expect(client.edit_log!("log.eval", okUpdate)).rejects.toThrow("400");
    await client.edit_log!("log.eval", okUpdate);
    // After the rejection the cache is unchanged, so the third call
    // still sends the etag from the first successful edit.
    expect(edit_log).toHaveBeenNthCalledWith(3, "log.eval", okUpdate, "good");
  });

  test("a response without an etag leaves the cache unchanged", async () => {
    // Local-filesystem edits don't return an ETag (S3-only). A second
    // edit on the same log shouldn't suddenly start sending `If-Match:
    // undefined-stringified` or similar — the third argument stays
    // undefined.
    const edit_log = vi
      .fn<NonNullable<LogViewAPI["edit_log"]>>()
      .mockResolvedValue({ log: okLog });
    const client = clientApi({ ...baseApi(), edit_log });

    await client.edit_log!("log.eval", okUpdate);
    await client.edit_log!("log.eval", okUpdate);
    expect(edit_log).toHaveBeenNthCalledWith(
      2,
      "log.eval",
      okUpdate,
      undefined
    );
  });

  test("the first edit after opening an .eval log uses the etag captured at open time", async () => {
    // Verifies the second half of the fix: `get_log_details` seeds the
    // per-log etag cache from `LogDetails.etag` (lifted off the
    // `get_log_info` S3 head_object response), so the *first* save in
    // a session also carries `If-Match`. Without this seeding, only
    // chained edits would be protected.
    const { api: evalApi } = evalLogApi("success", "initial-from-s3");

    const edit_log = vi
      .fn<NonNullable<LogViewAPI["edit_log"]>>()
      .mockResolvedValue({ log: okLog, etag: "after-edit" });
    const client = clientApi({ ...baseApi(), ...evalApi, edit_log });

    await client.get_log_details("log.eval", true);
    await client.edit_log!("log.eval", okUpdate);
    expect(edit_log).toHaveBeenCalledWith(
      "log.eval",
      okUpdate,
      "initial-from-s3"
    );
  });

  test("a fresh get_log_details refreshes the cached etag", async () => {
    // After someone else edits the file and the client refreshes, the
    // cached etag must update to the new value — otherwise the next
    // edit would race using the stale etag and get a (correct but
    // confusing) 412 even though the user's local view is in sync.
    const { api: evalApi, setEtag } = evalLogApi("success", "v1");

    const edit_log = vi
      .fn<NonNullable<LogViewAPI["edit_log"]>>()
      .mockResolvedValue({ log: okLog });
    const client = clientApi({ ...baseApi(), ...evalApi, edit_log });

    // First open: caches v1.
    await client.get_log_details("log.eval", true);
    // Someone else edits the file; a refresh re-opens it and caches v2.
    setEtag("v2");
    await client.get_log_details("log.eval", false);
    await client.edit_log!("log.eval", okUpdate);
    expect(edit_log).toHaveBeenCalledWith("log.eval", okUpdate, "v2");
  });
});

describe("clientApi.get_log_summaries_settled", () => {
  // The concern this covers: a single unreadable file in a batched
  // /log-headers request must not fail every other file in that batch — see
  // the TODO in client-api.ts for the server-side fix this works around.

  const previewFor = (id: string): LogPreview =>
    testLogPreview({
      eval_id: id,
      run_id: `run-${id}`,
      task_id: `task-${id}`,
    });

  test("wraps the batched endpoint's results as ok when it returns the full set", async () => {
    const previews = [previewFor("a"), previewFor("b")];
    const get_log_summaries = vi.fn().mockResolvedValue(previews);
    const client = clientApi({ ...baseApi(), get_log_summaries });

    const results = await client.get_log_summaries_settled([
      "a.json",
      "b.json",
    ]);

    expect(results).toEqual([
      { ok: true, value: previews[0] },
      { ok: true, value: previews[1] },
    ]);
    expect(get_log_summaries).toHaveBeenCalledTimes(1);
  });

  test("isolates a per-file failure via a per-file fallback when the batch throws", async () => {
    const get_log_summaries = vi
      .fn()
      .mockRejectedValueOnce(new Error("batch failed")) // the batched attempt
      .mockResolvedValueOnce([previewFor("a")]) // per-file fallback: a.json
      .mockRejectedValueOnce(new Error("b unreadable")); // per-file fallback: b.json
    const client = clientApi({ ...baseApi(), get_log_summaries });

    const results = await client.get_log_summaries_settled([
      "a.json",
      "b.json",
    ]);

    expect(results[0]).toEqual({ ok: true, value: previewFor("a") });
    expect(results[1]?.ok).toBe(false);
    if (!results[1]?.ok) {
      expect(results[1]?.error.message).toBe("b unreadable");
    }
  });

  test("falls back to per-file reads when the batch returns a partial set", async () => {
    const get_log_summaries = vi
      .fn()
      .mockResolvedValueOnce([previewFor("a")]) // batched: only 1 of 2 requested
      .mockResolvedValueOnce([previewFor("a")]) // per-file fallback: a.json
      .mockResolvedValueOnce([previewFor("b")]); // per-file fallback: b.json
    const client = clientApi({ ...baseApi(), get_log_summaries });

    const results = await client.get_log_summaries_settled([
      "a.json",
      "b.json",
    ]);

    expect(results).toEqual([
      { ok: true, value: previewFor("a") },
      { ok: true, value: previewFor("b") },
    ]);
  });
});
