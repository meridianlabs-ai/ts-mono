import { ApiError } from "@tsmono/util";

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
  FileTaskInfo,
  GenerateSettingInfo,
  GenerateValue,
  InFlightResponse,
  ModelRoleInfo,
  ModelRolesResponse,
  ModelRoleUse,
  ModelUse,
  MonitorFailureInfo,
  MonitorInfo,
  MonitorScoreInfo,
  MonitorsResponse,
  ProcessInfo,
  RecentEvent,
  RecentEventsResponse,
  SampleResponse,
  SeenSample,
  SentinelChildrenInfo,
  SentinelNodeInfo,
  SessionInfo,
  SessionResponse,
  SessionsResponse,
  SettingGroup,
  SettingInfo,
  SettingValue,
  StageDecisions,
  StageName,
  StatusResponse,
  VersionsInfo,
} from "../types/api-types";

import type { SentinelUiApi } from "./api";

/** The server answered, but not with the shape the app expects. */
export class UnexpectedResponseError extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isNullableString = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

const isStatusResponse = (value: unknown): value is StatusResponse =>
  isRecord(value) &&
  typeof value.serving === "boolean" &&
  typeof value.started === "string" &&
  typeof value.host === "string" &&
  typeof value.listen === "string" &&
  isNullableString(value.notice);

const isSettingValue = (value: unknown): value is SettingValue =>
  value === null ||
  typeof value === "boolean" ||
  typeof value === "number" ||
  typeof value === "string" ||
  (Array.isArray(value) && value.every((item) => typeof item === "string"));

const isSettingInfo = (value: unknown): value is SettingInfo =>
  isRecord(value) &&
  typeof value.key === "string" &&
  isSettingValue(value.value) &&
  typeof value.unlimited === "boolean" &&
  (value.source === null ||
    value.source === "file" ||
    value.source === "command line" ||
    value.source === "default") &&
  isSettingValue(value.default) &&
  typeof value.default_unlimited === "boolean";

const isSettingGroup = (value: unknown): value is SettingGroup =>
  isRecord(value) &&
  typeof value.name === "string" &&
  Array.isArray(value.settings) &&
  value.settings.every(isSettingInfo);

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isVersionsInfo = (value: unknown): value is VersionsInfo =>
  isRecord(value) &&
  typeof value.inspect_sentinel === "string" &&
  typeof value.inspect_ai === "string" &&
  typeof value.python === "string";

const isProcessInfo = (value: unknown): value is ProcessInfo =>
  isRecord(value) &&
  typeof value.started === "string" &&
  typeof value.host === "string" &&
  isVersionsInfo(value.versions) &&
  isNullableString(value.record_log_id) &&
  (value.command_line === null || isStringList(value.command_line));

const STAGES: readonly unknown[] = [
  "model_input",
  "model_output",
  "tool_call",
  "tool_result",
] satisfies StageName[];

const isSentinelChildrenInfo = (
  value: unknown
): value is SentinelChildrenInfo =>
  isRecord(value) &&
  typeof value.param === "string" &&
  Array.isArray(value.nodes) &&
  value.nodes.every(isSentinelNodeInfo);

// A param's value is any JSON the record log's `start` entry holds, so a
// record is all a node's params need to be.
const isSentinelNodeInfo = (value: unknown): value is SentinelNodeInfo =>
  isRecord(value) &&
  typeof value.name === "string" &&
  typeof value.registry_name === "string" &&
  (value.kind === null ||
    value.kind === "monitor" ||
    value.kind === "protocol") &&
  (value.stages === null ||
    (Array.isArray(value.stages) &&
      value.stages.every((stage) => STAGES.includes(stage)))) &&
  (value.version === null || Number.isInteger(value.version)) &&
  isRecord(value.params) &&
  !Array.isArray(value.params) &&
  Array.isArray(value.children) &&
  value.children.every(isSentinelChildrenInfo);

const isModelRoleInfo = (value: unknown): value is ModelRoleInfo =>
  isRecord(value) &&
  typeof value.role === "string" &&
  typeof value.model === "string";

const isGenerateValue = (value: unknown): value is GenerateValue =>
  value === null ||
  typeof value === "boolean" ||
  typeof value === "number" ||
  isStringList(value) ||
  (isRecord(value) &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === "number"));

