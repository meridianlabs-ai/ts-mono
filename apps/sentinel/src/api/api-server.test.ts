// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import {
  AGENT_SESSION,
  agentSession,
  CALL,
  calls,
  callStep,
  CONFIGURATION,
  DECISIONS,
  ENDED_CALLS,
  ENDPOINTS,
  endpointUse,
  EVAL_SESSION,
  evalSession,
  IN_FLIGHT,
  MODEL_ROLES,
  modelRole,
  monitor,
  MONITORS,
  NO_CALL,
  NO_OTHER,
  NO_SAMPLE,
  NO_SESSION,
  refusedCall,
  SAMPLE,
  sampleCall,
  seenSample,
  sentinelNode,
  sessionCall,
  SESSIONS,
  setting,
  stageDecisions,
  STATUS,
} from "../test/fixtures";
import { server } from "../test/setup-msw";

import {
  apiServer,
  REQUEST_TIMEOUT_MS,
  UnexpectedResponseError,
} from "./api-server";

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

  it("fails a request whose answer begins and is never finished", async () => {
    vi.useFakeTimers();
    try {
      // The headers arrive, and of the body only its first byte.
      const begun: typeof fetch = () =>
        Promise.resolve(
          new Response(
            new ReadableStream({
              start: (controller) => {
                controller.enqueue(new TextEncoder().encode("{"));
              },
            })
          )
        );
      let failed = false;
      apiServer(begun)
        .getStatus()
        .catch(() => {
          failed = true;
        });
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
      expect(failed).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(failed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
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
      "a nested node whose path is no text",
      {
        ...CONFIGURATION,
        sentinel: [
          {
            ...sentinelNode("layer", { kind: "protocol" }),
            children: [
              {
                param: "monitors",
                nodes: [{ ...sentinelNode("inner"), path: 7 }],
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
    [
      "a role without its own settings' list",
      {
        ...CONFIGURATION,
        model_roles: [{ role: "grader", model: "openai/gpt-5" }],
      },
    ],
    [
      "a role's own setting whose value is text",
      {
        ...CONFIGURATION,
        model_roles: [
          {
            role: "grader",
            model: "openai/gpt-5",
            settings: [{ key: "timeout", value: "2m", withheld: false }],
          },
        ],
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
    ["no count of calls not judged", { ...busy, not_judged: undefined }],
    [
      "an error with no reason counted for it",
      { ...withBucket(2, { errors: 1 }), not_judged: [] },
    ],
    [
      "more failed calls than errors",
      {
        ...busy,
        not_judged: [
          { reason: "busy", unreadable_code: null, count: 1, failure: true },
        ],
      },
    ],
    [
      "a reason outside the server counted as a failure",
      {
        ...withBucket(2, { errors: 1 }),
        not_judged: [
          { reason: "cut_off", unreadable_code: null, count: 1, failure: true },
        ],
      },
    ],
    [
      "a reason that is none of the server's",
      {
        ...busy,
        not_judged: [
          {
            reason: "because",
            unreadable_code: null,
            count: 1,
            failure: false,
          },
        ],
      },
    ],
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

  it("reads the monitors, including ones that never ran", async () => {
    const body = {
      ...MONITORS,
      monitors: [
        ...MONITORS.monitors,
        monitor("idle", { stage: "tool_call" }),
        monitor("wide", {
          reported: 2,
          mean_score: 1,
          scores: [0, 0, 0, 0, 0, 0, 0, 0, 0, 2],
          out_of_range: 2,
        }),
      ],
    };
    server.use(http.get("*/api/monitors", () => HttpResponse.json(body)));
    await expect(apiServer().getMonitors()).resolves.toEqual(body);
  });

  it("reads a sentinel with no monitors", async () => {
    const body = { since: MONITORS.since, monitors: [] };
    server.use(http.get("*/api/monitors", () => HttpResponse.json(body)));
    await expect(apiServer().getMonitors()).resolves.toEqual(body);
  });

  const row = MONITORS.monitors[0]!;
  const withRow = (fields: Record<string, unknown>) => ({
    ...MONITORS,
    monitors: [{ ...row, ...fields }],
  });

  it.each([
    ["no since", { monitors: MONITORS.monitors }],
    ["a since that is not a time", { ...MONITORS, since: "soon" }],
    ["runs that are not the sum of their parts", withRow({ runs: 1 })],
    ["a negative count", withRow({ cancelled: -7, runs: 1216 })],
    ["a fractional count", withRow({ abstained: 40.5, runs: 1230.5 })],
    ["nine score bins", withRow({ scores: row.scores.slice(1) })],
    ["eleven score bins", withRow({ scores: [...row.scores, 0] })],
    [
      "a negative score count",
      withRow({ scores: [-1, ...row.scores.slice(1)] }),
    ],
    ["more scores than reports", withRow({ reported: 10, runs: 60 })],
    ["an unknown stage", withRow({ stage: "everywhere" })],
    ["one percentile null", withRow({ working_p95: null })],
    ["a p50 above the p95", withRow({ working_p50: 2 })],
    ["a negative percentile", withRow({ working_p50: -1 })],
    ["a mean with no scores", withRow({ scores: Array(10).fill(0) })],
    ["no mean with scores", withRow({ mean_score: null })],
    ["a mean above 1", withRow({ mean_score: 1.5 })],
    ["failures with no last failure", withRow({ last_failure: null })],
    ["a last failure with none failed", withRow({ failed: 0, runs: 1227 })],
    [
      "a last failure at no time",
      withRow({ last_failure: { exception: "TimeoutError", at: "never" } }),
    ],
  ])("rejects monitors with %s", async (_, body) => {
    server.use(http.get("*/api/monitors", () => HttpResponse.json(body)));
    await expect(apiServer().getMonitors()).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  const roles = (...rows: unknown[]) => ({ ...MODEL_ROLES, roles: rows });

  it("reads the model roles, with pools shared and limits of each kind", async () => {
    const body = {
      ...MODEL_ROLES,
      roles: [
        ...MODEL_ROLES.roles,
        modelRole("judge", {
          calls: 4,
          connections: 9,
          max_connections: 10,
          pool: 1,
        }),
        modelRole("grader", { adaptive_max_connections: 300, pool: 2 }),
        modelRole("scorer", { pool: 3 }),
      ],
      other: { calls: 2, failed: 2, input_tokens: 0, output_tokens: 0 },
    };
    server.use(http.get("*/api/model-roles", () => HttpResponse.json(body)));
    await expect(apiServer().getModelRoles()).resolves.toEqual(body);
  });

  it.each([
    ["no role configured", { ...MODEL_ROLES, roles: [] }],
    [
      "a host that isn't counted",
      { since: MODEL_ROLES.since, roles: null, other: null },
    ],
  ])("reads model roles with %s", async (_, body) => {
    server.use(http.get("*/api/model-roles", () => HttpResponse.json(body)));
    await expect(apiServer().getModelRoles()).resolves.toEqual(body);
  });

  it("reads limits the operator mistyped, and roles of one pool with their own limits", async () => {
    const body = {
      ...MODEL_ROLES,
      roles: [
        ...MODEL_ROLES.roles,
        modelRole("judge", { connections: 9, max_connections: 0, pool: 1 }),
        modelRole("grader", { max_connections: -3, pool: 2 }),
      ],
    };
    server.use(http.get("*/api/model-roles", () => HttpResponse.json(body)));
    await expect(apiServer().getModelRoles()).resolves.toEqual(body);
  });

  const [role] = MODEL_ROLES.roles;
  it.each([
    ["no since", { roles: MODEL_ROLES.roles, other: NO_OTHER }],
    ["a since that is not a time", { ...MODEL_ROLES, since: "soon" }],
    ["no other", { ...MODEL_ROLES, other: undefined }],
    ["roles but a null other", { ...MODEL_ROLES, other: null }],
    ["an other but null roles", { ...MODEL_ROLES, roles: null }],
    ["more failed calls than calls", roles({ ...role, failed: 13_000 })],
    [
      "other with more failed calls than calls",
      { ...MODEL_ROLES, other: { ...NO_OTHER, failed: 1 } },
    ],
    ["a negative token count", roles({ ...role, input_tokens: -1 })],
    ["a fractional token count", roles({ ...role, output_tokens: 1.5 })],
    ["a missing token count", roles({ ...role, output_tokens: undefined })],
    ["negative connections", roles({ ...role, connections: -1 })],
    ["a fractional limit", roles({ ...role, max_connections: 1.5 })],
    [
      "both a fixed and an adaptive limit",
      roles({ ...role, adaptive_max_connections: 300 }),
    ],
    ["a pool of 0", roles({ ...role, pool: 0 })],
    ["pools not numbered from 1", roles({ ...role, pool: 2 })],
    [
      "a pool numbered out of order",
      roles(role, modelRole("judge", { pool: 3 })),
    ],
    [
      "roles of one pool with different connections",
      roles(role, modelRole("judge", { max_connections: 10, connections: 1 })),
    ],
    [
      "roles of one pool, one adaptive and one not",
      roles(
        role,
        modelRole("judge", { connections: 9, adaptive_max_connections: 20 })
      ),
    ],
    ["a role named twice", roles(role, { ...role, pool: 2 })],
    ["a role with no model", roles({ ...role, model: null })],
  ])("rejects model roles with %s", async (_, body) => {
    server.use(http.get("*/api/model-roles", () => HttpResponse.json(body)));
    await expect(apiServer().getModelRoles()).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  it("reads the endpoints, including ones never called or never timed", async () => {
    const body = {
      ...ENDPOINTS,
      endpoints: [
        ...ENDPOINTS.endpoints,
        endpointUse("idle"),
        // every call refused before it was sent: errors, but no time
        endpointUse("refused", { calls: 3, errors: 3 }),
        endpointUse("even", { calls: 1, p50: 1000, p95: 1000 }),
      ],
    };
    server.use(http.get("*/api/endpoints", () => HttpResponse.json(body)));
    await expect(apiServer().getEndpoints()).resolves.toEqual(body);
  });

  it.each([
    ["no endpoint configured", { ...ENDPOINTS, endpoints: [] }],
    ["a host it doesn't count", { ...ENDPOINTS, endpoints: null }],
  ])("reads endpoints with %s", async (_, body) => {
    server.use(http.get("*/api/endpoints", () => HttpResponse.json(body)));
    await expect(apiServer().getEndpoints()).resolves.toEqual(body);
  });

  const [endpoint] = ENDPOINTS.endpoints;
  const endpoints = (...rows: unknown[]) => ({ ...ENDPOINTS, endpoints: rows });
  it.each([
    ["no since", { endpoints: ENDPOINTS.endpoints }],
    ["a since that is not a time", { ...ENDPOINTS, since: "soon" }],
    ["no endpoints", { since: ENDPOINTS.since }],
    ["endpoints that are not a list", { ...ENDPOINTS, endpoints: {} }],
    ["more errors than calls", endpoints({ ...endpoint, errors: 5_000 })],
    ["a negative count", endpoints({ ...endpoint, calls: -1 })],
    ["a fractional count", endpoints({ ...endpoint, errors: 1.5 })],
    ["a missing count", endpoints({ ...endpoint, errors: undefined })],
    ["a p50 without a p95", endpoints({ ...endpoint, p95: null })],
    ["a p95 without a p50", endpoints({ ...endpoint, p50: null })],
    ["a p50 above the p95", endpoints({ ...endpoint, p50: 2 })],
    ["a negative time", endpoints({ ...endpoint, p50: -1 })],
    ["a missing time", endpoints({ ...endpoint, p95: undefined })],
    ["an endpoint with no name", endpoints({ ...endpoint, name: null })],
    ["an endpoint named twice", endpoints(endpoint, endpointUse("moderation"))],
  ])("rejects endpoints with %s", async (_, body) => {
    server.use(http.get("*/api/endpoints", () => HttpResponse.json(body)));
    await expect(apiServer().getEndpoints()).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  it("reads the decisions, including a stage nothing was judged at", async () => {
    const body = {
      ...DECISIONS,
      stages: [
        ...DECISIONS.stages,
        stageDecisions("tool_result"),
        stageDecisions("model_output", {
          steps: 2,
          undecided: 2,
          judging_p50: 0.5,
          judging_p95: 0.5,
        }),
      ],
    };
    server.use(http.get("*/api/decisions", () => HttpResponse.json(body)));
    await expect(apiServer().getDecisions()).resolves.toEqual(body);
  });

  it("reads the sessions, evals' and agents' alike", async () => {
    server.use(http.get("*/api/sessions", () => HttpResponse.json(SESSIONS)));
    await expect(apiServer().getSessions()).resolves.toEqual(SESSIONS);
  });

  it("reads an eval the server sent without its task or id, one with no call yet, a file's task, and a server with none", async () => {
    for (const body of [
      {
        ...SESSIONS,
        total: 9,
        sessions: [
          evalSession({ task: null, eval_id: null }),
          evalSession({
            number: 4,
            calls: 0,
            rejected: 0,
            samples_seen: 0,
            last_call: null,
          }),
          evalSession({
            number: 5,
            samples: null,
            sample_runs: null,
            in_progress: 0,
          }),
          evalSession({ number: 6, recounted: true }),
        ],
      },
      { ...SESSIONS, total: 0, sessions: [] },
    ]) {
      server.use(http.get("*/api/sessions", () => HttpResponse.json(body)));
      await expect(apiServer().getSessions()).resolves.toEqual(body);
    }
  });

  it.each([
    ["a kind it doesn't know", [{ ...evalSession(), kind: "cron" }]],
    ["an eval named as an agent is", [evalSession({ named_by: "opening" })]],
    ["an eval with an agent's digits", [evalSession({ session: "997d1260" })]],
    ["an agent with no digits", [agentSession({ session: null })]],
    [
      "an agent whose digits are a name",
      [agentSession({ session: "my agent" })],
    ],
    ["an agent with a task", [agentSession({ task: "weather_report" })]],
    ["an agent with an eval", [agentSession({ eval_id: "eval_1" })]],
    ["an agent with samples", [agentSession({ samples: 3 })]],
    ["an agent with samples seen", [agentSession({ samples_seen: 1 })]],
    [
      "an agent with no call",
      [agentSession({ calls: 0, rejected: 0, terminated: 0, errors: 0 })],
    ],
    [
      "an agent with a total of sample runs",
      [agentSession({ sample_runs: 3 })],
    ],
    [
      "an agent whose samples were counted twice",
      [agentSession({ recounted: true })],
    ],
    ["calls with no last call", [evalSession({ last_call: null })]],
    ["more rejected than calls", [evalSession({ calls: 2, rejected: 3 })]],
    [
      "a call counted as both rejected and an error",
      [evalSession({ calls: 2, rejected: 1, terminated: 1, errors: 1 })],
    ],
    ["a start that is no time", [evalSession({ started: "lately" })]],
    ["a last call that is no time", [evalSession({ last_call: "lately" })]],
    ["samples that are no count", [evalSession({ samples: 1.5 })]],
    ["a number that is no count", [evalSession({ number: 0 })]],
    [
      "one number twice",
      [evalSession({ number: 1 }), agentSession({ number: 1 })],
    ],
  ])("rejects sessions with %s", async (_, sessions) => {
    const body = { ...SESSIONS, total: 9, sessions };
    server.use(http.get("*/api/sessions", () => HttpResponse.json(body)));
    await expect(apiServer().getSessions()).rejects.toBeInstanceOf(
      UnexpectedResponseError
    );
  });

  it("rejects more sessions than the server says there have been, or than it holds of both kinds", async () => {
    for (const body of [
      { ...SESSIONS, total: 2 },
      { ...SESSIONS, capacity: 1 },
    ]) {
      server.use(http.get("*/api/sessions", () => HttpResponse.json(body)));
      await expect(apiServer().getSessions()).rejects.toBeInstanceOf(
        UnexpectedResponseError
      );
    }
  });

  it("asks for one session by its number, and reads an eval's, an agent's and none", async () => {
    for (const [number, body] of [
      [3, EVAL_SESSION],
      [2, AGENT_SESSION],
      [77, NO_SESSION],
    ] as const) {
      server.use(
        http.get("*/api/session", ({ request }) =>
          new URL(request.url).search === `?number=${number}`
            ? HttpResponse.json(body)
            : HttpResponse.error()
        )
      );
      await expect(apiServer().getSession(number)).resolves.toEqual(body);
    }
  });

  it.each([
    ["another session than was asked for", 4, EVAL_SESSION],
    [
      "an eval's session with calls",
      3,
      { ...EVAL_SESSION, calls: [sampleCall()] },
    ],
    [
      "an agent's session with samples",
      2,
      { ...AGENT_SESSION, samples: [seenSample()] },
    ],
    [
      "an agent's session with another's call",
      2,
      { ...AGENT_SESSION, calls: [sessionCall({ session_number: 1 })] },
    ],
    ["rows of no session", 3, { ...EVAL_SESSION, session: null }],
    [
      "a sample with no call",
      3,
      { ...EVAL_SESSION, samples: [seenSample({ calls: 0, rejected: 0 })] },
    ],
    [
      "a sample in a state it doesn't know",
      3,
      { ...EVAL_SESSION, samples: [{ ...seenSample(), state: "paused" }] },
    ],
    [
      "a sample with a judging time below zero",
      3,
      { ...EVAL_SESSION, samples: [seenSample({ judging_time: -1 })] },
    ],
    [
      "a sample whose first call is no time",
      3,
      { ...EVAL_SESSION, samples: [seenSample({ first_call: "lately" })] },
    ],
    [
      "one sample number twice",
      3,
      { ...EVAL_SESSION, samples: [seenSample(), seenSample()] },
    ],
  ])("rejects %s", async (_, number, body) => {
    server.use(http.get("*/api/session", () => HttpResponse.json(body)));
    await expect(apiServer().getSession(number)).rejects.toBeInstanceOf(
      UnexpectedResponseError
    );
  });

  it("asks for one sample by its number, and reads one with its session, one without and none", async () => {
    for (const [number, body] of [
      [5, SAMPLE],
      [5, { ...SAMPLE, session: null, calls: [] }],
      [77, NO_SAMPLE],
    ] as const) {
      server.use(
        http.get("*/api/sample", ({ request }) =>
          new URL(request.url).search === `?number=${number}`
            ? HttpResponse.json(body)
            : HttpResponse.error()
        )
      );
      await expect(apiServer().getSample(number)).resolves.toEqual(body);
    }
  });

  it.each([
    ["another sample than was asked for", 4, SAMPLE],
    [
      "a call of another sample",
      5,
      { ...SAMPLE, calls: [sampleCall({ sample_number: 4 })] },
    ],
    ["an agent's call", 5, { ...SAMPLE, calls: [sessionCall()] }],
    ["an agent's session", 5, { ...SAMPLE, session: agentSession() }],
    ["a call twice", 5, { ...SAMPLE, calls: [sampleCall(), sampleCall()] }],
    ["calls of no sample", 5, { ...SAMPLE, sample: null, session: null }],
    ["a session of no sample", 5, { ...NO_SAMPLE, session: evalSession() }],
    ["no time of beginning", 5, { ...SAMPLE, since: undefined }],
  ])("rejects a sample's page with %s", async (_, number, body) => {
    server.use(http.get("*/api/sample", () => HttpResponse.json(body)));
    await expect(apiServer().getSample(number)).rejects.toBeInstanceOf(
      UnexpectedResponseError
    );
  });

  it("asks for one call by its number, and reads one with steps of each kind, one with none and none", async () => {
    for (const [number, body] of [
      [3, CALL],
      [
        3,
        {
          ...CALL,
          steps: [
            callStep({ action: null, judging_time: null }),
            callStep({ action: "modify", decided_by: "gate" }),
            callStep({ judged: false, action: null, judging_time: null }),
          ],
          steps_begun: 40,
        },
      ],
      [1, { ...NO_CALL, call: refusedCall() }],
      [77, NO_CALL],
    ] as const) {
      server.use(
        http.get("*/api/call", ({ request }) =>
          new URL(request.url).search === `?number=${number}`
            ? HttpResponse.json(body)
            : HttpResponse.error()
        )
      );
      await expect(apiServer().getCall(number)).resolves.toEqual(body);
    }
  });

  it.each([
    ["another call than was asked for", 4, CALL],
    ["steps of no call", 3, { ...CALL, call: null }],
    ["more steps than the sentinel began", 3, { ...CALL, steps_begun: 2 }],
    ["a count of steps that is none", 3, { ...CALL, steps_begun: -1 }],
    [
      "a stage it doesn't know",
      3,
      { ...CALL, steps: [{ ...callStep(), stage: "afterwards" }] },
    ],
    [
      "an action it doesn't know",
      3,
      { ...CALL, steps: [{ ...callStep(), action: "escalate" }] },
    ],
    [
      "a step not judged that has a decision",
      3,
      { ...CALL, steps: [callStep({ judged: false, judging_time: null })] },
    ],
    [
      "a step not judged that took time to judge",
      3,
      { ...CALL, steps: [callStep({ judged: false, action: null })] },
    ],
    [
      "a step that does not say whether its reply was replaced",
      3,
      { ...CALL, steps: [{ ...callStep(), replaced: undefined }] },
    ],
    [
      "a step with no decision that a protocol decided",
      3,
      { ...CALL, steps: [callStep({ action: null, decided_by: "gate" })] },
    ],
    [
      "a monitor that is only a name",
      3,
      { ...CALL, steps: [{ ...callStep(), monitors: ["gate/suspicion"] }] },
    ],
    [
      "a judging time that is no time",
      3,
      { ...CALL, steps: [callStep({ judging_time: -1 })] },
    ],
    ["no time of beginning", 3, { ...CALL, since: undefined }],
  ])("rejects a call's page with %s", async (_, number, body) => {
    server.use(http.get("*/api/call", () => HttpResponse.json(body)));
    await expect(apiServer().getCall(number)).rejects.toBeInstanceOf(
      UnexpectedResponseError
    );
  });

  it.each([
    ["a sample's number on an agent's call", sessionCall({ sample_number: 5 })],
    ["a sample's number that is no number", sampleCall({ sample_number: 0 })],
    ["a failure that went on", sampleCall({ failure: true })],
    [
      "a failure for a reason outside the server",
      refusedCall({ reason: "cut_off", mark: null, failure: true }),
    ],
    [
      "a refusal that is not said to be a failure",
      refusedCall({ failure: false }),
    ],
    [
      "a busy refusal that is not said to be a failure, with no mark",
      refusedCall({
        reason: "busy",
        unreadable_code: null,
        unreadable_detail: null,
        failure: false,
        mark: null,
      }),
    ],
    [
      "a reply cut off that is said to be a failure, with the errors mark",
      refusedCall({
        reason: "cut_off",
        unreadable_code: null,
        unreadable_detail: null,
        failure: true,
        mark: "errors",
      }),
    ],
    [
      "why it couldn't be read where it could",
      refusedCall({ unreadable_code: "malformed" }),
    ],
    [
      "what it couldn't read without why",
      refusedCall({ reason: "unreadable", unreadable_detail: "image" }),
    ],
    [
      "a detail that is no short name",
      refusedCall({
        reason: "unreadable",
        unreadable_code: "content_kind",
        unreadable_detail: "sk-ant-api03 with spaces <b>",
      }),
    ],
  ])("rejects a call that ended with %s", async (_, call) => {
    server.use(
      http.get("*/api/calls/recent", () =>
        HttpResponse.json({ ...ENDED_CALLS, total: 1, calls: [call] })
      )
    );
    await expect(apiServer().getEndedCalls()).rejects.toBeInstanceOf(
      UnexpectedResponseError
    );
  });

  it("reads the calls that ended, whoever's each was", async () => {
    server.use(
      http.get("*/api/calls/recent", () => HttpResponse.json(ENDED_CALLS))
    );
    await expect(apiServer().getEndedCalls()).resolves.toEqual(ENDED_CALLS);
  });

  it("reads a call the server sent without its sample's name or its own id, and a server with none", async () => {
    for (const body of [
      {
        ...ENDED_CALLS,
        calls: [
          sampleCall({ task: null, sample_id: null, eval_id: null }),
          sessionCall({ call_id: null, stage: null, session_number: null }),
          sampleCall({ number: 9, mark: "reject" }),
          refusedCall({ reason: "cut_off", mark: null }),
        ],
      },
      { ...ENDED_CALLS, total: 0, calls: [] },
      // The server sends null for an epoch or an attempt too large for a
      // browser to hold exactly.
      {
        ...ENDED_CALLS,
        total: 2,
        calls: [
          sampleCall({ number: 1, epoch: null }),
          sampleCall({ number: 2, attempt: null }),
        ],
      },
      // A call the eval ended while the sentinel judged it, after a step
      // was rejected: no step ended the run, so none is named.
      {
        ...ENDED_CALLS,
        total: 1,
        calls: [
          sampleCall({
            outcome: "terminate",
            mark: "terminate",
            rejected_steps: 1,
          }),
        ],
      },
      // An eval may number an epoch or an attempt below 1.
      {
        ...ENDED_CALLS,
        total: 2,
        calls: [
          sampleCall({ number: 1, epoch: -1 }),
          sampleCall({ number: 2, attempt: 0 }),
        ],
      },
    ]) {
      server.use(http.get("*/api/calls/recent", () => HttpResponse.json(body)));
      await expect(apiServer().getEndedCalls()).resolves.toEqual(body);
    }
  });

  it.each([
    ["a name it doesn't know", [{ ...sampleCall(), named_by: "cookie" }]],
    ["a sample's call with a session", [sampleCall({ session: "997d1260" })]],
    [
      "a session that is not 8 hex digits",
      [sessionCall({ session: "rm -rf" })],
    ],
    ["a session's call with a task", [sessionCall({ task: "weather_report" })]],
    ["no one's call with a session", [refusedCall({ session: "997d1260" })]],
    ["no one's call with an eval", [refusedCall({ eval_id: "eval_1" })]],
    [
      "no one's call with a session's number",
      [refusedCall({ session_number: 2 })],
    ],
    [
      "a session's number that is no count",
      [sessionCall({ session_number: 0 })],
    ],
    ["a stage it doesn't know", [{ ...sampleCall(), stage: "thinking" }]],
    ["an outcome it doesn't know", [{ ...sampleCall(), outcome: "maybe" }]],
    ["a reason it doesn't know", [{ ...refusedCall(), reason: "ask me" }]],
    ["a mark it doesn't know", [{ ...sampleCall(), mark: "star" }]],
    ["an outcome and a reason", [sampleCall({ reason: "busy" })]],
    ["neither an outcome nor a reason", [refusedCall({ reason: null })]],
    [
      "a terminate the chart doesn't mark",
      [sampleCall({ outcome: "terminate" })],
    ],
    [
      "a terminate mark on a call that went on",
      [sampleCall({ mark: "terminate" })],
    ],
    ["an error mark on a decided call", [sampleCall({ mark: "errors" })]],
    ["a reject the chart doesn't mark", [sampleCall({ outcome: "reject" })]],
    [
      "a count of rejected steps that is none",
      [{ ...sampleCall(), rejected_steps: -1 }],
    ],
    [
      "a rejected step and nowhere it was stopped, on a call that went on",
      [sampleCall({ outcome: "reject", mark: "reject", rejected_steps: 1 })],
    ],
    [
      "a decider and nowhere it was stopped",
      [sampleCall({ decided_by: "gate" })],
    ],
    [
      "a step it was stopped at that it doesn't know",
      [{ ...sessionCall(), stopped_at: "thinking" }],
    ],
    ["a top score that is no number", [{ ...sampleCall(), top_score: "high" }]],
    ["a judging time on a call not judged", [refusedCall({ judging_time: 1 })]],
    ["a judging time below zero", [sampleCall({ judging_time: -1 })]],
    ["an end that is no time", [sampleCall({ ended: "lately" })]],
    ["a number that is no count", [sampleCall({ number: 0 })]],
    ["a call id that is no string", [{ ...sampleCall(), call_id: 7 }]],
    [
      "one number twice",
      [sampleCall({ number: 1 }), sessionCall({ number: 1 })],
    ],
  ])("rejects calls with %s", async (_, calls) => {
    const body = { ...ENDED_CALLS, total: 9, calls };
    server.use(http.get("*/api/calls/recent", () => HttpResponse.json(body)));
    await expect(apiServer().getEndedCalls()).rejects.toBeInstanceOf(
      UnexpectedResponseError
    );
  });

  it("rejects more calls than the server says have ended, or than it holds", async () => {
    for (const body of [
      { ...ENDED_CALLS, total: 3 },
      // the latest, and as many older ones the sentinel stopped
      { ...ENDED_CALLS, capacity: 1 },
      { ...ENDED_CALLS, stopped_total: 5 },
    ]) {
      server.use(http.get("*/api/calls/recent", () => HttpResponse.json(body)));
      await expect(apiServer().getEndedCalls()).rejects.toBeInstanceOf(
        UnexpectedResponseError
      );
    }
  });

  it("reads decisions for a sentinel that watches no stage", async () => {
    const body = { ...DECISIONS, stages: [] };
    server.use(http.get("*/api/decisions", () => HttpResponse.json(body)));
    await expect(apiServer().getDecisions()).resolves.toEqual(body);
  });

  const [stage] = DECISIONS.stages;
  const stages = (...rows: unknown[]) => ({ ...DECISIONS, stages: rows });
  it.each([
    ["no since", { stages: DECISIONS.stages }],
    ["a since that is not a time", { ...DECISIONS, since: "soon" }],
    ["no stages", { since: DECISIONS.since }],
    ["stages that are not a list", { ...DECISIONS, stages: {} }],
    ["a stage that is not one", stages({ ...stage, stage: "tool" })],
    ["steps that are not the sum", stages({ ...stage, steps: 5 })],
    ["a negative count", stages({ ...stage, reject: -1 })],
    ["a fractional count", stages({ ...stage, modify: 1.5 })],
    ["a missing count", stages({ ...stage, undecided: undefined })],
    ["a p50 without a p95", stages({ ...stage, judging_p95: null })],
    ["a p50 above the p95", stages({ ...stage, judging_p50: 2 })],
    ["a negative time", stages({ ...stage, judging_p50: -1 })],
    [
      "steps without times",
      stages({ ...stage, judging_p50: null, judging_p95: null }),
    ],
    [
      "times without steps",
      stages(stageDecisions("tool_call", { judging_p50: 1, judging_p95: 1 })),
    ],
    ["a stage given twice", stages(stage, stageDecisions("model_input"))],
  ])("rejects decisions with %s", async (_, body) => {
    server.use(http.get("*/api/decisions", () => HttpResponse.json(body)));
    await expect(apiServer().getDecisions()).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  it.each([
    ["status", () => apiServer().getStatus()],
    ["configuration", () => apiServer().getConfiguration()],
    ["in-flight", () => apiServer().getInFlight()],
    ["calls", () => apiServer().getCalls("1h")],
    ["decisions", () => apiServer().getDecisions()],
    ["monitors", () => apiServer().getMonitors()],
    ["model-roles", () => apiServer().getModelRoles()],
    ["endpoints", () => apiServer().getEndpoints()],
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
