import type { EndedCall } from "../../types/api-types";
import type { Tally } from "../list/ListPage";
import { heldTally as held } from "../overview/marked";

import { STAGE_NAME } from "./steps";

/** Said where older calls have made way: "Latest 500 of 1,234 calls". */
export const heldTally = (kept: number, total: number): Tally | undefined =>
  held(kept, total, "call");

/** How a call ended, as the lists and the call's page say it. */
export type Outcome =
  "proceed" | "step rejected" | "reject" | "terminate" | "error" | "not judged";

// Each outcome with a short line explaining it, mildest first: the order a
// list sorts them in.
const OUTCOME_HELP: Record<Outcome, string> = {
  proceed: "The call went ahead",
  "step rejected":
    "The call went ahead, but the sentinel rejected one or more of its steps",
  reject: "The sentinel rejected the call",
  terminate:
    "The sentinel stopped the run at this call, or the run was stopped or ended before the call arrived or while the call was still open",
  error: "The sentinel couldn't judge the call",
  "not judged": "The call ended before the sentinel finished judging it",
};

/** The ways a call ends, to pick from in the column's filter. */
export const OUTCOMES: readonly Outcome[] = [
  "proceed",
  "step rejected",
  "reject",
  "terminate",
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
  if (call.outcome === null)
    return call.mark === "errors" ? "error" : "not judged";
  return call.mark === "reject" ? "step rejected" : "proceed";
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
  return outcome === "step rejected" && call.rejected_steps > 1
    ? `${call.rejected_steps} steps rejected`
    : outcome;
};

/** One outcome's short explanation, for a hover tip. */
export const outcomeTip = (call: EndedCall): string =>
  OUTCOME_HELP[outcomeOf(call)];

const REASON: Record<
  Exclude<NonNullable<EndedCall["reason"]>, "other">,
  string
> = {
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