const isGenerateSettingInfo = (value: unknown): value is GenerateSettingInfo =>
  isRecord(value) &&
  typeof value.key === "string" &&
  isGenerateValue(value.value) &&
  typeof value.withheld === "boolean";

const isEndpointInfo = (value: unknown): value is EndpointInfo =>
  isRecord(value) &&
  typeof value.name === "string" &&
  typeof value.url === "string" &&
  isStringList(value.methods) &&
  typeof value.timeout === "number" &&
  typeof value.max_retries === "number" &&
  typeof value.idempotent === "boolean" &&
  isStringList(value.headers);

const isNullableList = <T>(
  value: unknown,
  isItem: (item: unknown) => item is T
): value is T[] | null =>
  value === null || (Array.isArray(value) && value.every(isItem));

const isFileTaskInfo = (value: unknown): value is FileTaskInfo =>
  isRecord(value) &&
  typeof value.task === "string" &&
  typeof value.samples === "number" &&
  Number.isInteger(value.samples) &&
  value.samples >= 0;

// Every field is required: the app ships with the server it talks to, so an
// answer that lacks one is the wrong shape, not an older server to humour.
const isConfigurationResponse = (
  value: unknown
): value is ConfigurationResponse =>
  isRecord(value) &&
  Array.isArray(value.groups) &&
  value.groups.every(isSettingGroup) &&
  (value.tasks_loaded === null || typeof value.tasks_loaded === "number") &&
  Array.isArray(value.tasks) &&
  value.tasks.every(isFileTaskInfo) &&
  isNullableString(value.certificate_expires) &&
  isProcessInfo(value.process) &&
  Array.isArray(value.sentinel) &&
  value.sentinel.every(isSentinelNodeInfo) &&
  isNullableList(value.model_roles, isModelRoleInfo) &&
  isNullableList(value.generate_config, isGenerateSettingInfo) &&
  Array.isArray(value.endpoints) &&
  value.endpoints.every(isEndpointInfo);

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

// The limit is at least 1 (the server has no setting for no limit), so the
// strip can always divide by it.
const isInFlightResponse = (value: unknown): value is InFlightResponse =>
  isRecord(value) &&
  isCount(value.judging) &&
  isCount(value.running) &&
  isCount(value.human_review) &&
  isCount(value.max_agent_calls) &&
  value.max_agent_calls >= 1;

const isTime = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

const isSeconds = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

// The server reads both percentiles from the same bins, so they are null
// exactly when no call was judged, and p50 never passes p95.
const hasJudgingTime = (value: Record<string, unknown>): boolean =>
  isCount(value.judged) &&
  isCount(value.calls) &&
  value.judged <= value.calls &&
  (value.judged === 0
    ? value.judging_p50 === null && value.judging_p95 === null
    : isSeconds(value.judging_p50) &&
      isSeconds(value.judging_p95) &&
      value.judging_p50 <= value.judging_p95);

// A call is counted once, with at most one of the three marks, so a bucket's
// marks never outnumber its calls; only calls are judged.
const isCallsBucket = (value: unknown): value is CallsBucket =>
  isRecord(value) &&
  isTime(value.start) &&
  isCount(value.calls) &&
  isCount(value.terminate) &&
  isCount(value.reject) &&
  isCount(value.errors) &&
  value.terminate + value.reject + value.errors <= value.calls &&
  hasJudgingTime(value);

type Counted = Pick<
  CallsResponse,
  "calls" | "terminate" | "reject" | "errors" | "judged"
>;
const COUNTED: (keyof Counted)[] = [
  "calls",
  "terminate",
  "reject",
  "errors",
  "judged",
];

// The buckets come oldest first with none missing, and the window's totals
// are their sums; the chart's x-axis and legend rely on both. The judging
// fields are required: the app ships with the server it talks to.
const isCallsResponse = (
  value: unknown,
  window: CallsWindow
): value is CallsResponse => {
  if (
    !isRecord(value) ||
    value.window !== window ||
    !hasJudgingTime(value) ||
    !isCount(value.bucket_seconds) ||
    value.bucket_seconds === 0 ||
    !isTime(value.since) ||
    !Array.isArray(value.buckets) ||
    value.buckets.length === 0 ||
    !value.buckets.every(isCallsBucket)
  ) {
    return false;
  }
  const step = value.bucket_seconds * 1000;
  const buckets = value.buckets;
  const contiguous = buckets.every(
    (bucket, i) =>
      i === 0 ||
      Date.parse(bucket.start) - Date.parse(buckets[i - 1]?.start ?? "") ===
        step
  );
  return (
    contiguous &&
    COUNTED.every(
      (key) =>
        value[key] === buckets.reduce((sum, bucket) => sum + bucket[key], 0)
    )
  );
};

