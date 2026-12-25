import type { CallStep } from "../../types/api-types";
import type { Tally } from "../list/ListPage";
import { formatCount, plural } from "../overview/calls";

/** A step of a call with where it comes among those listed, from 1. */
export interface NumberedStep extends CallStep {
  order: number;
}

/** The steps as the server lists them, each with its place. */
export const numbered = (steps: readonly CallStep[]): NumberedStep[] =>
  steps.map((step, i) => ({ ...step, order: i + 1 }));

/**
 * What the sentinel decided of a step: the action of its decision; "no
 * decision" where it judged the step and no protocol decided; and "not
 * judged" where it began the step and didn't judge it.
 */
export const decisionText = (step: CallStep): string =>
  !step.judged ? "not judged" : (step.action ?? "no decision");

/** What a step can come to, to pick from in the column's filter. */
export const DECISIONS: readonly string[] = [
  "proceed",
  "modify",
  "reject",
  "terminate",
  "no decision",
  "not judged",
];

/**
 * Said where the sentinel began more steps of the call than the server
 * kept: "First 32 of 40 steps".
 */
export const keptTally = (kept: number, begun: number): Tally | undefined =>
  begun <= kept
    ? undefined
    : {
        text: `First ${formatCount(kept)} of ${plural(begun, "step")}`,
        tip: "The server keeps the first steps the sentinel began of a call.",
      };
