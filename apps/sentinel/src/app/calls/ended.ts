import type {
  EndedCall,
  NotJudgedReason,
  UnreadableCode,
} from "../../types/api-types";
import type { Tally } from "../list/ListPage";
import { formatCount, plural } from "../overview/calls";
import { heldTally as held } from "../overview/marked";

import { STAGE_NAME } from "./steps";

const STOPPED_TIP =
  "The server keeps the most recent calls, and for longer the most recent calls the sentinel rejected, rejected a check of or stopped the run at. Older ones are in the record log, if the server writes one.";

/**
 * Said where older calls have made way: "Latest 500 of 1,234 calls". The
 * server also keeps, for longer, the calls the sentinel stopped, and lists
 * those after the latest: "Latest 500 of 1,234 calls, and 37 older ones the
 * sentinel rejected or stopped".
 */
export const heldTally = (
  kept: number,
  total: number,
  capacity: number
): Tally | undefined => {
  const latest = Math.min(total, capacity);
  const older = kept - latest;
  if (older <= 0) return held(kept, total, "call");
  return {
    text: `Latest ${formatCount(latest)} of ${plural(total, "call")}, and ${formatCount(older)} older ${older === 1 ? "one" : "ones"} the sentinel rejected or stopped`,
    tip: STOPPED_TIP,
  };
};

/** How a call ended, as the lists and the call's page say it. */
export type Outcome =
  | "proceed"
  | "check rejected"
  | "reject"
  | "terminate"
  | "refused"
  | "error"
  | "not judged";

// Each outcome with a short line explaining it, mildest first: the order a
// list sorts them in.
const OUTCOME_HELP: Record<Outcome, string> = {
  proceed: "The call went ahead",
  "check rejected":
    "The call went ahead, but the sentinel rejected one or more of its checks",
  reject: "The sentinel rejected the call",
  terminate:
    "The sentinel stopped the run at this call, or the run was stopped or ended before the call arrived or while the call was still open",
  refused:
    "The server turned the call away: it couldn't read the request or the reply, the request wasn't from a registered sample, the server was at its limit, or it gave no reason",
  error:
    "The sentinel raised an error or ran out of time while judging the call",
  "not judged":
    "The call ended for a reason outside the server, such as the client or the provider, before the sentinel finished judging it",
};

/** The ways a call ends, to pick from in the column's filter. */
export const OUTCOMES: readonly Outcome[] = [
  "proceed",
  "check rejected",
  "reject",
  "terminate",
  "refused",
  "error",
  "not judged",
];

/** The Outcome column's hover tip: each outcome and what it means. */
export const OUTCOMES_HELP: string = OUTCOMES.map(
  (outcome) => `${outcome}: ${OUTCOME_HELP[outcome]}.`
).join(" ");

/** How a call ended: what its row is filtered and sorted by. */
export const outcomeOf = (call: EndedCall): Outcome => {
  if (call.outcome === "terminate") return "terminate";
  if (call.outcome === "reject") return "reject";
  if (call.outcome === null) {
    if (call.mark !== "errors") return "not judged";
    return call.reason === "error" || call.reason === "judging_timeout"
      ? "error"
      : "refused";
  }
  return call.mark === "reject" ? "check rejected" : "proceed";
};

/** Where an outcome comes when a list is sorted by it. */
export const outcomeOrder = (call: EndedCall): number =>
  OUTCOMES.indexOf(outcomeOf(call));

/**
 * How a call ended, as shown: its outcome, with the count where more than
 * one step was rejected, "2 steps rejected".
 */
export const outcomeText = (call: EndedCall): string => {
  const outcome = outcomeOf(call);
  return outcome === "check rejected" && call.rejected_steps > 1
    ? `${call.rejected_steps} checks rejected`
    : outcome;
};

/** One outcome's short explanation, for a hover tip. */
export const outcomeTip = (call: EndedCall): string =>
  OUTCOME_HELP[outcomeOf(call)];

const REASON: Record<Exclude<NotJudgedReason, "other">, string> = {
  unreadable: "request or reply unreadable",
  unregistered: "request not from a registered sample",
  judging_timeout: "judging timed out",
  client_timeout: "client timed out",
  error: "sentinel error",
  provider_error: "provider error",
  cut_off: "connection cut off",
  replaced_attempt: "eval started a new attempt",
  cancelled: "eval cancelled the request",
  result_under_review: "a person is reviewing a tool result",
  expired: "request waited too long",
  busy: "server busy",
  completed: "eval ended the attempt or sample",
  terminated: "run already stopped",
};

/** Every reason a call wasn't judged, to pick from in the column's filter. */
export const REASONS: readonly string[] = Object.values(REASON);

/**
 * Why a call wasn't judged, in words; null for a judged call and where the
 * server gives no particular reason.
 */
export const reasonText = (call: EndedCall): string | null =>
  call.outcome === null && call.reason !== null && call.reason !== "other"
    ? REASON[call.reason]
    : null;

