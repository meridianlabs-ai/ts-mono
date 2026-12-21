// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import {
  calls,
  CONFIGURATION,
  IN_FLIGHT,
  sentinelNode,
  setting,
  STATUS,
} from "../test/fixtures";
import { server } from "../test/setup-msw";

import { apiServer, UnexpectedResponseError } from "./api-server";

type Counted = "calls" | "terminate" | "reject" | "errors" | "judged";

describe("apiServer", () => {
  it("reads the status", async () => {
    server.use(http.get("*/api/status", () => HttpResponse.json(STATUS)));
    await expect(apiServer().getStatus()).resolves.toEqual(STATUS);
  });

  it.each([401, 500])("raises an ApiError with status %i", async (status) => {
    server.use(
      http.get("*/api/status", () =>
        HttpResponse.json({ error: "no" }, { status })
      )
    );
    await expect(apiServer().getStatus()).rejects.toMatchObject({ status });
  });

  it("rejects a body that is not a status", async () => {
    server.use(http.get("*/api/status", () => HttpResponse.json({ nope: 1 })));
    await expect(apiServer().getStatus()).rejects.toThrow();
  });

  it("asks with a relative path, so the app works under any base", async () => {
    const seen: string[] = [];
    const spy: typeof fetch = (input, init) => {
      const path =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      seen.push(path);
      return fetch(new URL(path, location.href), init);
    };
    server.use(http.get("*/api/status", () => HttpResponse.json(STATUS)));
    await apiServer(spy).getStatus();
    expect(seen).toEqual(["api/status"]);
  });

  it("reads the configuration", async () => {
    server.use(
      http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION))
    );
    await expect(apiServer().getConfiguration()).resolves.toEqual(
      CONFIGURATION
    );
  });

  it("reads a configuration with no roles, model settings or command line", async () => {
    const body = {
      ...CONFIGURATION,
      process: { ...CONFIGURATION.process, command_line: null },
      model_roles: null,
      generate_config: null,
      endpoints: [],
    };
    server.use(http.get("*/api/configuration", () => HttpResponse.json(body)));
    await expect(apiServer().getConfiguration()).resolves.toEqual(body);
  });

  it.each([
    ["no groups", { ...CONFIGURATION, groups: undefined }],
    [
      "a setting with an unknown source",
      {
        ...CONFIGURATION,
        groups: [
          { name: "X", settings: [{ ...setting("x"), source: "environment" }] },
        ],
      },
    ],
    [
      "a list value that is not strings",
      {
        ...CONFIGURATION,
        groups: [{ name: "X", settings: [{ ...setting("x"), value: [1] }] }],
      },
    ],
    [
      "none of the right column's fields, as a server before them sent",
      {
        groups: CONFIGURATION.groups,
        tasks_loaded: CONFIGURATION.tasks_loaded,
        certificate_expires: CONFIGURATION.certificate_expires,
      },
    ],
    ["no endpoints", { ...CONFIGURATION, endpoints: undefined }],
    [
      "a nested node with an unknown stage",
      {
        ...CONFIGURATION,
        sentinel: [
          {
            ...sentinelNode("layer", { kind: "protocol" }),
            children: [
              {
                param: "monitors",
                nodes: [{ ...sentinelNode("inner"), stages: ["elsewhere"] }],
              },
            ],
          },
        ],
      },
    ],
    [
      "a model setting whose value is text",
      {
        ...CONFIGURATION,
        generate_config: [{ key: "timeout", value: "2m", withheld: false }],
      },
    ],
  ])("rejects a configuration with %s", async (_, body) => {
    server.use(http.get("*/api/configuration", () => HttpResponse.json(body)));
    await expect(apiServer().getConfiguration()).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  it("reads the calls in flight", async () => {
    server.use(http.get("*/api/in-flight", () => HttpResponse.json(IN_FLIGHT)));
    await expect(apiServer().getInFlight()).resolves.toEqual(IN_FLIGHT);
  });

  it.each([
    ["a missing count", { ...IN_FLIGHT, running: undefined }],
    ["a count that is text", { ...IN_FLIGHT, judging: "14" }],
    ["a fractional count", { ...IN_FLIGHT, human_review: 1.5 }],
    ["a negative count", { ...IN_FLIGHT, running: -1 }],
    ["a limit of zero", { ...IN_FLIGHT, max_agent_calls: 0 }],
  ])("rejects calls in flight with %s", async (_, body) => {
    server.use(http.get("*/api/in-flight", () => HttpResponse.json(body)));
    await expect(apiServer().getInFlight()).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  it("reads the calls of the window it asks for", async () => {
    const asked: string[] = [];
    server.use(
      http.get("*/api/calls", ({ request }) => {
        asked.push(new URL(request.url).search);
        return HttpResponse.json(calls("6h"));
      })
    );
    await expect(apiServer().getCalls("6h")).resolves.toEqual(calls("6h"));
    expect(asked).toEqual(["?window=6h"]);
  });

  it("reads judging time, null where no call was judged", async () => {
    const body = calls("1h", {
      counts: (i) =>
        i === 3 ? { calls: 2, judged: 1, judging_p50: 1, judging_p95: 1 } : {},
    });
    server.use(http.get("*/api/calls", () => HttpResponse.json(body)));
    const read = await apiServer().getCalls("1h");
    expect(read.judged).toBe(1);
    expect(read.buckets[3]?.judging_p95).toBe(1);
    expect(read.buckets[4]?.judging_p95).toBeNull();
  });

  const busy = calls("1h", {
    counts: (i) => ({
      calls: 3,
      reject: i === 4 ? 1 : 0,
      ...(i === 6 ? { judged: 2, judging_p50: 0.4, judging_p95: 2.5 } : {}),
    }),
  });
  // One bucket changed, with the totals kept the sums of the buckets, so
  // only the bucket is wrong.
  const withBucket = (
    index: number,
    fields: Partial<
      Record<
        "start" | "judging_p50" | "judging_p95" | Counted,
        string | number | null
      >
    >
  ) => {
    const buckets = busy.buckets.map((bucket, i) =>
      i === index ? { ...bucket, ...fields } : bucket
    );
    const total = (key: Counted) =>
      buckets.reduce((sum, bucket) => sum + Number(bucket[key]), 0);
    return {
      ...busy,
      buckets,
      calls: total("calls"),
      terminate: total("terminate"),
      reject: total("reject"),
      errors: total("errors"),
      judged: total("judged"),
    };
  };

  it.each([
    ["another window", { ...busy, window: "6h" }],
    ["a bucket size of zero", { ...busy, bucket_seconds: 0 }],
    ["a start time that is not a time", { ...busy, since: "soon" }],
    ["no buckets", { ...busy, buckets: [], calls: 0, reject: 0 }],
    [
      "a missing bucket",
      {
        ...busy,
        buckets: busy.buckets.filter((_, i) => i !== 30),
        calls: busy.calls - 3,
      },
    ],
    ["a bucket out of step", withBucket(3, { start: "2026-06-01T11:04:30Z" })],
    ["a negative count", withBucket(2, { errors: -1, calls: 2 })],
    ["a fractional count", withBucket(2, { calls: 2.5 })],
    [
      "more marks than calls",
      withBucket(5, { calls: 1, terminate: 1, errors: 1 }),
    ],
    ["a total that is not its buckets' sum", { ...busy, reject: 2 }],
    ["a judged total that is not its buckets' sum", { ...busy, judged: 3 }],
    ["more judged than calls", withBucket(6, { judged: 4 })],
    [
      "a percentile for a bucket none of whose calls were judged",
      withBucket(7, { judging_p50: 0.5, judging_p95: 0.5 }),
    ],
    [
      "no percentile for a bucket with judged calls",
      withBucket(7, { judged: 1 }),
    ],
    ["a percentile that is text", withBucket(6, { judging_p95: "2.5" })],
    ["a negative percentile", withBucket(6, { judging_p50: -0.1 })],
    ["a p50 above the p95", withBucket(6, { judging_p50: 3 })],
    ["a window p50 above its p95", { ...busy, judging_p50: 3 }],
    ["no window percentile", { ...busy, judging_p95: null }],
    [
      "an answer from a server without judging time",
      {
        ...busy,
        judged: undefined,
        judging_p50: undefined,
        judging_p95: undefined,
      },
    ],
  ])("rejects calls with %s", async (_, body) => {
    server.use(http.get("*/api/calls", () => HttpResponse.json(body)));
    await expect(apiServer().getCalls("1h")).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  it.each([
    ["status", () => apiServer().getStatus()],
    ["configuration", () => apiServer().getConfiguration()],
    ["in-flight", () => apiServer().getInFlight()],
    ["calls", () => apiServer().getCalls("1h")],
  ])(
    "reports a %s body that is not JSON as an unexpected response",
    async (path, get) => {
      server.use(
        http.get(`*/api/${path}`, () => HttpResponse.html("<p>no</p>"))
      );
      await expect(get()).rejects.toBeInstanceOf(UnexpectedResponseError);
    }
  );
});
