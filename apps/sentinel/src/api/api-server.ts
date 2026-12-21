import { ApiError } from "@tsmono/util";

import type {
  CallsWindow,
  GenerateValue,
  SettingValue,
  UiCalls,
  UiCallsBucket,
  UiConfiguration,
  UiEndpoint,
  UiEndpoints,
  UiEndpointUse,
  UiGenerateSetting,
  UiInFlight,
  UiModelRole,
  UiModelRoles,
  UiModelRoleUse,
  UiModelUse,
  UiMonitor,
  UiMonitorFailure,
  UiMonitors,
  UiProcess,
  UiSentinelChildren,
  UiSentinelNode,
  UiSetting,
  UiSettingGroup,
  UiStage,
  UiStatus,
  UiVersions,
} from "../types/api-types";

import type { SentinelUiApi } from "./api";

/** The server answered, but not with the shape the app expects. */
export class UnexpectedResponseError extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isNullableString = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

const isUiStatus = (value: unknown): value is UiStatus =>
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

const isUiSetting = (value: unknown): value is UiSetting =>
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

const isUiSettingGroup = (value: unknown): value is UiSettingGroup =>
  isRecord(value) &&
  typeof value.name === "string" &&
  Array.isArray(value.settings) &&
  value.settings.every(isUiSetting);

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isUiVersions = (value: unknown): value is UiVersions =>
  isRecord(value) &&
  typeof value.inspect_sentinel === "string" &&
  typeof value.inspect_ai === "string" &&
  typeof value.python === "string";

const isUiProcess = (value: unknown): value is UiProcess =>
  isRecord(value) &&
  typeof value.started === "string" &&
  typeof value.host === "string" &&
  isUiVersions(value.versions) &&
  isNullableString(value.record_log_id) &&
  (value.command_line === null || isStringList(value.command_line));

const STAGES: readonly unknown[] = [
  "model_input",
  "model_output",
  "tool_call",
  "tool_result",
] satisfies UiStage[];

const isUiSentinelChildren = (value: unknown): value is UiSentinelChildren =>
  isRecord(value) &&
  typeof value.param === "string" &&
  Array.isArray(value.nodes) &&
  value.nodes.every(isUiSentinelNode);

// A param's value is any JSON the record log's `start` entry holds, so a
// record is all a node's params need to be.
const isUiSentinelNode = (value: unknown): value is UiSentinelNode =>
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
  value.children.every(isUiSentinelChildren);

const isUiModelRole = (value: unknown): value is UiModelRole =>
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

const isUiGenerateSetting = (value: unknown): value is UiGenerateSetting =>
  isRecord(value) &&
  typeof value.key === "string" &&
  isGenerateValue(value.value) &&
  typeof value.withheld === "boolean";

const isUiEndpoint = (value: unknown): value is UiEndpoint =>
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
const isUiConfiguration = (value: unknown): value is UiConfiguration =>
  isRecord(value) &&
  Array.isArray(value.groups) &&
  value.groups.every(isUiSettingGroup) &&
  (value.tasks_loaded === null || typeof value.tasks_loaded === "number") &&
  isNullableString(value.certificate_expires) &&
  isUiProcess(value.process) &&
  Array.isArray(value.sentinel) &&
  value.sentinel.every(isUiSentinelNode) &&
  isNullableList(value.model_roles, isUiModelRole) &&
  isNullableList(value.generate_config, isUiGenerateSetting) &&
  Array.isArray(value.endpoints) &&
  value.endpoints.every(isUiEndpoint);

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

// The limit is at least 1 (the server has no setting for no limit), so the
// strip can always divide by it.
const isUiInFlight = (value: unknown): value is UiInFlight =>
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
const isUiCallsBucket = (value: unknown): value is UiCallsBucket =>
  isRecord(value) &&
  isTime(value.start) &&
  isCount(value.calls) &&
  isCount(value.terminate) &&
  isCount(value.reject) &&
  isCount(value.errors) &&
  value.terminate + value.reject + value.errors <= value.calls &&
  hasJudgingTime(value);

