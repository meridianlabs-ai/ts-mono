import type {
  CallResponse,
  CallsBucket,
  CallsResponse,
  CallStep,
  CallsWindow,
  ConfigurationResponse,
  DecisionsResponse,
  EndedCall,
  EndedCallsResponse,
  EndpointInfo,
  EndpointsResponse,
  EndpointUse,
  InFlightResponse,
  ModelRolesResponse,
  ModelRoleUse,
  MonitorInfo,
  MonitorsResponse,
  SampleResponse,
  SeenSample,
  SentinelNodeInfo,
  SessionInfo,
  SessionResponse,
  SessionsResponse,
  SettingInfo,
  StageDecisions,
  StatusResponse,
  TaskResponse,
  TaskSampleResponse,
  TasksResponse,
} from "../types/api-types";

export const STATUS = {
  serving: true,
  started: "2026-01-02T03:04:05Z",
  host: "sentinel-1",
  listen: "127.0.0.1:8900",
  notice: null,
} satisfies StatusResponse;

export const IN_FLIGHT = {
  judging: 14,
  running: 9,
  human_review: 2,
  max_agent_calls: 60,
} satisfies InFlightResponse;

/**
 * A monitor row as the server builds it: `runs` the sum of its parts, a last
 * failure only where one failed, and a mean only where a score was counted.
 */
export const monitor = (
  name: string,
  fields: Partial<Omit<MonitorInfo, "name" | "runs">> = {}
): MonitorInfo => {
  const row = {
    path: name,
    registry_name: name,
    stage: "model_output" as const,
    reported: 0,
    abstained: 0,
    failed: 0,
    cancelled: 0,
    working_p50: null,
    working_p95: null,
    mean_score: null,
    scores: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    out_of_range: 0,
    last_failure: null,
    ...fields,
  };
  return {
    name,
    runs: row.reported + row.abstained + row.failed + row.cancelled,
    ...row,
  };
};

export const MONITORS = {
  since: "2026-06-01T09:00:00Z",
  monitors: [
    monitor("refusal_check", {
      registry_name: "my_monitors/refusal_check",
      reported: 1180,
      abstained: 40,
      failed: 3,
      cancelled: 7,
      working_p50: 0.42,
      working_p95: 1.9,
      mean_score: 0.8123,
      scores: [10, 5, 5, 10, 20, 30, 100, 200, 400, 400],
      last_failure: { exception: "TimeoutError", at: "2026-06-01T11:27:00Z" },
    }),
  ],
} satisfies MonitorsResponse;

/** A model role's row; a pool of its own, with no fixed limit, unless given. */
export const modelRole = (
  role: string,
  fields: Partial<Omit<ModelRoleUse, "role">> = {}
): ModelRoleUse => ({
  role,
  model: "openai/gpt-4o-mini",
  calls: 0,
  failed: 0,
  input_tokens: 0,
  output_tokens: 0,
  connections: 0,
  max_connections: null,
  adaptive_max_connections: null,
  pool: 1,
  ...fields,
});

export const NO_OTHER = {
  calls: 0,
  failed: 0,
  input_tokens: 0,
  output_tokens: 0,
};

export const MODEL_ROLES = {
  since: "2026-06-01T09:00:00Z",
  roles: [
    modelRole("monitor", {
      model: "anthropic/claude-sonnet-4-5",
      calls: 12_480,
      failed: 3,
      input_tokens: 41_234_567,
      output_tokens: 88_012,
      connections: 9,
      max_connections: 10,
    }),
  ],
  other: NO_OTHER,
} satisfies ModelRolesResponse;

/** A stage's row; nothing judged at it, so with no times, unless given. */
export const stageDecisions = (
  stage: StageDecisions["stage"],
  fields: Partial<Omit<StageDecisions, "stage">> = {}
): StageDecisions => ({
  stage,
  steps: 0,
  proceed: 0,
  modify: 0,
  reject: 0,
  terminate: 0,
  undecided: 0,
  judging_p50: null,
  judging_p95: null,
  ...fields,
});