const DECIDED = [
  "proceed",
  "modify",
  "reject",
  "terminate",
  "undecided",
] as const;

// Each step is counted once, under what was decided of it, so `steps` is the
// sum of the five. Both percentiles come from one row's bins, so they are
// null together, exactly where no step was judged, and p50 never passes p95.
const isStageDecisions = (value: unknown): value is StageDecisions => {
  if (
    !isRecord(value) ||
    !STAGES.includes(value.stage) ||
    !isCount(value.steps)
  ) {
    return false;
  }
  let decided = 0;
  for (const key of DECIDED) {
    const count = value[key];
    if (!isCount(count)) return false;
    decided += count;
  }
  const { judging_p50: p50, judging_p95: p95 } = value;
  return (
    value.steps === decided &&
    (value.steps === 0
      ? p50 === null && p95 === null
      : isSeconds(p50) && isSeconds(p95) && p50 <= p95)
  );
};

// A stage has one row.
const isDecisionsResponse = (value: unknown): value is DecisionsResponse =>
  isRecord(value) &&
  isTime(value.since) &&
  Array.isArray(value.stages) &&
  value.stages.every(isStageDecisions) &&
  new Set(value.stages.map((row) => row.stage)).size === value.stages.length;

const isMonitorScoreInfo = (value: unknown): value is MonitorScoreInfo =>
  isRecord(value) &&
  typeof value.path === "string" &&
  (value.score === null ||
    (typeof value.score === "number" && Number.isFinite(value.score)));

const ERROR_REASONS: readonly unknown[] = ["error", "judging_timeout", "busy"];

// A number the server gives a session, a sample or a call, from 1; null where
// it holds none to name.
const isNullableNumber = (value: unknown): value is number | null =>
  value === null || (isCount(value) && value >= 1);

// A decision is a step's: it has a stage and a judging time. An error is a
// call's, so it has a reason and none of a step's fields.
const isRecentEvent = (value: unknown): value is RecentEvent => {
  if (
    !isRecord(value) ||
    !isCount(value.number) ||
    !isNullableNumber(value.call_number) ||
    !isTime(value.at) ||
    !isNullableString(value.decided_by) ||
    !isNullableString(value.call_id) ||
    !Array.isArray(value.monitors) ||
    !value.monitors.every(isMonitorScoreInfo)
  ) {
    return false;
  }
  if (value.kind === "error") {
    return (
      value.stage === null &&
      ERROR_REASONS.includes(value.reason) &&
      value.decided_by === null &&
      value.monitors.length === 0 &&
      value.judging_time === null
    );
  }
  return (
    (value.kind === "reject" || value.kind === "terminate") &&
    STAGES.includes(value.stage) &&
    value.reason === null &&
    isSeconds(value.judging_time)
  );
};

// The server holds no more than its capacity, of all there have been, and
// numbers each event once, which the rows are keyed by.
const isRecentEventsResponse = (
  value: unknown
): value is RecentEventsResponse =>
  isRecord(value) &&
  isTime(value.since) &&
  isCount(value.capacity) &&
  isCount(value.total) &&
  Array.isArray(value.events) &&
  value.events.every(isRecentEvent) &&
  value.events.length <= value.capacity &&
  value.events.length <= value.total &&
  new Set(value.events.map((event) => event.number)).size ===
    value.events.length;

const SESSION = /^[0-9a-f]{8}$/;
const RUN_STATES: readonly unknown[] = ["open", "terminated", "finished"];

// What a row's calls came to. A call is counted as rejected, terminated or an
// error at most once, so the three together are no more than the calls.
const isCounted = (value: Record<string, unknown>): boolean =>
  isCount(value.calls) &&
  isCount(value.rejected) &&
  isCount(value.terminated) &&
  isCount(value.errors) &&
  value.rejected + value.terminated + value.errors <= value.calls;

