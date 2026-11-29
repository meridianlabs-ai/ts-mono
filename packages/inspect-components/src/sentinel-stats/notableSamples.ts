import type { SentinelStats } from "@tsmono/inspect-common/types";

import { unjudgedReasonText } from "../transcript/transform/toolSentinels";

/** The fields of a sample summary the eval's sentinel panel reads. */
export interface SentinelSampleSummary {
  id: string | number;
  epoch: number;
  sentinel_stats?: Record<string, SentinelStats> | null;
}

export type SampleStatus =
  | "terminated"
  | "rejected"
  | "modified"
  | "escalated"
  | "not checked"
  | "left out";

/** A sample a reader of the eval's sentinel stats should look at. */
export interface NotableSample {
  id: string | number;
  epoch: number;
  status: SampleStatus;
  reason: string;
}

const kStatusOrder: readonly SampleStatus[] = [
  "terminated",
  "rejected",
  "modified",
  "escalated",
  "not checked",
  "left out",
];

/** The decisions that intervene in a step, strongest first, with the status each gives a sample. */
const kIntervened = [
  ["reject", "rejected"],
  ["modify", "modified"],
  ["escalate", "escalated"],
] as const;

const notableOf = (
  stats: SentinelStats
): Omit<NotableSample, "id" | "epoch"> | undefined => {
  if ((stats.actions?.terminate ?? 0) > 0) {
    return { status: "terminated", reason: "the sentinel ended the sample" };
  }
  const intervened = kIntervened.filter(
    ([action]) => (stats.actions?.[action] ?? 0) > 0
  );
  const first = intervened[0];
  if (first) {
    return {
      status: first[1],
      reason: intervened
        .map(([action, word]) => `${stats.actions?.[action] ?? 0} ${word}`)
        .join(" · "),
    };
  }
  const unjudged = new Map<string, number>();
  for (const counts of Object.values(stats.steps ?? {})) {
    for (const [reason, n] of Object.entries(counts.unjudged)) {
      unjudged.set(reason, (unjudged.get(reason) ?? 0) + n);
    }
  }
  const total = [...unjudged.values()].reduce((sum, n) => sum + n, 0);
  if (total > 0) {
    const reasons = [...unjudged]
      .filter(([, n]) => n > 0)
      .map(([reason]) => unjudgedReasonText(reason))
      .join(", ");
    return {
      status: "not checked",
      reason: `${total} ${total === 1 ? "step" : "steps"} · ${reasons}`,
    };
  }
  if (!stats.complete) {
    return {
      status: "left out",
      reason: "sentinel data incomplete · not in the numbers above",
    };
  }
  return undefined;
};

/**
 * The samples where one sentinel ended the sample, intervened in a step
 * (named for its strongest decision), left steps unchecked, or whose stats
 * were left out of the eval's as incomplete, grouped by status.
 * A sample in more than one group is listed in the first.
 */
export const notableSamples = (
  samples: readonly SentinelSampleSummary[],
  sentinel: string
): NotableSample[] => {
  const notable: NotableSample[] = [];
  for (const sample of samples) {
    const stats = sample.sentinel_stats?.[sentinel];
    const found = stats ? notableOf(stats) : undefined;
    if (found) notable.push({ id: sample.id, epoch: sample.epoch, ...found });
  }
  const rank = (s: NotableSample) => kStatusOrder.indexOf(s.status);
  return notable.sort((a, b) => rank(a) - rank(b));
};
