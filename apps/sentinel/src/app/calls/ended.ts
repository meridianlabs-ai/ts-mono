import type { EndedCall } from "../../types/api-types";
import { heldNote as held } from "../overview/marked";

/** Said where older calls have made way: "The latest 500 of 1,234 calls." */
export const heldNote = (kept: number, total: number): string | undefined =>
  held(kept, total, "call");

/** What a call came to, as text: "proceed", or "not judged". */
export const outcomeText = (call: EndedCall): string =>
  call.outcome ?? "not judged";

/** The four things a call comes to, to pick from in the column's filter. */
export const OUTCOMES: readonly string[] = [
  "proceed",
  "reject",
  "terminate",
  "not judged",
];

/**
 * Why a call wasn't judged, in the server's word; null for a judged call and
 * where the server has no word of its own for it.
 */
export const reasonText = (call: EndedCall): string | null =>
  call.outcome === null && call.reason !== null && call.reason !== "other"
    ? call.reason
    : null;

const COUNTED_AS: Record<NonNullable<EndedCall["mark"]>, string> = {
  reject: "reject",
  terminate: "terminate",
  errors: "error",
};

/** What the Calls chart counts a call as, to pick from in the column's filter. */
export const COUNTED: readonly string[] = Object.values(COUNTED_AS);

/** What the Calls chart counts a call as; null where it marks nothing. */
export const countedText = (call: EndedCall): string | null =>
  call.mark === null ? null : COUNTED_AS[call.mark];

/** Where a call's page is, in the app. */
export const callPath = (number: number): string => `/calls/${number}`;