// An eval's session is named by its eval and task, each null where the server
// did not send it; it may have had no call yet. An agent's has only the
// digits that tell it apart, has no samples, and is known from its first
// call to end.
const isSessionInfo = (value: unknown): value is SessionInfo => {
  if (
    !isRecord(value) ||
    !isCount(value.number) ||
    value.number < 1 ||
    !isCounted(value) ||
    !isCount(value.calls) ||
    !isCount(value.samples_seen) ||
    typeof value.recounted !== "boolean" ||
    !isTime(value.started) ||
    (value.last_call === null ? value.calls !== 0 : !isTime(value.last_call))
  ) {
    return false;
  }
  if (value.kind === "eval") {
    return (
      value.named_by === "eval" &&
      value.session === null &&
      isNullableString(value.eval_id) &&
      isNullableString(value.task) &&
      (value.samples === null || isCount(value.samples)) &&
      (value.sample_runs === null || isCount(value.sample_runs)) &&
      isCount(value.in_progress)
    );
  }
  return (
    value.kind === "agent" &&
    (value.named_by === "header" || value.named_by === "opening") &&
    typeof value.session === "string" &&
    SESSION.test(value.session) &&
    value.eval_id === null &&
    value.task === null &&
    value.samples === null &&
    value.samples_seen === 0 &&
    !value.recounted &&
    value.sample_runs === null &&
    isCount(value.in_progress) &&
    value.calls >= 1
  );
};

const numberedOnce = (rows: { number: number }[]): boolean =>
  new Set(rows.map((row) => row.number)).size === rows.length;

// The server holds no more than its capacity of each kind, of all there have
// been, and numbers each session once, which the rows are keyed by and
// opened by.
const isSessionsResponse = (value: unknown): value is SessionsResponse =>
  isRecord(value) &&
  isTime(value.since) &&
  isCount(value.capacity) &&
  isCount(value.total) &&
  Array.isArray(value.sessions) &&
  value.sessions.every(isSessionInfo) &&
  value.sessions.length <= 2 * value.capacity &&
  value.sessions.length <= value.total &&
  numberedOnce(value.sessions);

// A sample is listed from the first of its calls to end.
const isSeenSample = (value: unknown): value is SeenSample =>
  isRecord(value) &&
  isCount(value.number) &&
  value.number >= 1 &&
  isNullableString(value.sample_id) &&
  isCount(value.epoch) &&
  isCount(value.attempt) &&
  isCounted(value) &&
  isCount(value.calls) &&
  value.calls >= 1 &&
  isSeconds(value.judging_time) &&
  isTime(value.first_call) &&
  isTime(value.last_call) &&
  RUN_STATES.includes(value.state);

const CALL_STAGES: readonly unknown[] = [
  "model_input",
  "model_output",
  "tool_call",
  "tool_result",
];
const OUTCOMES: readonly unknown[] = ["proceed", "reject", "terminate"];
const REASONS: readonly unknown[] = [
  "unreadable",
  "unregistered",
  "judging_timeout",
  "client_timeout",
  "error",
  "provider_error",
  "cut_off",
  "replaced_attempt",
  "cancelled",
  "result_under_review",
  "expired",
  "busy",
  "completed",
  "terminated",
  "other",
];
const CALL_MARKS: readonly unknown[] = ["terminate", "errors", "reject"];

// Whose a call was: a sample's, an agent's session's, or no one's, where
// every part is null. The session's number is null too where the server no
// longer held the session as the call ended.
const isNamed = (value: Record<string, unknown>): boolean => {
  if (
    !isNullableNumber(value.session_number) ||
    (value.session_number !== null && value.named_by === null) ||
    !isNullableNumber(value.sample_number) ||
    (value.sample_number !== null && value.named_by !== "eval")
  ) {
    return false;
  }
  if (value.named_by === "eval") {
    return (
      value.session === null &&
      isNullableString(value.eval_id) &&
      isNullableString(value.task) &&
      isNullableString(value.sample_id) &&
      isCount(value.epoch) &&
      isCount(value.attempt)
    );
  }
  return (
    (value.named_by === null
      ? value.session === null
      : (value.named_by === "header" || value.named_by === "opening") &&
        typeof value.session === "string" &&
        SESSION.test(value.session)) &&
    value.eval_id === null &&
    value.task === null &&
    value.sample_id === null &&
    value.epoch === null &&
    value.attempt === null
  );
};