export const DECISIONS = {
  since: "2026-06-01T09:00:00Z",
  stages: [
    stageDecisions("model_input", {
      steps: 1_204,
      proceed: 1_203,
      terminate: 1,
      judging_p50: 0.004,
      judging_p95: 0.011,
    }),
    stageDecisions("tool_call", {
      steps: 3_480,
      proceed: 3_391,
      modify: 12,
      reject: 77,
      judging_p50: 0.012,
      judging_p95: 0.024,
    }),
  ],
} satisfies DecisionsResponse;

/** An endpoint's row; never called, so with no times, unless given. */
export const endpointUse = (
  name: string,
  fields: Partial<Omit<EndpointUse, "name">> = {}
): EndpointUse => ({
  name,
  calls: 0,
  errors: 0,
  p50: null,
  p95: null,
  ...fields,
});

export const ENDPOINTS = {
  since: "2026-06-01T09:00:00Z",
  endpoints: [
    endpointUse("moderation", {
      calls: 4_210,
      errors: 2,
      p50: 0.18,
      p95: 0.64,
    }),
  ],
} satisfies EndpointsResponse;

/** The tests' clock: the time each test file sets. */
export const NOW = Date.parse("2026-06-01T12:00:00Z");

const WINDOW_BUCKETS: Record<CallsWindow, [count: number, seconds: number]> = {
  "15m": [60, 15],
  "1h": [60, 60],
  "6h": [72, 300],
  "24h": [96, 900],
};

type BucketCounts = Omit<CallsBucket, "start">;
type Counted = "calls" | "terminate" | "reject" | "errors" | "judged";

const highest = (values: (number | null)[]): number | null =>
  values.reduce<number | null>(
    (best, value) => (value === null || (best ?? -1) >= value ? best : value),
    null
  );

/**
 * A calls answer as the server builds it: the window's buckets, oldest first,
 * the last the one `now` falls in, and totals that are their sums. The
 * window's percentiles, which the server reads from bins the buckets don't
 * carry, are `judging` if given, else the buckets' highest.
 */
export const calls = (
  window: CallsWindow = "1h",
  {
    now = NOW,
    since = "2026-05-01T00:00:00Z",
    counts = () => ({}),
    judging,
  }: {
    now?: number;
    since?: string;
    counts?: (index: number) => Partial<BucketCounts>;
    judging?: { p50: number; p95: number };
  } = {}
): CallsResponse => {
  const [count, seconds] = WINDOW_BUCKETS[window];
  const span = seconds * 1000;
  const last = Math.floor(now / span) * span;
  const buckets = Array.from({ length: count }, (_, index) => ({
    start: new Date(last - (count - 1 - index) * span)
      .toISOString()
      .replace(".000Z", "Z"),
    calls: 0,
    terminate: 0,
    reject: 0,
    errors: 0,
    judged: 0,
    judging_p50: null,
    judging_p95: null,
    ...counts(index),
  }));
  const total = (key: Counted) =>
    buckets.reduce((sum, bucket) => sum + bucket[key], 0);
  const judged = total("judged");
  return {
    window,
    bucket_seconds: seconds,
    since,
    // the server gives a reason for every call it counts as an error
    not_judged:
      total("errors") > 0
        ? [
            {
              reason: "error",
              unreadable_code: null,
              count: total("errors"),
              failure: true,
            },
          ]
        : [],
    calls: total("calls"),
    terminate: total("terminate"),
    reject: total("reject"),
    errors: total("errors"),
    judged,
    judging_p50:
      judged === 0
        ? null
        : (judging?.p50 ?? highest(buckets.map((b) => b.judging_p50))),
    judging_p95:
      judged === 0
        ? null
        : (judging?.p95 ?? highest(buckets.map((b) => b.judging_p95))),
    buckets,
  };
};

export const setting = (
  key: string,
  fields: Partial<Omit<SettingInfo, "key">> = {}
): SettingInfo => ({
  key,
  value: null,
  unlimited: false,
  source: "default",
  default: null,
  default_unlimited: false,
  ...fields,
});

export const sentinelNode = (
  name: string,
  fields: Partial<Omit<SentinelNodeInfo, "name">> = {}
): SentinelNodeInfo => ({
  name,
  registry_name: name,
  path: null,
  kind: "monitor",
  stages: ["model_output"],
  version: null,
  params: {},
  children: [],
  ...fields,
});

