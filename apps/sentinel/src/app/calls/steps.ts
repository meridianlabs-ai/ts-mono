import type { CallStep, EndedCall } from "../../types/api-types";
import type { Tally } from "../list/ListPage";
import { formatCount, plural } from "../overview/calls";

/** What a step came to, as the path marks and names it. */
export type Decision =
  "proceed" | "modify" | "reject" | "terminate" | "no decision" | "not judged";

/**
 * What the sentinel decided of a step: the action of its decision; "no
 * decision" where it judged the step and no protocol decided; and "not
 * judged" where it began the step and didn't judge it.
 */
export const decisionText = (step: CallStep): Decision =>
  !step.judged ? "not judged" : (step.action ?? "no decision");

/** Each decision as the page words it. */
export const DECISION_LABEL: Record<Decision, string> = {
  proceed: "proceed",
  modify: "modify",
  reject: "reject",
  terminate: "terminate",
  "no decision": "no decision",
  "not judged": "not judged",
};

/** A stage in words, as every page names it. */
export const STAGE_NAME: Record<CallStep["stage"], string> = {
  model_input: "Model input",
  model_output: "Model output",
  tool_call: "Tool calls",
  tool_result: "Tool results",
};

/** A stage of a call. */
export type Stage = CallStep["stage"];

/**
 * The stages in the order the sentinel checks them within one call: the
 * results of the tools the client ran since the previous reply, which this
 * request carries; the request; the reply; and the tools the reply asks for.
 */
export const STAGE_ORDER: readonly Stage[] = [
  "tool_result",
  "model_input",
  "model_output",
  "tool_call",
];

/** Each stage as the Steps card heads it. */
export const STAGE_TITLE: Record<Stage, string> = STAGE_NAME;

/** What each stage is of the call, under its name. */
export const STAGE_CAPTION: Record<Stage, string> = {
  tool_result:
    "the request carries these, from the previous reply's tool calls",
  model_input: "the request",
  model_output: "the reply",
  tool_call: "tools this reply asked for",
};

/** A step with where it comes among those the server sent, from 1. */
export interface PathStep {
  order: number;
  step: CallStep;
}

/** One stage of a call: its steps, or a sentence where it has none. */
export interface StageRow {
  stage: Stage;
  steps: PathStep[];
  /**
   * The strongest decision among the stage's steps, leaving out those of a
   * replaced reply; null where the stage has no step that counts.
   */
  strongest: Decision | null;
  /** Said in place of the steps where the stage has none. */
  empty: string | null;
}

/** A call's steps as its page draws them. */
export interface CallStages {
  stages: StageRow[];
  /**
   * The longest judging time of any step, to size each step's against; null
   * where fewer than two steps have a time, and no bar is drawn.
   */
  longest: number | null;
}

// Strongest first.
const STRENGTH: readonly Decision[] = [
  "terminate",
  "reject",
  "modify",
  "proceed",
  "no decision",
  "not judged",
];

const strongestOf = (steps: readonly PathStep[]): Decision | null => {
  const decided = steps
    .filter((at) => !at.step.replaced)
    .map((at) => decisionText(at.step));
  return STRENGTH.find((decision) => decided.includes(decision)) ?? null;
};

// What the sentinel checks at each stage, as a sentence's object.
const CHECKS: Record<Stage, string> = {
  tool_result: "tool results",
  model_input: "requests",
  model_output: "replies",
  tool_call: "tool calls",
};

// What a call didn't reach, after "before".
const BEFORE: Record<Stage, string> = {
  tool_result: "any tool result",
  model_input: "the request",
  model_output: "the reply",
  tool_call: "any tool call",
};

const place = (stage: Stage): number => STAGE_ORDER.indexOf(stage);

/** What a stage's sentence is read from, beside the steps. */
export interface StageFacts {
  /** How the call ended. */
  call: Pick<EndedCall, "outcome" | "reason" | "stage" | "stopped_at">;
  /** The stages the sentinel checks; null where that isn't known. */
  checked: ReadonlySet<Stage> | null;
  /** Whether the sentinel started more steps than the page shows. */
  cut: boolean;
}

/**
 * What a stage with no steps says. It says only what the answer proves:
 * that the sentinel doesn't check the stage; that the run was stopped, or
 * the call ended, at an earlier stage; or that the request or reply had
 * nothing of the kind. Otherwise it says only that there are no steps.
 */
export const emptyStage = (
  stage: Stage,
  steps: readonly CallStep[],
  { call, checked, cut }: StageFacts
): string => {
  // Until the server has said which stages the sentinel checks, an empty
  // stage can't be told from one it doesn't check.
  if (checked === null) return "No steps here.";
  if (!checked.has(stage))
    return `The sentinel doesn't check ${CHECKS[stage]}.`;
  // The steps are sent in the order the sentinel checked them, so only a
  // stage after the last one shown can have steps that were left out.
  const later = steps.some((step) => place(step.stage) > place(stage));
  if (cut && !later)
    return steps.length === 1
      ? "The server kept only this call's first step, and it isn't at this stage."
      : `The server kept only this call's first ${formatCount(steps.length)} steps, and none of them is at this stage.`;
  if (
    call.outcome === "terminate" &&
    call.stopped_at !== null &&
    place(call.stopped_at) < place(stage)
  )
    return `The sentinel stopped the run before it checked ${BEFORE[stage]}.`;
  if (
    call.outcome === null &&
    call.stage !== null &&
    place(call.stage) < place(stage)
  )
    return call.reason === "judging_timeout"
      ? `Judging timed out before the sentinel checked ${BEFORE[stage]}.`
      : `The call ended before the sentinel checked ${BEFORE[stage]}.`;
  if (stage === "tool_result" && (later || call.outcome !== null))
    return "The sentinel found no new tool results to check in this request.";
  if (stage === "tool_call" && call.outcome === "proceed")
    return "This reply asked for no tools.";
  return "No steps here.";
};