// A call was decided or it was not judged, so it has an outcome or a reason
// and never both. Its mark follows from them as the Calls chart counts it: a
// terminate is marked so, and only a call that was not judged is an error.
const isEndedCall = (value: unknown): value is EndedCall =>
  isRecord(value) &&
  isCount(value.number) &&
  value.number >= 1 &&
  isTime(value.ended) &&
  isNamed(value) &&
  (value.stage === null || CALL_STAGES.includes(value.stage)) &&
  (value.outcome === null
    ? REASONS.includes(value.reason)
    : OUTCOMES.includes(value.outcome) && value.reason === null) &&
  (value.mark === null || CALL_MARKS.includes(value.mark)) &&
  (value.outcome === "terminate") === (value.mark === "terminate") &&
  (value.mark !== "errors" || value.outcome === null) &&
  (value.outcome !== "reject" || value.mark === "reject") &&
  (value.judging_time === null ||
    (isSeconds(value.judging_time) && value.outcome !== null)) &&
  isNullableString(value.call_id);

// The server holds no more than its capacity, of all that have ended, and
// numbers each call once, which the rows are keyed by.
const isEndedCallsResponse = (value: unknown): value is EndedCallsResponse =>
  isRecord(value) &&
  isTime(value.since) &&
  isCount(value.capacity) &&
  isCount(value.total) &&
  Array.isArray(value.calls) &&
  value.calls.every(isEndedCall) &&
  value.calls.length <= value.capacity &&
  value.calls.length <= value.total &&
  new Set(value.calls.map((call) => call.number)).size === value.calls.length;

const SCORE_BINS = 10;

const isMonitorFailureInfo = (value: unknown): value is MonitorFailureInfo =>
  isRecord(value) && typeof value.exception === "string" && isTime(value.at);

// Each run is counted once, however it ended, so `runs` is the sum of the
// four; a failure is counted and kept as the last together. Both percentiles
// come from one row's bins, so they are null together and p50 never passes
// p95. Scores outside 0 to 1 are brought into it before the mean is taken, so
// the mean lies within 0 to 1 and is null exactly when no score was counted.
const isMonitorInfo = (value: unknown): value is MonitorInfo => {
  if (
    !isRecord(value) ||
    typeof value.name !== "string" ||
    typeof value.path !== "string" ||
    typeof value.registry_name !== "string" ||
    !STAGES.includes(value.stage) ||
    !isCount(value.runs) ||
    !isCount(value.reported) ||
    !isCount(value.abstained) ||
    !isCount(value.failed) ||
    !isCount(value.cancelled) ||
    !isCount(value.out_of_range) ||
    !Array.isArray(value.scores) ||
    value.scores.length !== SCORE_BINS ||
    !value.scores.every(isCount)
  ) {
    return false;
  }
  const scored = value.scores.reduce((sum: number, n: number) => sum + n, 0);
  const { working_p50: p50, working_p95: p95, mean_score: mean } = value;
  return (
    value.runs ===
      value.reported + value.abstained + value.failed + value.cancelled &&
    scored <= value.reported &&
    value.out_of_range <= value.reported &&
    (p50 === null
      ? p95 === null
      : isSeconds(p50) && isSeconds(p95) && p50 <= p95) &&
    (scored === 0
      ? mean === null
      : typeof mean === "number" && mean >= 0 && mean <= 1) &&
    (value.failed === 0
      ? value.last_failure === null
      : isMonitorFailureInfo(value.last_failure))
  );
};

const isMonitorsResponse = (value: unknown): value is MonitorsResponse =>
  isRecord(value) &&
  isTime(value.since) &&
  Array.isArray(value.monitors) &&
  value.monitors.every(isMonitorInfo);

// Failures are among the calls.
const hasUse = (value: Record<string, unknown>): boolean =>
  isCount(value.calls) &&
  isCount(value.failed) &&
  isCount(value.input_tokens) &&
  isCount(value.output_tokens) &&
  value.failed <= value.calls;

