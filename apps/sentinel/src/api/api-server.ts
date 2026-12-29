import { ApiError } from "@tsmono/util";

import type {
  CallResponse,
  CallsBucket,
  CallsResponse,
  CallStep,
  CallsWindow,
  ConfigurationResponse,
  CutText,
  DecisionsResponse,
  EndedCall,
  EndedCallsResponse,
  EndpointInfo,
  EndpointsResponse,
  EndpointUse,
  GenerateSettingInfo,
  GenerateValue,
  InFlightResponse,
  ListedTask,
  MetadataInfo,
  ModelRoleInfo,
  ModelRolesResponse,
  ModelRoleUse,
  ModelUse,
  MonitorFailureInfo,
  MonitorInfo,
  MonitorScoreInfo,
  MonitorsResponse,
  ProcessInfo,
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
  TaskDetail,
  TaskMessage,
  TaskResponse,
  TaskSampleDetail,
  TaskSampleInfo,
  TaskSampleResponse,
  TaskSource,
  TasksResponse,
  TaskToolInfo,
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
  isNullableString(value.path) &&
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

const isModelRoleInfo = (value: unknown): value is ModelRoleInfo =>
  isRecord(value) &&
  typeof value.role === "string" &&
  typeof value.model === "string" &&
  isNullableList(value.settings, isGenerateSettingInfo);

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

// Every field is required: the app ships with the server it talks to, so an
// answer that lacks one is the wrong shape, not an older server to humour.
const isConfigurationResponse = (
  value: unknown
): value is ConfigurationResponse =>
  isRecord(value) &&
  Array.isArray(value.groups) &&
  value.groups.every(isSettingGroup) &&
  (value.tasks_loaded === null || typeof value.tasks_loaded === "number") &&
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

// An epoch or an attempt is the eval's own number, which the server sends
// as given: any whole number a browser reads exactly, below zero too.
const isWhole = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value);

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
  if (!Array.isArray(value.not_judged)) return false;
  const notJudged: unknown[] = value.not_judged;
  let failed = 0;
  let ended = 0;
  for (const counted of notJudged) {
    if (!isRecord(counted) || !isNotJudgedCount(counted)) return false;
    if (!isCount(counted.count)) return false;
    ended += counted.count;
    if (counted.failure === true) failed += counted.count;
  }
  return (
    contiguous &&
    COUNTED.every(
      (key) =>
        value[key] === buckets.reduce((sum, bucket) => sum + bucket[key], 0)
    ) &&
    // The failed calls are the chart's errors, and no more calls were not
    // judged than there were.
    isCount(value.errors) &&
    isCount(value.calls) &&
    failed === value.errors &&
    ended <= value.calls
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

// A number the server gives a session, a sample or a call, from 1; null where
// it holds none to name.
const isNullableNumber = (value: unknown): value is number | null =>
  value === null || (isCount(value) && value >= 1);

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
  isWhole(value.epoch) &&
  isWhole(value.attempt) &&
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
// The reasons that are failures: the server refused the call, or failed
// while handling it.
const FAILURES: readonly unknown[] = [
  "unreadable",
  "unregistered",
  "error",
  "judging_timeout",
  "busy",
  "other",
];
const UNREADABLE_CODES: readonly unknown[] = [
  "body_not_json",
  "nested_too_deep",
  "no_reader",
  "malformed",
  "unparseable",
  "content_kind",
  "system_content_kind",
  "unread_field",
  "would_misread",
  "duplicate_field",
  "unsupported_feature",
  "tool_unreadable",
  "provider_kept_content",
  "multiple_choices",
  "call_arguments",
  "inspect_header",
  "history_mismatch",
  "unknown_request",
  "mode_mismatch",
  "provider_stream_error",
  "stream_malformed",
  "stream_incomplete",
  "edit_failed",
  "reply_too_large",
];
// What an unreadable call's code is about: a short name from a list the
// server holds, so nothing longer or stranger is shown.
const DETAIL = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;

// Why a call couldn't be read is said only of an unreadable call, and what
// it was about only with a code.
const hasUnreadable = (value: Record<string, unknown>): boolean =>
  (value.unreadable_code === null ||
    (value.reason === "unreadable" &&
      UNREADABLE_CODES.includes(value.unreadable_code))) &&
  (value.unreadable_detail === undefined ||
    value.unreadable_detail === null ||
    (value.unreadable_code !== null &&
      typeof value.unreadable_detail === "string" &&
      DETAIL.test(value.unreadable_detail)));

// How many calls were not judged for one reason, and whether it is a failure,
// which follows from the reason.
const isNotJudgedCount = (value: unknown): boolean =>
  isRecord(value) &&
  REASONS.includes(value.reason) &&
  hasUnreadable(value) &&
  isCount(value.count) &&
  value.count >= 1 &&
  value.failure === FAILURES.includes(value.reason);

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
      // Null where the number is larger than a browser can hold exactly.
      (value.epoch === null || isWhole(value.epoch)) &&
      (value.attempt === null || isWhole(value.attempt))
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
  hasUnreadable(value) &&
  typeof value.request_passed === "boolean" &&
  // A call failed where it was not judged for a reason that is a failure,
  // which is what the chart counts as an error.
  value.failure ===
    (value.outcome === null && FAILURES.includes(value.reason)) &&
  (value.mark === "errors") === value.failure &&
  (value.outcome !== "reject" || value.mark === "reject") &&
  (value.judging_time === null ||
    (isSeconds(value.judging_time) && value.outcome !== null)) &&
  isNullableString(value.call_id) &&
  isCount(value.rejected_steps) &&
  // The step it was first stopped at, and who decided that. A call that went
  // on names its first rejected step; one that ended as a terminate names a
  // step only where a step ended the run, whatever was rejected before.
  (value.stopped_at === null
    ? value.decided_by === null &&
      (value.rejected_steps === 0 || value.outcome === "terminate")
    : CALL_STAGES.includes(value.stopped_at) &&
      isNullableString(value.decided_by)) &&
  (value.top_score === null ||
    (typeof value.top_score === "number" && Number.isFinite(value.top_score)));

// The server holds no more than its capacity, of all that have ended, and
// numbers each call once, which the rows are keyed by.
const isEndedCallsResponse = (value: unknown): value is EndedCallsResponse =>
  isRecord(value) &&
  isTime(value.since) &&
  isCount(value.capacity) &&
  isCount(value.total) &&
  isCount(value.stopped_total) &&
  value.stopped_total <= value.total &&
  Array.isArray(value.calls) &&
  value.calls.every(isEndedCall) &&
  // the latest of any kind, and then the older ones the sentinel stopped
  value.calls.length <= 2 * value.capacity &&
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
    typeof value.replaced !== "boolean" ||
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

// A text the server may have cut, or null where there was none to send.
const isCutText = (value: unknown): value is CutText =>
  isRecord(value) &&
  typeof value.text === "string" &&
  typeof value.cut === "boolean";

const isNullableCutText = (value: unknown): value is CutText | null =>
  value === null || isCutText(value);

// Metadata is its first entries, each a key and a value, and how many there
// are in all; null where there is none.
const isNullableMetadata = (value: unknown): value is MetadataInfo | null =>
  value === null ||
  (isRecord(value) &&
    Array.isArray(value.entries) &&
    value.entries.every(
      (entry) =>
        Array.isArray(entry) &&
        entry.length === 2 &&
        typeof entry[0] === "string"
    ) &&
    isCount(value.total) &&
    value.entries.length <= value.total);

// A task's number, or a sample's place in its task: from 1.
const isPlace = (value: unknown): value is number =>
  isCount(value) && value >= 1;

const isTaskSource = (value: unknown): value is TaskSource =>
  value === "file" || value === "eval";

// What tells a task apart, on a row and on its page. A task of the tasks
// folder has a name, a file, tools and no eval; an eval's has epochs and no tools,
// and its name and its eval's id are null where the server left them out.
const isNamedTask = (value: Record<string, unknown>): boolean =>
  value.registered === "file"
    ? typeof value.task === "string" &&
      value.eval_id === null &&
      isNullableString(value.file) &&
      value.epochs === null
    : value.registered === "eval" &&
      value.file === null &&
      isNullableString(value.task) &&
      isNullableString(value.eval_id) &&
      (value.epochs === null || isPlace(value.epochs));

const isListedTask = (value: unknown): value is ListedTask =>
  isRecord(value) &&
  isNamedTask(value) &&
  isPlace(value.number) &&
  isNullableCutText(value.description) &&
  isCount(value.samples) &&
  (value.registered === "file" ? isCount(value.tools) : value.tools === null);

const rowKey = (task: ListedTask): string =>
  `${task.registered}/${task.number}`;

// The tasks listed of each kind are no more than there are of it, and each
// has its own number among its kind, which the rows are keyed by.
const isTasksResponse = (value: unknown): value is TasksResponse => {
  if (
    !isRecord(value) ||
    !isTime(value.since) ||
    !isCount(value.total) ||
    !isCount(value.eval_total) ||
    !Array.isArray(value.tasks) ||
    !value.tasks.every(isListedTask)
  ) {
    return false;
  }
  const files = value.tasks.filter((task) => task.registered === "file");
  return (
    files.length <= value.total &&
    value.tasks.length - files.length <= value.eval_total &&
    new Set(value.tasks.map(rowKey)).size === value.tasks.length
  );
};

const isTaskToolInfo = (value: unknown): value is TaskToolInfo =>
  isRecord(value) &&
  typeof value.name === "string" &&
  typeof value.registry_name === "string";

// A sample listed without its details has no description either.
const isTaskSampleInfo = (value: unknown): value is TaskSampleInfo =>
  isRecord(value) &&
  isPlace(value.number) &&
  typeof value.sample_id === "string" &&
  typeof value.details === "boolean" &&
  isNullableCutText(value.description) &&
  isNullableCutText(value.input) &&
  (value.details || (value.description === null && value.input === null));

const isTaskDetail = (value: unknown): value is TaskDetail =>
  isRecord(value) &&
  isNamedTask(value) &&
  (value.registered === "file"
    ? isNullableString(value.path)
    : value.path === null) &&
  isPlace(value.number) &&
  isNullableCutText(value.description) &&
  isNullableMetadata(value.metadata) &&
  Array.isArray(value.tools) &&
  value.tools.every(isTaskToolInfo) &&
  isCount(value.tools_total) &&
  value.tools.length <= value.tools_total &&
  (value.registered === "file" || value.tools_total === 0) &&
  Array.isArray(value.samples) &&
  value.samples.every(isTaskSampleInfo) &&
  isCount(value.samples_total) &&
  value.samples.length <= value.samples_total &&
  new Set(value.samples.map((sample) => sample.number)).size ===
    value.samples.length;

// The page of one task: the task asked for, or none.
const isTaskResponse = (
  value: unknown,
  registered: TaskSource,
  number: number
): value is TaskResponse =>
  isRecord(value) &&
  isTime(value.since) &&
  (value.task === null ||
    (isTaskDetail(value.task) &&
      value.task.registered === registered &&
      value.task.number === number));

const isTaskMessage = (value: unknown): value is TaskMessage =>
  isRecord(value) &&
  typeof value.role === "string" &&
  typeof value.text === "string";

// A sample's input is a text or chat messages, never both and never neither;
// a sample without its details has none of them.
const isTaskSampleDetail = (value: unknown): value is TaskSampleDetail => {
  if (
    !isRecord(value) ||
    !isPlace(value.number) ||
    typeof value.sample_id !== "string" ||
    typeof value.details !== "boolean" ||
    !isNullableCutText(value.description) ||
    !isNullableMetadata(value.metadata) ||
    !isCount(value.messages_total) ||
    typeof value.messages_cut !== "boolean"
  ) {
    return false;
  }
  if (!value.details) {
    return (
      value.description === null &&
      value.metadata === null &&
      value.input === null &&
      value.messages === null &&
      value.messages_total === 0 &&
      !value.messages_cut
    );
  }
  if (value.messages === null) {
    return (
      isCutText(value.input) &&
      value.messages_total === 0 &&
      !value.messages_cut
    );
  }
  return (
    value.input === null &&
    Array.isArray(value.messages) &&
    value.messages.every(isTaskMessage) &&
    value.messages.length <= value.messages_total
  );
};

// The page of one sample of a task: the sample asked for, of the task asked
// for, or none; and no sample, and no name, of a task there is none of.
const isTaskSampleResponse = (
  value: unknown,
  registered: TaskSource,
  task: number,
  number: number
): value is TaskSampleResponse => {
  if (
    !isRecord(value) ||
    !isTime(value.since) ||
    !isTaskSource(value.registered) ||
    value.registered !== registered ||
    value.task_number !== task ||
    typeof value.task_found !== "boolean" ||
    !isNullableString(value.task)
  ) {
    return false;
  }
  if (!value.task_found) return value.task === null && value.sample === null;
  if (registered === "file" && value.task === null) return false;
  return (
    value.sample === null ||
    (isTaskSampleDetail(value.sample) && value.sample.number === number)
  );
};

// A list without the rows that can't be read, so that one bad row doesn't
// hide every other. The list's own counts still say how many there are.
const withGoodRows = (
  body: unknown,
  key: string,
  isRow: (row: unknown) => boolean
): unknown => {
  if (!isRecord(body)) return body;
  const rows: unknown = body[key];
  return Array.isArray(rows)
    ? { ...body, [key]: rows.filter((row: unknown) => isRow(row)) }
    : body;
};

// Where the server answers for a task of each kind.
const TASK_ROUTE: Record<TaskSource, string> = {
  file: "api/task",
  eval: "api/eval-task",
};

/**
 * How long a request may take, from asking to the end of the answer's body,
 * before it counts as failed. A server that holds a connection open and says
 * nothing, or begins an answer and never finishes it, would otherwise leave
 * the page showing its last answer as current.
 */
export const REQUEST_TIMEOUT_MS = 10_000;

// The race, and not the signal alone, ends the wait: a body that isn't read
// from the network doesn't stop when the request is aborted.
const withinTheTimeout = async <T>(
  answer: (signal: AbortSignal) => Promise<T>
): Promise<T> => {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abort.abort();
      reject(new DOMException("The request timed out", "TimeoutError"));
    }, REQUEST_TIMEOUT_MS);
  });
  try {
    return await Promise.race([answer(abort.signal), late]);
  } finally {
    clearTimeout(timer);
  }
};