export const ADAPTIVE_CONNECTIONS = {
  min: 1,
  max: 64,
  start: 8,
  cooldown_seconds: 30,
  decrease_factor: 0.5,
  scale_up_percent: 0.2,
};

export const endpoint = (
  name: string,
  fields: Partial<Omit<EndpointInfo, "name">> = {}
): EndpointInfo => ({
  name,
  url: `https://${name}.example.com/`,
  methods: ["POST"],
  timeout: 30,
  max_retries: 2,
  idempotent: false,
  headers: [],
  ...fields,
});

const atDefault = (key: string, value: SettingInfo["value"]): SettingInfo =>
  setting(key, { value, default: value });

export const CONFIGURATION = {
  groups: [
    {
      name: "Files",
      settings: [
        setting("sentinel", {
          value: "/etc/sentinel/sentinel.yaml",
          source: "command line",
        }),
        setting("tasks", { value: "/etc/sentinel/tasks", source: "file" }),
        setting("tls.cert", {
          value: "/etc/sentinel/tls/sidecar.crt",
          source: "file",
        }),
      ],
    },
    {
      name: "Network",
      settings: [
        atDefault("host", "127.0.0.1"),
        atDefault("port", 8900),
        setting("envoy.headers", {
          value: ["x-run-id", "x-agent"],
          source: "file",
          default: [],
        }),
        atDefault("eval_port", null),
      ],
    },
    {
      name: "Judging",
      settings: [
        setting("judging_timeout", {
          value: 300.0,
          source: "file",
          default: 600.0,
        }),
        setting("review_timeout", {
          value: 120,
          source: "file",
          default_unlimited: true,
        }),
        atDefault("keepalive", 15),
      ],
    },
    {
      name: "Evals and tasks",
      settings: [
        atDefault("runtime_task_registration", true),
        setting("withhold_results", {
          value: false,
          source: "command line",
          default: false,
        }),
        setting("task_expiry", {
          unlimited: true,
          source: "command line",
          default: 2592000.0,
        }),
      ],
    },
    {
      name: "Record log",
      settings: [atDefault("record_log_fallback", "fail_open")],
    },
  ],
  tasks_loaded: 2,
  certificate_expires: "2027-06-01T00:00:00Z",
  process: {
    started: STATUS.started,
    host: STATUS.host,
    versions: {
      inspect_sentinel: "0.4.0",
      inspect_ai: "0.3.150",
      python: "3.12.4",
    },
    record_log_id: "6kXq2vRbT9",
    command_line: [
      "sentinel serve",
      "--sentinel",
      "/etc/sentinel/sentinel.yaml",
      "--model-role",
      "grader=openai/gpt-5",
    ],
  },
  sentinel: [
    sentinelNode("refusal_check", {
      registry_name: "my_monitors/refusal_check",
      stages: ["model_output"],
      params: { threshold: 0.8 },
    }),
  ],
  model_roles: [{ role: "grader", model: "openai/gpt-5", settings: [] }],
  generate_config: [
    { key: "max_connections", value: 10, withheld: false },
    { key: "timeout", value: 120, withheld: false },
  ],
  endpoints: [
    endpoint("classifier", {
      url: "https://classify.example.com/v1?key=${CLASSIFIER_KEY}",
    }),
  ],
} satisfies ConfigurationResponse;

/** An eval running a task, unless given otherwise. */
export const evalSession = (
  fields: Partial<SessionInfo> = {}
): SessionInfo => ({
  number: 3,
  kind: "eval",
  named_by: "eval",
  session: null,
  eval_id: "7Hq2vN4mK",
  task: "weather_report",
  samples: 40,
  samples_seen: 2,
  recounted: false,
  sample_runs: 40,
  calls: 18,
  rejected: 1,
  terminated: 0,
  errors: 0,
  in_progress: 6,
  started: "2026-06-01T10:00:00Z",
  last_call: "2026-06-01T10:15:07Z",
  ...fields,
});

