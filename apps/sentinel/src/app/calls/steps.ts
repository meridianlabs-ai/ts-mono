import type { CallStep } from "../../types/api-types";
import { formatCount } from "../overview/calls";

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

/** Said where the sentinel began more steps of the call than the server kept. */
export const keptNote = (kept: number, begun: number): string | undefined =>
  begun <= kept
    ? undefined
    : `The first ${formatCount(kept)} of the ${formatCount(begun)} steps the sentinel began are listed.`;