/**
 * A call's steps under the four stages, in the order the sentinel checks
 * them. Within a stage the steps keep the order the server sent them in,
 * which lists the steps started and not judged last.
 */
export const callStages = (
  steps: readonly CallStep[],
  facts: StageFacts
): CallStages => {
  const placed = steps.map((step, i): PathStep => ({ order: i + 1, step }));
  const times = steps.flatMap((step) =>
    step.judging_time === null ? [] : [step.judging_time]
  );
  return {
    stages: STAGE_ORDER.map((stage) => {
      const own = placed.filter((at) => at.step.stage === stage);
      return {
        stage,
        steps: own,
        strongest: strongestOf(own),
        empty: own.length === 0 ? emptyStage(stage, steps, facts) : null,
      };
    }),
    // One time has nothing to be compared with, and its bar would always
    // be full.
    longest: times.length < 2 ? null : Math.max(...times),
  };
};

/** How much of a bar a value fills, from 0 to 1, of the most it can be. */
export const share = (value: number, most: number): number =>
  most > 0 && Number.isFinite(value)
    ? Math.min(Math.max(value / most, 0), 1)
    : 0;

/**
 * Said where the sentinel began more steps of the call than the server
 * kept: "First 32 of 40 steps".
 */
export const keptTally = (kept: number, begun: number): Tally | undefined =>
  begun <= kept
    ? undefined
    : {
        text: `First ${formatCount(kept)} of ${plural(begun, "step")}`,
        tip: `The server keeps only the first ${plural(kept, "step")} of a call.`,
      };

// The order the summary counts decisions in: mildest first.
const COUNTED: readonly Exclude<Decision, "not judged">[] = [
  "proceed",
  "modify",
  "reject",
  "terminate",
  "no decision",
];

// "3 proceed", or nothing for a count of none.
const said = (count: number, what: string): string[] =>
  count === 0 ? [] : [`${formatCount(count)} ${what}`];

/**
 * A call's steps counted by what was decided, as the summary says them:
 * "3 proceed · 1 reject". A step of a replaced reply is counted only as
 * replaced, and a step that was not judged only as not judged. Null for a
 * call with no steps.
 */
export const decisionCounts = (steps: readonly CallStep[]): string | null => {
  const kept = steps.filter((step) => !step.replaced);
  const parts = [
    ...COUNTED.flatMap((decision) => {
      const count = kept.filter(
        (step) => decisionText(step) === decision
      ).length;
      return said(count, DECISION_LABEL[decision]);
    }),
    ...said(kept.filter((step) => !step.judged).length, "not judged"),
    ...said(steps.length - kept.length, "replaced"),
  ];
  return parts.length === 0 ? null : parts.join(" · ");
};

/** The most monitors the server keeps for one step. */
export const MONITORS_KEPT = 20;

/**
 * Said under a call's summary where the server kept, or may have kept, only
 * part of the call; null where it kept all of it. The answer says how many
 * steps the sentinel started, so steps left out are known. It doesn't say
 * how many monitors a step ran, so a step with the most the server keeps is
 * said only to have possibly had more.
 */
export const keptNote = (
  steps: readonly CallStep[],
  begun: number
): string | null => {
  const parts = [
    ...(begun > steps.length
      ? [
          `The server kept the first ${formatCount(steps.length)} of this call's ${plural(begun, "step")}. The counts and scores cover only those steps.`,
        ]
      : []),
    ...(steps.some((step) => step.monitors.length >= MONITORS_KEPT)
      ? [
          `The server kept ${formatCount(MONITORS_KEPT)} monitor results for one step. It may have omitted others.`,
        ]
      : []),
  ];
  return parts.length === 0 ? null : parts.join(" ");
};

/** A monitor with the highest score it gave at any step of a call. */
export interface TopScore {
  path: string;
  score: number;
}

/**
 * Each monitor's highest score across a call's steps, highest first and
 * then by name. Steps of a replaced reply are left out, as are monitors
 * that gave no score.
 */
export const topScores = (steps: readonly CallStep[]): TopScore[] => {
  const highest = new Map<string, number>();
  for (const step of steps) {
    if (step.replaced) continue;
    for (const monitor of step.monitors) {
      if (monitor.score === null) continue;
      const known = highest.get(monitor.path);
      if (known === undefined || monitor.score > known)
        highest.set(monitor.path, monitor.score);
    }
  }
  return Array.from(highest, ([path, score]) => ({ path, score })).sort(
    (a, b) => b.score - a.score || a.path.localeCompare(b.path)
  );
};
