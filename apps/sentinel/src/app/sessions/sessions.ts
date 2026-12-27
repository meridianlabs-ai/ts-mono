import type { SessionInfo } from "../../types/api-types";
import type { Tally } from "../list/ListPage";
import { latestOfOwn } from "../list/tally";
import { formatCount, formatDuration, plural } from "../overview/calls";

const MINUTE = 60;
const HOUR = 3600;

/**
 * Judging time added up over a row's calls: under a second as one call's is
 * written, "450ms"; from there in whole seconds, rounded down, "12s",
 * "1m 31s" and "2h 4m".
 */
export const judgingTotal = (seconds: number): string => {
  if (seconds <= 0) return "0s";
  if (seconds < 1) return formatDuration(seconds);
  const whole = Math.floor(seconds);
  if (whole < MINUTE) return `${whole}s`;
  if (whole < HOUR) return `${Math.floor(whole / MINUTE)}m ${whole % MINUTE}s`;
  return `${formatCount(Math.floor(whole / HOUR))}h ${Math.floor((whole % HOUR) / MINUTE)}m`;
};

/**
 * Said where the server has removed sessions: "500 of 1,234 sessions". Not
 * "latest": the server keeps eval sessions and agent sessions apart, so an
 * older session of one kind can outlast a newer one of the other.
 */
export const heldTally = (held: number, total: number): Tally | undefined =>
  total > held
    ? {
        text: `${formatCount(held)} of ${plural(total, "session")}`,
        tip: "The server keeps a limited number of eval sessions and of agent sessions. When either is full, the server removes a session of that kind: a finished one first, and a running one only when every session is running.",
      }
    : undefined;

/**
 * How many samples an eval's session page lists. Where the server holds
 * them all and says how many runs of its samples the eval is to make, "6 of
 * 40 sample runs". Where older ones are no longer kept, "Latest 4 of this
 * session's 6 samples". Where the server's count may hold a run twice, it
 * can't be told whether any are missing, and the page says only how many it
 * lists: "4 samples listed". Nothing otherwise, and the list says "6
 * samples".
 */
export const samplesTally = (
  held: number,
  session: SessionInfo
): Tally | undefined => {
  const seen = session.samples_seen;
  if (session.recounted) {
    return {
      text: `${plural(held, "sample")} listed`,
      tip: "The server keeps the most recent samples across all sessions, so it may no longer have some of this session's earlier samples.",
    };
  }
  if (seen > held) return latestOfOwn(held, seen, "session", "sample");
  return session.sample_runs === null || seen > session.sample_runs
    ? undefined
    : {
        text: `${formatCount(seen)} of ${plural(session.sample_runs, "sample run")}`,
        tip: "Sample runs with at least one call that has ended, out of all the eval will run: every sample once per epoch.",
      };
};

/** Where a session's page is, in the app. */
export const sessionPath = (number: number): string => `/sessions/${number}`;

/** Where a sample's page is, in the app. */
export const samplePath = (number: number): string =>
  `/sessions/samples/${number}`;

/**
 * The number in the address of a session's, a sample's or a call's page; null
 * where it isn't one the server could have given.
 */
export const pageNumber = (id: string | undefined): number | null =>
  id !== undefined && /^[1-9][0-9]{0,11}$/.test(id) ? Number(id) : null;

/** "active" where something of the session is in progress now, "idle" otherwise. */
export const activity = (session: SessionInfo): "active" | "idle" =>
  session.in_progress > 0 ? "active" : "idle";