type Counted = Pick<
  UiCalls,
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
const isUiCalls = (value: unknown, window: CallsWindow): value is UiCalls => {
  if (
    !isRecord(value) ||
    value.window !== window ||
    !hasJudgingTime(value) ||
    !isCount(value.bucket_seconds) ||
    value.bucket_seconds === 0 ||
    !isTime(value.since) ||
    !Array.isArray(value.buckets) ||
    value.buckets.length === 0 ||
    !value.buckets.every(isUiCallsBucket)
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

const SCORE_BINS = 10;

const isUiMonitorFailure = (value: unknown): value is UiMonitorFailure =>
  isRecord(value) && typeof value.exception === "string" && isTime(value.at);

// Each run is counted once, however it ended, so `runs` is the sum of the
// four; a failure is counted and kept as the last together. Both percentiles
// come from one row's bins, so they are null together and p50 never passes
// p95. Scores outside 0 to 1 are brought into it before the mean is taken, so
// the mean lies within 0 to 1 and is null exactly when no score was counted.
const isUiMonitor = (value: unknown): value is UiMonitor => {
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
      : isUiMonitorFailure(value.last_failure))
  );
};

const isUiMonitors = (value: unknown): value is UiMonitors =>
  isRecord(value) &&
  isTime(value.since) &&
  Array.isArray(value.monitors) &&
  value.monitors.every(isUiMonitor);

// Failures are among the calls.
const hasUse = (value: Record<string, unknown>): boolean =>
  isCount(value.calls) &&
  isCount(value.failed) &&
  isCount(value.input_tokens) &&
  isCount(value.output_tokens) &&
  value.failed <= value.calls;

const isUiModelUse = (value: unknown): value is UiModelUse =>
  isRecord(value) && hasUse(value);

// Any whole number: the server passes on the limit the operator set, so a
// mistyped 0 or below is shown as it is rather than blanking the table.
const isLimit = (value: unknown): value is number | null =>
  value === null || Number.isInteger(value);

// A pool that adapts has no fixed limit, so the two limits are never both set.
const isUiModelRoleUse = (value: unknown): value is UiModelRoleUse =>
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
const hasConsistentPools = (roles: UiModelRoleUse[]): boolean => {
  const pools = new Map<number, UiModelRoleUse>();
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
const isUiModelRoles = (value: unknown): value is UiModelRoles =>
  isRecord(value) &&
  isTime(value.since) &&
  (value.roles === null
    ? value.other === null
    : Array.isArray(value.roles) &&
      value.roles.every(isUiModelRoleUse) &&
      hasConsistentPools(value.roles) &&
      isUiModelUse(value.other));

// Errors are among the calls. Both times are read from one row's bins, so
// they are null together, where no call was sent and returned or raised, and
// p50 never passes p95. A row with calls may still have no times, as when
// every call was cancelled or refused before it was sent.
const isUiEndpointUse = (value: unknown): value is UiEndpointUse =>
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
const isUiEndpoints = (value: unknown): value is UiEndpoints =>
  isRecord(value) &&
  isTime(value.since) &&
  isNullableList(value.endpoints, isUiEndpointUse) &&
  (value.endpoints === null ||
    new Set(value.endpoints.map((endpoint) => endpoint.name)).size ===
      value.endpoints.length);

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
    getStatus: () => getJson("api/status", isUiStatus),
    getConfiguration: () => getJson("api/configuration", isUiConfiguration),
    getInFlight: () => getJson("api/in-flight", isUiInFlight),
    getCalls: (window) =>
      getJson(`api/calls?window=${window}`, (body) => isUiCalls(body, window)),
    getMonitors: () => getJson("api/monitors", isUiMonitors),
    getModelRoles: () => getJson("api/model-roles", isUiModelRoles),
    getEndpoints: () => getJson("api/endpoints", isUiEndpoints),
  };
};