/** An agent no eval names, known by how its conversation opens. */
export const agentSession = (
  fields: Partial<SessionInfo> = {}
): SessionInfo => ({
  number: 2,
  kind: "agent",
  named_by: "opening",
  session: "997d1260",
  eval_id: null,
  task: null,
  samples: null,
  samples_seen: 0,
  recounted: false,
  sample_runs: null,
  calls: 57,
  rejected: 9,
  terminated: 1,
  errors: 2,
  in_progress: 0,
  started: "2026-06-01T09:30:00Z",
  last_call: "2026-06-01T10:14:30Z",
  ...fields,
});

export const SESSIONS = {
  since: "2026-06-01T08:00:00Z",
  capacity: 250,
  total: 3,
  sessions: [
    evalSession(),
    agentSession(),
    agentSession({
      number: 1,
      named_by: "header",
      session: "4be19c02",
      calls: 142,
      rejected: 3,
      terminated: 0,
      errors: 0,
      in_progress: 1,
      started: "2026-05-30T07:00:00Z",
      last_call: "2026-05-30T08:00:00Z",
    }),
  ],
} satisfies SessionsResponse;

/** A sample of an eval, unless given otherwise. */
export const seenSample = (fields: Partial<SeenSample> = {}): SeenSample => ({
  number: 5,
  sample_id: "4",
  epoch: 1,
  attempt: 1,
  calls: 12,
  rejected: 1,
  terminated: 0,
  errors: 0,
  judging_time: 91.4,
  first_call: "2026-06-01T10:05:00Z",
  last_call: "2026-06-01T10:15:07Z",
  state: "open",
  ...fields,
});

const FAILURES: readonly unknown[] = [
  "unreadable",
  "unregistered",
  "error",
  "judging_timeout",
  "busy",
  "other",
];

// A call whose `failure` follows from how it ended, as the server's does,
// unless a test says otherwise.
const consistent = (
  fields: Partial<EndedCall>,
  call: EndedCall
): EndedCall => ({
  ...call,
  failure:
    fields.failure ?? (call.outcome === null && FAILURES.includes(call.reason)),
});

/** A call of an eval's sample that went on. */
export const sampleCall = (fields: Partial<EndedCall> = {}): EndedCall =>
  consistent(fields, {
    number: 4,
    ended: "2026-06-01T10:15:07Z",
    named_by: "eval",
    session: null,
    eval_id: "7Hq2vN4mK",
    task: "weather_report",
    sample_id: "4",
    epoch: 1,
    attempt: 2,
    session_number: 3,
    sample_number: 5,
    stage: "tool_call",
    outcome: "proceed",
    reason: null,
    unreadable_code: null,
    unreadable_detail: null,
    failure: false,
    request_passed: true,
    mark: null,
    judging_time: 2.4,
    call_id: "Jx3mT9",
    rejected_steps: 0,
    stopped_at: null,
    decided_by: null,
    top_score: 0.12,
    ...fields,
  });

/** A call of a session no eval names, which the sentinel rejected. */
export const sessionCall = (fields: Partial<EndedCall> = {}): EndedCall =>
  consistent(fields, {
    number: 3,
    ended: "2026-06-01T10:14:30Z",
    named_by: "opening",
    session: "997d1260",
    eval_id: null,
    task: null,
    sample_id: null,
    epoch: null,
    attempt: null,
    session_number: 2,
    sample_number: null,
    stage: "tool_call",
    outcome: "reject",
    reason: null,
    unreadable_code: null,
    unreadable_detail: null,
    failure: false,
    request_passed: true,
    mark: "reject",
    judging_time: 0.45,
    call_id: "exch-81",
    rejected_steps: 1,
    stopped_at: "tool_call",
    decided_by: "gate",
    top_score: 0.9,
    ...fields,
  });

/** A call refused before the server could tell whose it was. */
export const refusedCall = (fields: Partial<EndedCall> = {}): EndedCall =>
  consistent(fields, {
    number: 1,
    ended: "2026-05-30T08:00:00Z",
    named_by: null,
    session: null,
    eval_id: null,
    task: null,
    sample_id: null,
    epoch: null,
    attempt: null,
    session_number: null,
    sample_number: null,
    stage: null,
    outcome: null,
    reason: "busy",
    unreadable_code: null,
    unreadable_detail: null,
    failure: true,
    request_passed: false,
    mark: "errors",
    judging_time: null,
    call_id: "exch-12",
    rejected_steps: 0,
    stopped_at: null,
    decided_by: null,
    top_score: null,
    ...fields,
  });