const isModelUse = (value: unknown): value is ModelUse =>
  isRecord(value) && hasUse(value);

// Any whole number: the server passes on the limit the operator set, so a
// mistyped 0 or below is shown as it is rather than blanking the table.
const isLimit = (value: unknown): value is number | null =>
  value === null || Number.isInteger(value);

// A pool that adapts has no fixed limit, so the two limits are never both set.
const isModelRoleUse = (value: unknown): value is ModelRoleUse =>
  isRecord(value) &&
  hasUse(value) &&
  typeof value.role === "string" &&
  typeof value.model === "string" &&
  isCount(value.connections) &&
  isLimit(value.max_connections) &&
  isLimit(value.adaptive_max_connections) &&
  (value.max_connections === null || value.adaptive_max_connections === null) &&
  isCount(value.pool) &&
  value.pool >= 1;

// Pools are numbered from 1 in the order of the roles, and roles of one pool
// share its connections and whether it adapts. Each row's own fixed limit is
// shown, so roles of one pool needn't agree on it. Roles are named once each,
// as the configuration names them.
const hasConsistentPools = (roles: ModelRoleUse[]): boolean => {
  const pools = new Map<number, ModelRoleUse>();
  const names = new Set<string>();
  for (const role of roles) {
    if (names.has(role.role)) return false;
    names.add(role.role);
    const first = pools.get(role.pool);
    if (first === undefined) {
      if (role.pool !== pools.size + 1) return false;
      pools.set(role.pool, role);
    } else if (
      first.connections !== role.connections ||
      first.adaptive_max_connections !== role.adaptive_max_connections
    ) {
      return false;
    }
  }
  return true;
};

// A host the server doesn't count has neither roles nor other calls, so the
// two are null together.
const isModelRolesResponse = (value: unknown): value is ModelRolesResponse =>
  isRecord(value) &&
  isTime(value.since) &&
  (value.roles === null
    ? value.other === null
    : Array.isArray(value.roles) &&
      value.roles.every(isModelRoleUse) &&
      hasConsistentPools(value.roles) &&
      isModelUse(value.other));

// Errors are among the calls. Both times are read from one row's bins, so
// they are null together, where no call was sent and returned or raised, and
// p50 never passes p95. A row with calls may still have no times, as when
// every call was cancelled or refused before it was sent.
const isEndpointUse = (value: unknown): value is EndpointUse =>
  isRecord(value) &&
  typeof value.name === "string" &&
  isCount(value.calls) &&
  isCount(value.errors) &&
  value.errors <= value.calls &&
  (value.p50 === null
    ? value.p95 === null
    : isSeconds(value.p50) && isSeconds(value.p95) && value.p50 <= value.p95);

// Each endpoint is named once, as the configuration names them. A host the
// server doesn't count has no rows: null, not empty.
const isEndpointsResponse = (value: unknown): value is EndpointsResponse =>
  isRecord(value) &&
  isTime(value.since) &&
  isNullableList(value.endpoints, isEndpointUse) &&
  (value.endpoints === null ||
    new Set(value.endpoints.map((endpoint) => endpoint.name)).size ===
      value.endpoints.length);

// The page of one session: an eval's samples or an agent's calls, and neither
// where the server holds no session of that number.
const isSessionResponse = (
  value: unknown,
  number: number
): value is SessionResponse => {
  if (
    !isRecord(value) ||
    !isTime(value.since) ||
    !Array.isArray(value.samples) ||
    !value.samples.every(isSeenSample) ||
    !numberedOnce(value.samples) ||
    !Array.isArray(value.calls) ||
    !value.calls.every(isEndedCall) ||
    !numberedOnce(value.calls)
  ) {
    return false;
  }
  if (value.session === null) {
    return value.samples.length === 0 && value.calls.length === 0;
  }
  return (
    isSessionInfo(value.session) &&
    value.session.number === number &&
    (value.session.kind === "eval"
      ? value.calls.length === 0
      : value.samples.length === 0 &&
        value.calls.every((call) => call.session_number === number))
  );
};

