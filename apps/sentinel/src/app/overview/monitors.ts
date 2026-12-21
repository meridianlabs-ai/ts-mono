import type { UiMonitor } from "../../types/api-types";

import { clock, dayOf, plural, shortDay } from "./calls";

/** A score bin's range, "0.8–0.9"; the last holds 1.0 too. */
export const binRange = (bin: number): string =>
  `${(bin / 10).toFixed(1)}–${((bin + 1) / 10).toFixed(1)}`;

export const scoreCount = (count: number): string => plural(count, "score");

export const outOfRangeText = (count: number): string =>
  `${scoreCount(count)} outside 0–1: counted at the nearer end, or left out if not a number`;

/** The histogram's text alternative: how many scores, and where most fell. */
export const scoresText = (scores: number[], outOfRange: number): string => {
  const total = scores.reduce((sum, n) => sum + n, 0);
  const top = Math.max(...scores);
  const most = scores.indexOf(top);
  const shown =
    total === 0
      ? "No scores"
      : `${scoreCount(total)}, most between ${(most / 10).toFixed(1)} and ${((most + 1) / 10).toFixed(1)}`;
  return outOfRange > 0 ? `${shown}; ${outOfRangeText(outOfRange)}` : shown;
};

/** Names that two or more instances share, at different paths. */
export const sharedNames = (monitors: UiMonitor[]): Set<string> => {
  const paths = new Map<string, Set<string>>();
  for (const { name, path } of monitors) {
    const found = paths.get(name) ?? new Set<string>();
    found.add(path);
    paths.set(name, found);
  }
  return new Set(
    [...paths].filter(([, found]) => found.size > 1).map(([name]) => name)
  );
};

/** A failure's local time, "13:57", with its day when that isn't today's. */
export const failureTime = (
  at: string,
  now: number,
  timeZone?: string
): string => {
  const ms = Date.parse(at);
  const time = clock(ms, false, timeZone);
  return dayOf(ms, timeZone) === dayOf(now, timeZone)
    ? time
    : `${shortDay(ms, timeZone)}, ${time}`;
};

/** A failure's full local time, for its title. */
export const failureTitle = (at: string, timeZone?: string): string => {
  const ms = Date.parse(at);
  return `${dayOf(ms, timeZone)}, ${clock(ms, true, timeZone)} local time (${at})`;
};

/** A mean score to two places. */
export const formatScore = (score: number): string => score.toFixed(2);