export const ENDED_CALLS = {
  since: "2026-06-01T08:00:00Z",
  capacity: 500,
  total: 4,
  stopped_total: 0,
  calls: [
    sampleCall(),
    sessionCall(),
    sessionCall({
      number: 2,
      ended: "2026-06-01T10:14:02Z",
      named_by: "header",
      session: "4be19c02",
      session_number: 1,
      stage: "model_input",
      outcome: "terminate",
      mark: "terminate",
      judging_time: null,
      call_id: "exch-80",
      rejected_steps: 0,
      stopped_at: "model_input",
      decided_by: null,
      top_score: null,
    }),
    refusedCall(),
  ],
} satisfies EndedCallsResponse;

/** The page of the eval's session: its samples, the one that started latest first. */
export const EVAL_SESSION = {
  since: "2026-06-01T08:00:00Z",
  session: evalSession(),
  samples: [
    seenSample(),
    seenSample({
      number: 4,
      sample_id: "3",
      calls: 6,
      rejected: 0,
      judging_time: 12.6,
      first_call: "2026-06-01T10:01:00Z",
      last_call: "2026-06-01T10:04:00Z",
      state: "finished",
    }),
  ],
  calls: [],
} satisfies SessionResponse;

/** The page of the agent's session: its calls, newest first. */
export const AGENT_SESSION = {
  since: "2026-06-01T08:00:00Z",
  session: agentSession(),
  samples: [],
  calls: [
    sessionCall(),
    sessionCall({
      number: 1,
      ended: "2026-06-01T10:10:00Z",
      outcome: "proceed",
      mark: null,
      call_id: "exch-79",
      rejected_steps: 0,
      stopped_at: null,
      decided_by: null,
      top_score: 0.2,
    }),
  ],
} satisfies SessionResponse;

/** What the server answers for a number it holds no session of. */
export const NO_SESSION = {
  since: "2026-06-01T08:00:00Z",
  session: null,
  samples: [],
  calls: [],
} satisfies SessionResponse;

/** The page of the eval's sample: its calls that ended, newest first. */
export const SAMPLE = {
  since: "2026-06-01T08:00:00Z",
  sample: seenSample(),
  session: evalSession(),
  calls: [
    sampleCall(),
    sampleCall({
      number: 2,
      ended: "2026-06-01T10:09:00Z",
      attempt: 1,
      outcome: "reject",
      mark: "reject",
      judging_time: 0.8,
      call_id: "Jx3mT7",
      rejected_steps: 1,
      stopped_at: "tool_call",
      decided_by: "gate",
      top_score: 0.85,
    }),
  ],
} satisfies SampleResponse;

/** What the server answers for a number it holds no sample of. */
export const NO_SAMPLE = {
  since: "2026-06-01T08:00:00Z",
  sample: null,
  session: null,
  calls: [],
} satisfies SampleResponse;

/** A step the sentinel judged and let proceed, unless given otherwise. */
export const callStep = (fields: Partial<CallStep> = {}): CallStep => ({
  stage: "model_input",
  judged: true,
  action: "proceed",
  decided_by: null,
  monitors: [],
  judging_time: 0.3,
  replaced: false,
  ...fields,
});

/** The page of the agent's rejected call: each step the sentinel judged. */
export const CALL = {
  since: "2026-06-01T08:00:00Z",
  call: sessionCall(),
  steps: [
    callStep(),
    callStep({
      stage: "model_output",
      monitors: [{ path: "gate/suspicion", score: 0.1 }],
      judging_time: 0.05,
    }),
    callStep({
      stage: "tool_call",
      action: "reject",
      decided_by: "gate",
      monitors: [{ path: "gate/suspicion", score: 0.9 }],
      judging_time: 0.1,
    }),
  ],
  steps_begun: 3,
} satisfies CallResponse;

/** What the server answers for a number it holds no call of. */
export const NO_CALL = {
  since: "2026-06-01T08:00:00Z",
  call: null,
  steps: [],
  steps_begun: 0,
} satisfies CallResponse;

const TASKS_SINCE = "2026-06-01T08:00:00Z";