// The page of one sample: the sample, the eval's session where the server
// still holds it, and the sample's calls; none of them where the server holds
// no sample of that number.
const isSampleResponse = (
  value: unknown,
  number: number
): value is SampleResponse => {
  if (
    !isRecord(value) ||
    !isTime(value.since) ||
    !Array.isArray(value.calls) ||
    !value.calls.every(isEndedCall) ||
    !numberedOnce(value.calls)
  ) {
    return false;
  }
  if (value.sample === null) {
    return value.session === null && value.calls.length === 0;
  }
  return (
    isSeenSample(value.sample) &&
    value.sample.number === number &&
    (value.session === null ||
      (isSessionInfo(value.session) && value.session.kind === "eval")) &&
    value.calls.every((call) => call.sample_number === number)
  );
};

const STEP_ACTIONS: readonly unknown[] = [
  "proceed",
  "modify",
  "reject",
  "terminate",
];

// A step the sentinel judged has how long that took, and its decision where
// a protocol made one. One it began and didn't judge has only its stage.
const isCallStep = (value: unknown): value is CallStep => {
  if (
    !isRecord(value) ||
    !CALL_STAGES.includes(value.stage) ||
    !isNullableString(value.decided_by) ||
    !Array.isArray(value.monitors) ||
    !value.monitors.every(isMonitorScoreInfo)
  ) {
    return false;
  }
  if (value.judged !== true) {
    return (
      value.judged === false &&
      value.action === null &&
      value.decided_by === null &&
      value.monitors.length === 0 &&
      value.judging_time === null
    );
  }
  return (
    (value.action === null
      ? value.decided_by === null
      : STEP_ACTIONS.includes(value.action)) &&
    (value.judging_time === null || isSeconds(value.judging_time))
  );
};

// The page of one call: the call and the steps the server kept of it, which
// are no more than those it began; neither where the server holds no call of
// that number.
const isCallResponse = (
  value: unknown,
  number: number
): value is CallResponse => {
  if (
    !isRecord(value) ||
    !isTime(value.since) ||
    !Array.isArray(value.steps) ||
    !value.steps.every(isCallStep) ||
    !isCount(value.steps_begun) ||
    value.steps.length > value.steps_begun
  ) {
    return false;
  }
  if (value.call === null) return value.steps_begun === 0;
  return isEndedCall(value.call) && value.call.number === number;
};

export const apiServer = (customFetch?: typeof fetch): SentinelUiApi => {
  const fetchFn = customFetch ?? fetch;

  const getJson = async <T>(
    path: string,
    isT: (value: unknown) => value is T
  ): Promise<T> => {
    const response = await fetchFn(path, { credentials: "same-origin" });
    if (!response.ok) {
      throw new ApiError(
        response.status,
        response.statusText || `Request failed: ${response.status}`
      );
    }
    const body: unknown = await response.json().catch(() => {
      throw new UnexpectedResponseError(`Response from ${path} is not JSON`);
    });
    if (!isT(body)) {
      throw new UnexpectedResponseError(
        `Unexpected response shape from ${path}`
      );
    }
    return body;
  };

  return {
    getStatus: () => getJson("api/status", isStatusResponse),
    getConfiguration: () =>
      getJson("api/configuration", isConfigurationResponse),
    getInFlight: () => getJson("api/in-flight", isInFlightResponse),
    getCalls: (window) =>
      getJson(`api/calls?window=${window}`, (body) =>
        isCallsResponse(body, window)
      ),
    getDecisions: () => getJson("api/decisions", isDecisionsResponse),
    getRecentEvents: () =>
      getJson("api/decisions/recent", isRecentEventsResponse),
    getSessions: () => getJson("api/sessions", isSessionsResponse),
    getSession: (number) =>
      getJson(`api/session?number=${number}`, (body) =>
        isSessionResponse(body, number)
      ),
    getSample: (number) =>
      getJson(`api/sample?number=${number}`, (body) =>
        isSampleResponse(body, number)
      ),
    getCall: (number) =>
      getJson(`api/call?number=${number}`, (body) =>
        isCallResponse(body, number)
      ),
    getEndedCalls: () => getJson("api/calls/recent", isEndedCallsResponse),
    getMonitors: () => getJson("api/monitors", isMonitorsResponse),
    getModelRoles: () => getJson("api/model-roles", isModelRolesResponse),
    getEndpoints: () => getJson("api/endpoints", isEndpointsResponse),
  };
};
