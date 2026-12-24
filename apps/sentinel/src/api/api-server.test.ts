// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import {
  calls,
  CONFIGURATION,
  DECISIONS,
  ENDED_CALLS,
  ENDPOINTS,
  endpointUse,
  evalTask,
  fileTask,
  IN_FLIGHT,
  MODEL_ROLES,
  modelRole,
  monitor,
  MONITORS,
  NO_OTHER,
  RECENT_EVENTS,
  recentError,
  recentEvent,
  refusedCall,
  RUNS,
  sampleCall,
  sampleRun,
  sentinelNode,
  sessionCall,
  sessionRun,
  setting,
  stageDecisions,
  STATUS,
  TASKS,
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

  it("reads the recent events, decisions and errors alike", async () => {
    server.use(
      http.get("*/api/decisions/recent", () => HttpResponse.json(RECENT_EVENTS))
    );
    await expect(apiServer().getRecentEvents()).resolves.toEqual(RECENT_EVENTS);
  });

  it("reads events whose call the server kept no id of", async () => {
    const body = {
      ...RECENT_EVENTS,
      total: 2,
      events: [
        recentError("busy", { call_id: null }),
        recentEvent({ call_id: null }),
      ],
    };
    server.use(
      http.get("*/api/decisions/recent", () => HttpResponse.json(body))
    );
    await expect(apiServer().getRecentEvents()).resolves.toEqual(body);
  });

  it("reads recent events from a server that has none", async () => {
    const body = { ...RECENT_EVENTS, total: 0, events: [] };
    server.use(
      http.get("*/api/decisions/recent", () => HttpResponse.json(body))
    );
    await expect(apiServer().getRecentEvents()).resolves.toEqual(body);
  });

  it("reads the tasks, an eval's and a file's alike", async () => {
    server.use(http.get("*/api/tasks", () => HttpResponse.json(TASKS)));
    await expect(apiServer().getTasks()).resolves.toEqual(TASKS);
  });

  it("reads an eval's task the server sent without its name, eval or expiry", async () => {
    const body = {
      total: 1,
      tasks: [evalTask({ task: null, eval_id: null, expires_in: null })],
    };
    server.use(http.get("*/api/tasks", () => HttpResponse.json(body)));
    await expect(apiServer().getTasks()).resolves.toEqual(body);
  });

  it("reads the tasks of a server that holds none, and of one that holds more than it lists", async () => {
    for (const body of [
      { total: 0, tasks: [] },
      { total: 900, tasks: [fileTask()] },
    ]) {
      server.use(http.get("*/api/tasks", () => HttpResponse.json(body)));
      await expect(apiServer().getTasks()).resolves.toEqual(body);
    }
  });

  it.each([
    ["a source it doesn't know", [{ ...evalTask(), source: "api" }]],
    ["a file's task with no name", [fileTask({ task: null })]],
    ["a file's task with an eval", [fileTask({ eval_id: "eval_1" })]],
    ["a file's task with epochs", [fileTask({ epochs: 1 })]],
    ["a file's task with runs", [fileTask({ runs_in_progress: 0 })]],
    [
      "a file's task with a last use",
      [fileTask({ last_used: "2026-06-01T10:15:07Z" })],
    ],
    ["a file's task with an expiry", [fileTask({ expires_in: 60 })]],
    ["an eval's task with no epochs", [evalTask({ epochs: null })]],
    ["an eval's task with no epoch to run", [evalTask({ epochs: 0 })]],
    [
      "an eval's task with no count of runs",
      [evalTask({ runs_in_progress: null })],
    ],
    ["an eval's task with no last use", [evalTask({ last_used: null })]],
    ["a last use that is no time", [evalTask({ last_used: "lately" })]],
    ["an expiry below zero", [evalTask({ expires_in: -1 })]],
    ["samples that are no count", [evalTask({ samples: 1.5 })]],
    ["a name that is no text", [{ ...evalTask(), task: 7 }]],
  ])("rejects tasks with %s", async (_, tasks) => {
    const body = { total: tasks.length, tasks };
    server.use(http.get("*/api/tasks", () => HttpResponse.json(body)));
    await expect(apiServer().getTasks()).rejects.toBeInstanceOf(
      UnexpectedResponseError
    );
  });

  it("reads the samples and sessions, however each is named", async () => {
    server.use(http.get("*/api/runs", () => HttpResponse.json(RUNS)));
    await expect(apiServer().getRuns()).resolves.toEqual(RUNS);
  });

  it("reads a sample the server sent without its task, id or eval, and a server with none", async () => {
    for (const body of [
      {
        ...RUNS,
        total: 9,
        runs: [sampleRun({ task: null, sample_id: null, eval_id: null })],
      },
      { ...RUNS, total: 0, runs: [] },
    ]) {
      server.use(http.get("*/api/runs", () => HttpResponse.json(body)));
      await expect(apiServer().getRuns()).resolves.toEqual(body);
    }
  });

  it.each([
    ["a name it doesn't know", [{ ...sampleRun(), named_by: "cookie" }]],
    ["a state it doesn't know", [{ ...sampleRun(), state: "paused" }]],
    ["a sample with a session", [sampleRun({ session: "997d1260" })]],
    ["a sample with no epoch", [sampleRun({ epoch: null })]],
    ["a sample with no attempt", [sampleRun({ attempt: null })]],
    ["a session with no digits", [sessionRun({ session: null })]],
    [
      "a session whose digits are a name",
      [sessionRun({ session: "my agent" })],
    ],
    ["a session with a task", [sessionRun({ task: "weather_report" })]],
    ["a session with an eval", [sessionRun({ eval_id: "eval_1" })]],
    ["a session with an attempt", [sessionRun({ attempt: 1 })]],
    ["a session an eval ended", [sessionRun({ state: "finished" })]],
    ["a row with no call", [sampleRun({ calls: 0 })]],
    ["more rejected than calls", [sampleRun({ calls: 2, rejected: 3 })]],
    ["more errors than calls", [sampleRun({ calls: 2, errors: 3 })]],
    [
      "a call counted as both rejected and an error",
      [sampleRun({ calls: 2, rejected: 1, terminated: 1, errors: 1 })],
    ],
    ["a judging time below zero", [sampleRun({ judging_time: -1 })]],
    ["a last call that is no time", [sampleRun({ last_call: "lately" })]],
    ["a number that is no count", [sampleRun({ number: 0 })]],
    ["one number twice", [sampleRun({ number: 1 }), sessionRun({ number: 1 })]],
  ])("rejects samples and sessions with %s", async (_, runs) => {
    const body = { ...RUNS, total: 9, runs };
    server.use(http.get("*/api/runs", () => HttpResponse.json(body)));
    await expect(apiServer().getRuns()).rejects.toBeInstanceOf(
      UnexpectedResponseError
    );
  });

  it("rejects more samples and sessions than the server says there have been, or than it holds", async () => {
    for (const body of [
      { ...RUNS, total: 2 },
      { ...RUNS, capacity: 2 },
    ]) {
      server.use(http.get("*/api/runs", () => HttpResponse.json(body)));
      await expect(apiServer().getRuns()).rejects.toBeInstanceOf(
        UnexpectedResponseError
      );
    }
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
          sessionCall({ call_id: null, stage: null }),
          sampleCall({ number: 9, mark: "reject" }),
          refusedCall({ reason: "other", mark: null }),
        ],
      },
      { ...ENDED_CALLS, total: 0, calls: [] },
    ]) {
      server.use(http.get("*/api/calls/recent", () => HttpResponse.json(body)));
      await expect(apiServer().getEndedCalls()).resolves.toEqual(body);
    }
  });

  it.each([
    ["a name it doesn't know", [{ ...sampleCall(), named_by: "cookie" }]],
    ["a sample's call with a session", [sampleCall({ session: "997d1260" })]],
    ["a sample's call with no epoch", [sampleCall({ epoch: null })]],
    ["a sample's call with no attempt", [sampleCall({ attempt: null })]],
    [
      "a session that is not 8 hex digits",
      [sessionCall({ session: "rm -rf" })],
    ],
    ["a session's call with a task", [sessionCall({ task: "weather_report" })]],
    ["no one's call with a session", [refusedCall({ session: "997d1260" })]],
    ["no one's call with an eval", [refusedCall({ eval_id: "eval_1" })]],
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
      { ...ENDED_CALLS, capacity: 3 },
    ]) {
      server.use(http.get("*/api/calls/recent", () => HttpResponse.json(body)));
      await expect(apiServer().getEndedCalls()).rejects.toBeInstanceOf(
        UnexpectedResponseError
      );
    }
  });

  it("rejects more tasks than the server says it holds", async () => {
    const body = { total: 1, tasks: [evalTask(), fileTask()] };
    server.use(http.get("*/api/tasks", () => HttpResponse.json(body)));
    await expect(apiServer().getTasks()).rejects.toBeInstanceOf(
      UnexpectedResponseError
    );
  });

  it.each([
    ["a kind it doesn't know", [{ ...recentEvent(), kind: "modify" }]],
    ["a decision with no stage", [recentEvent({ stage: null })]],
    ["a decision with no judging time", [recentEvent({ judging_time: null })]],
    [
      "a decision with a judging time below zero",
      [recentEvent({ judging_time: -1 })],
    ],
    ["an error with a decider", [recentError("busy", { decided_by: "gate" })]],
    [
      "an error with a judging time",
      [recentError("busy", { judging_time: 1 })],
    ],
    [
      "an error with a monitor's score",
      [recentError("busy", { monitors: [{ path: "m", score: 0.5 }] })],
    ],
    ["two events of one number", [recentEvent(), recentEvent()]],
    ["a decision with a reason", [recentEvent({ reason: "busy" })]],
    ["an error with no reason", [recentError("busy", { reason: null })]],
    ["an error with a stage", [recentError("busy", { stage: "tool_call" })]],
    [
      "a score that is no number",
      [{ ...recentEvent(), monitors: [{ path: "m", score: "high" }] }],
    ],
    ["a time that is none", [recentEvent({ at: "soon" })]],
  ])("rejects recent events with %s", async (_, events) => {
    const body = { ...RECENT_EVENTS, total: events.length, events };
    server.use(
      http.get("*/api/decisions/recent", () => HttpResponse.json(body))
    );
    await expect(apiServer().getRecentEvents()).rejects.toBeInstanceOf(
      UnexpectedResponseError
    );
  });

  it.each([
    ["more events than there have been", { total: 2 }],
    ["more events than it holds", { capacity: 2 }],
    ["no time it began", { since: null }],
  ])("rejects recent events with %s", async (_, fields) => {
    const body = { ...RECENT_EVENTS, ...fields };
    server.use(
      http.get("*/api/decisions/recent", () => HttpResponse.json(body))
    );
    await expect(apiServer().getRecentEvents()).rejects.toBeInstanceOf(
      UnexpectedResponseError
    );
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
