import type {
  EndedCall,
  RecentEvent,
  SeenSample,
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

/** What a session, or a call's session, can be. */
export const CLIENTS: readonly string[] = ["eval", "agent"];

/** Whether a session has something in progress now. */
export const ACTIVITY: readonly string[] = ["active", "idle"];

/** Whether a decision's row opens its call's page. */
export const DETAILS: readonly string[] = ["view", "not available"];

/** The states a sample can be in. */
export const STATES: readonly string[] = keys<SeenSample["state"]>({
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