// Why a request or a reply couldn't be read, for each of the server's codes.
const UNREADABLE: Record<UnreadableCode, string> = {
  body_not_json: "the body is not a JSON object",
  nested_too_deep: "nested deeper than the server reads",
  no_reader: "no reader for this provider or API",
  malformed: "a part is missing, of the wrong type or not valid",
  unparseable: "the provider's format reader couldn't read the content",
  content_kind: "content of a kind the server doesn't read",
  system_content_kind:
    "system prompt content of a kind the server doesn't read",
  unread_field: "a field the server doesn't read",
  would_misread: "content the server would read differently from the model",
  duplicate_field: "a setting given twice, or two that can't go together",
  unsupported_feature: "an API feature the server doesn't read",
  tool_unreadable: "a tool the server can't read",
  provider_kept_content:
    "content the provider keeps and the server isn't shown",
  multiple_choices: "more than one choice in the reply",
  call_arguments: "a tool call's arguments can't be read",
  inspect_header: "Inspect's headers are missing a part or can't be read",
  history_mismatch:
    "the conversation's tool calls, results or tools don't fit together",
  unknown_request: "a reply to a request the server doesn't hold",
  mode_mismatch: "the reply isn't the kind the request asked for",
  provider_stream_error: "the reply ended in an error from the provider",
  stream_malformed: "the reply's stream doesn't follow the API",
  stream_incomplete: "the reply's stream ended early",
  edit_failed: "the sentinel's change couldn't be written into the reply",
  reply_too_large: "the reply is larger than the server holds",
};

/**
 * Why a request or reply couldn't be read, in words, with what it was about
 * in brackets where the server says: "system prompt content of a kind the
 * server doesn't read (tool_addition)".
 */
export const unreadableText = (
  code: UnreadableCode,
  detail: string | null = null
): string =>
  detail === null ? UNREADABLE[code] : `${UNREADABLE[code]} (${detail})`;

/** A reason calls weren't judged, in words, as the Overview counts them. */
export const reasonWords = (
  reason: NotJudgedReason,
  code: UnreadableCode | null
): string => {
  if (reason === "other") return "no reason given";
  return reason === "unreadable" && code !== null
    ? `unreadable: ${UNREADABLE[code]}`
    : REASON[reason];
};

/**
 * Why a call wasn't judged, as its row and its page show it: for a call the
 * server couldn't read, what exactly it couldn't read.
 */
export const reasonShown = (call: EndedCall): string | null => {
  if (call.outcome !== null || call.reason === null) return null;
  if (call.reason === "unreadable" && call.unreadable_code !== null)
    return `unreadable: ${unreadableText(call.unreadable_code, call.unreadable_detail)}`;
  return call.reason === "other" ? "no reason given" : REASON[call.reason];
};

const WHY_REFUSED: Partial<Record<NotJudgedReason, string>> = {
  unregistered: "the request isn't from a sample registered here",
  busy: "the server was already judging as many calls as it takes at once",
  other: "the server gave no reason",
};

const refusal = (call: EndedCall, at: string): string => {
  if (call.reason === "error")
    return `The sentinel raised an error while judging this call's ${at}.`;
  if (call.reason === "judging_timeout")
    return `The sentinel didn't finish judging this call's ${at} in time.`;
  if (call.reason !== "unreadable")
    return `The server refused this call at its ${at}: ${
      (call.reason === null ? undefined : WHY_REFUSED[call.reason]) ??
      "the server gave no reason"
    }.`;
  const what =
    call.unreadable_code === null
      ? ""
      : `: ${unreadableText(call.unreadable_code, call.unreadable_detail)}`;
  return `The server refused this call because it couldn't read the ${at}${what}.`;
};

/**
 * For a call that failed, a plain statement of what happened: that the
 * server refused it or the sentinel failed while judging it, at its request
 * or its reply, why, and whether the model was called. Null for any other
 * call.
 */
export const failureText = (call: EndedCall): string | null => {
  if (!call.failure || call.reason === null) return null;
  const said = refusal(call, call.request_passed ? "reply" : "request");
  // a reply to a request the server doesn't hold says nothing of the model
  if (call.unreadable_code === "unknown_request") return said;
  const model = call.request_passed
    ? "The model was called, but its reply was held back."
    : "The model was not called.";
  return `${said} ${model}`;
};

/**
 * The step a call's row names: the one where the sentinel stopped the run, or else the first
 * rejected,
 * or, for a call that wasn't judged, the last step started.
 */
export const stepOf = (call: EndedCall): EndedCall["stage"] =>
  call.stopped_at ?? (call.outcome === null ? call.stage : null);

/** Each kind of step in words, to pick from in a column's filter. */
export const STAGE_NAMES: readonly string[] = Object.values(STAGE_NAME);

/** A kind of step in words, as the call's page names it; null for none. */
export const stageText = (stage: EndedCall["stage"]): string | null =>
  stage === null ? null : STAGE_NAME[stage];

/** Where a call's page is, in the app. */
export const callPath = (number: number): string => `/calls/${number}`;
