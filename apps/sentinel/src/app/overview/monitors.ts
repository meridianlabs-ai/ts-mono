import type { MonitorInfo } from "../../types/api-types";

import { clock, dayOf, plural, shortDay } from "./calls";

/** A score bin's range, "0.8–0.9"; the last holds 1.0 too. */
export const binRange = (bin: number): string =>
  `${(bin / 10).toFixed(1)}–${((bin + 1) / 10).toFixed(1)}`;

export const scoreCount = (count: number): string => plural(count, "score");

export const outOfRangeText = (count: number): string =>
  `${scoreCount(count)} outside 0–1: counted at the nearer end, or left out if not a number`;

const tenth = (bin: number): string => (bin / 10).toFixed(1);

// The runs of adjacent bins that hold the most, as [first, last] pairs.
const topRuns = (scores: number[]): [number, number][] => {
  const top = Math.max(...scores);
  const runs: [number, number][] = [];
  scores.forEach((count, bin) => {
    if (count !== top) return;
    const last = runs.at(-1);
    if (last && last[1] === bin - 1) last[1] = bin;
    else runs.push([bin, bin]);
  });
  return runs;
};

const where = (total: number, scores: number[]): string => {
  const ranges = topRuns(scores).map(
    ([first, last]) => `between ${tenth(first)} and ${tenth(last + 1)}`
  );
  if (total === 1) return ranges.join("");
  const head = ranges.slice(0, -1).join(", ");
  const tail = ranges.at(-1) ?? "";
  return `most ${head ? `${head} and ${tail}` : tail}`;
};

/** The histogram's text alternative: how many scores, and where most fell. */
export const scoresText = (scores: number[], outOfRange: number): string => {
  const total = scores.reduce((sum, n) => sum + n, 0);
  const shown =
    total === 0 ? "No scores" : `${scoreCount(total)}, ${where(total, scores)}`;
  return outOfRange > 0 ? `${shown}; ${outOfRangeText(outOfRange)}` : shown;
};

/** Names that two or more instances share, at different paths. */
export const sharedNames = (monitors: MonitorInfo[]): Set<string> => {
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

/** A local time, "13:57", with its day when that isn't today's. */
export const localTime = (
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
