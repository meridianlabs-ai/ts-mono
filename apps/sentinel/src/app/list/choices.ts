import type {
  EndedCall,
  RecentEvent,
  SeenRun,
  StageName,
} from "../../types/api-types";

// Each list is the keys of a record over the server's own type, so that a
// value the server gains fails to compile here until it is offered too.
const keys = <Key extends string>(record: Record<Key, true>): string[] =>
  Object.keys(record);

/** The stages a step can be of. */
export const STAGES: readonly string[] = keys<StageName>({
  model_input: true,
  model_output: true,
  tool_call: true,
  tool_result: true,
});

/** Who a call or a row can be from. */
export const CLIENTS: readonly string[] = ["eval", "agent"];

/** The states a sample or a session can be in. */
export const STATES: readonly string[] = keys<SeenRun["state"]>({
  open: true,
  terminated: true,
  finished: true,
});

/** The server's words for why an event's call wasn't judged, but for `error`, which says no more than the row's type. */
export const EVENT_REASONS: readonly string[] = keys<
  Exclude<NonNullable<RecentEvent["reason"]>, "error">
>({
  judging_timeout: true,
  busy: true,
});

/** The server's words for why a call wasn't judged, but for `other`. */
export const CALL_REASONS: readonly string[] = keys<
  Exclude<NonNullable<EndedCall["reason"]>, "other">
>({
  unreadable: true,
  unregistered: true,
  judging_timeout: true,
  client_timeout: true,
  error: true,
  provider_error: true,
  cut_off: true,
  replaced_attempt: true,
  cancelled: true,
  result_under_review: true,
  expired: true,
  busy: true,
  completed: true,
  terminated: true,
});