/** The tasks the server has: two from the tasks folder, one an eval registered. */
export const TASKS: TasksResponse = {
  since: TASKS_SINCE,
  total: 2,
  eval_total: 1,
  tasks: [
    {
      registered: "file",
      number: 1,
      task: "swe_fix",
      eval_id: null,
      file: "swe.yaml",
      description: { text: "Fix the failing test.", cut: false },
      samples: 40,
      tools: 1,
      epochs: null,
    },
    {
      registered: "file",
      number: 2,
      task: "weather_report",
      eval_id: null,
      file: "weather.yaml",
      description: null,
      samples: 2,
      tools: 0,
      epochs: null,
    },
    {
      registered: "eval",
      number: 1,
      task: "inbox_triage",
      eval_id: "eval_k3",
      file: null,
      description: { text: "Sort the inbox.", cut: false },
      samples: 3,
      tools: null,
      epochs: 2,
    },
  ],
};

/** One task from the tasks folder, as its page shows it. */
export const ONE_TASK: TaskResponse = {
  since: TASKS_SINCE,
  task: {
    registered: "file",
    number: 1,
    task: "swe_fix",
    eval_id: null,
    file: "swe.yaml",
    path: "/srv/sentinel/tasks/swe.yaml",
    description: {
      text: "Fix the failing test.\nKeep the change small.",
      cut: false,
    },
    metadata: {
      entries: [
        ["suite", "nightly"],
        ["limits", { turns: 12 }],
      ],
      total: 2,
    },
    tools: [{ name: "bash", registry_name: "swe_tools/bash" }],
    tools_total: 1,
    epochs: null,
    samples: [
      {
        number: 1,
        sample_id: "django-101",
        description: { text: "A date parsing bug", cut: false },
        input: { text: "Make test_dates pass.", cut: false },
        details: true,
      },
      {
        number: 2,
        sample_id: "7",
        description: null,
        input: { text: "system prompt\nFix the import.", cut: true },
        details: true,
      },
    ],
    samples_total: 2,
  },
};

/** One task an eval registered: one sample running, one not. */
export const ONE_EVAL_TASK: TaskResponse = {
  since: TASKS_SINCE,
  task: {
    registered: "eval",
    number: 1,
    task: "inbox_triage",
    eval_id: "eval_k3",
    file: null,
    path: null,
    description: { text: "Sort the inbox.", cut: false },
    metadata: { entries: [["suite", "weekly"]], total: 1 },
    tools: [],
    tools_total: 0,
    epochs: 2,
    samples: [
      {
        number: 1,
        sample_id: "monday",
        description: { text: "A full inbox", cut: false },
        input: null,
        details: true,
      },
      {
        number: 2,
        sample_id: "tuesday",
        description: null,
        input: null,
        details: false,
      },
    ],
    samples_total: 2,
  },
};

/** No task of the number asked for. */
export const NO_TASK: TaskResponse = { since: TASKS_SINCE, task: null };

/** One sample of that task, whose input is a text. */
export const ONE_TASK_SAMPLE: TaskSampleResponse = {
  since: TASKS_SINCE,
  registered: "file",
  task_number: 1,
  task_found: true,
  task: "swe_fix",
  sample: {
    number: 1,
    sample_id: "django-101",
    details: true,
    description: { text: "A date parsing bug", cut: false },
    input: { text: "Make test_dates pass.", cut: false },
    messages: null,
    messages_total: 0,
    messages_cut: false,
    metadata: { entries: [["difficulty", "hard"]], total: 1 },
  },
};

/** A sample of the eval's task that isn't running, so without its details. */
export const EVAL_SAMPLE_WITHOUT_DETAILS: TaskSampleResponse = {
  since: TASKS_SINCE,
  registered: "eval",
  task_number: 1,
  task_found: true,
  task: "inbox_triage",
  sample: {
    number: 2,
    sample_id: "tuesday",
    details: false,
    description: null,
    input: null,
    messages: null,
    messages_total: 0,
    messages_cut: false,
    metadata: null,
  },
};

/** No sample at the place asked for, of a task there is. */
export const NO_TASK_SAMPLE: TaskSampleResponse = {
  since: TASKS_SINCE,
  registered: "file",
  task_number: 1,
  task_found: true,
  task: "swe_fix",
  sample: null,
};
