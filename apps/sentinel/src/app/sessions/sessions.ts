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
    ? `The latest ${formatCount(held)} of ${plural(total, "session")}. When the list is full, a session that never made a call is dropped first, then the one idle longest.`
    : undefined;

/** Said on a session's page where it has had more rows than the server still holds. */
export const ofSessionNote = (
  held: number,
  total: number,
  what: "sample" | "call"
): string | undefined =>
  total > held
    ? `The server still holds ${formatCount(held)} of this session's ${plural(total, what)}. It keeps the latest ${what}s of all sessions together.`
    : undefined;

/** Where a session's page is, in the app. */
export const sessionPath = (number: number): string => `/sessions/${number}`;

/** The number in a session page's address; null where it isn't one. */
export const sessionNumber = (id: string | undefined): number | null =>
  id !== undefined && /^[1-9][0-9]{0,11}$/.test(id) ? Number(id) : null;

/** Whether something of the session is in progress now. */
export const isActive = (session: SessionInfo): boolean =>
  (session.in_progress ?? 0) > 0;