export const apiServer = (customFetch?: typeof fetch): SentinelUiApi => {
  const fetchFn = customFetch ?? fetch;

  const getJson = async <T>(
    path: string,
    isT: (value: unknown) => value is T,
    tidy: (body: unknown) => unknown = (body) => body
  ): Promise<T> => {
    const read = await withinTheTimeout(async (signal): Promise<unknown> => {
      const response = await fetchFn(path, {
        credentials: "same-origin",
        signal,
      });
      if (!response.ok) {
        throw new ApiError(
          response.status,
          response.statusText || `Request failed: ${response.status}`
        );
      }
      return response.json().catch(() => {
        throw new UnexpectedResponseError(`Response from ${path} is not JSON`);
      });
    });
    const body = tidy(read);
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
    getTasks: () =>
      getJson("api/tasks", isTasksResponse, (body) =>
        withGoodRows(body, "tasks", isListedTask)
      ),
    getTask: (registered, number) =>
      getJson(`${TASK_ROUTE[registered]}?number=${number}`, (body) =>
        isTaskResponse(body, registered, number)
      ),
    getTaskSample: (registered, task, number) =>
      getJson(
        `${TASK_ROUTE[registered]}/sample?task=${task}&number=${number}`,
        (body) => isTaskSampleResponse(body, registered, task, number)
      ),
  };
};
