import type { SessionInfo } from "../../types/api-types";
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

/** Said where older sessions have made way: "The latest 500 of 1,234 sessions." */
export const heldNote = (held: number, total: number): string | undefined =>
  total > held
    ? `The latest ${formatCount(held)} of ${plural(total, "session")}. When the list is full, a session that has finished is dropped first, the one idle longest.`
    : undefined;

/**
 * Said on a session's page where it has had more rows than the server still
 * holds. The total is left out where it isn't `exact`.
 */
export const ofSessionNote = (
  held: number,
  total: number,
  what: "sample" | "call",
  exact = true
): string | undefined => {
  if (total <= held) return undefined;
  const all = `It keeps the latest ${what}s of all sessions together.`;
  return exact
    ? `The server still holds ${formatCount(held)} of this session's ${plural(total, what)}. ${all}`
    : `The server no longer holds all of this session's ${what}s: ${formatCount(held)} are listed. ${all}`;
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

/**
 * Said on a sample's page where it has had more calls than the server still
 * holds.
 */
export const ofSampleNote = (
  held: number,
  total: number
): string | undefined =>
  total <= held
    ? undefined
    : `The server still holds ${formatCount(held)} of this sample's ${plural(total, "call")}. It keeps the latest calls of all sessions together.`;

/** Whether something of the session is in progress now. */
export const isActive = (session: SessionInfo): boolean =>
  session.in_progress > 0;

/**
 * How many runs of an eval's samples have had a call end: "5"; "5 of 40"
 * where the server says how many there are to be; and "5 or fewer" where it
 * says its count may hold a run twice.
 */
export const sampleRuns = (session: SessionInfo): string => {
  const seen = formatCount(session.samples_seen);
  if (session.recounted) return `${seen} or fewer`;
  return session.sample_runs === null ||
    session.samples_seen > session.sample_runs
    ? seen
    : `${seen} of ${formatCount(session.sample_runs)}`;
};
