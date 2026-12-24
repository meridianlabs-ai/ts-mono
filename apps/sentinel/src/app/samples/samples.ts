import type { SeenRun } from "../../types/api-types";
import { formatCount, formatDuration, plural } from "../overview/calls";

/** Said in place of a part of a sample's name the server did not send. */
export const NOT_SHOWN = "not shown";

/** A session as the page names it: "opening:997d1260", "session:4be19c02". */
export const sessionName = (run: SeenRun): string =>
  `${run.named_by === "opening" ? "opening" : "session"}:${run.session ?? ""}`;

/** `eval` for a sample, `agent` for a session. */
export const client = (run: SeenRun): string =>
  run.named_by === "eval" ? "eval" : "agent";

const MINUTE = 60;
const HOUR = 3600;

/**
 * Judging time added up over a row's calls: "450ms" and "12s" as one call's
 * is written, then "1m 31s" and "2h 4m", floored.
 */
export const judgingTotal = (seconds: number): string => {
  if (seconds <= 0) return "0s";
  if (seconds < MINUTE) return formatDuration(seconds);
  const whole = Math.floor(seconds);
  if (whole < HOUR) return `${Math.floor(whole / MINUTE)}m ${whole % MINUTE}s`;
  return `${formatCount(Math.floor(whole / HOUR))}h ${Math.floor((whole % HOUR) / MINUTE)}m`;
};

/** Said where older rows have made way: "The latest 500 of 1,234 samples and sessions." */
export const heldNote = (held: number, total: number): string | undefined =>
  total > held
    ? `The latest ${formatCount(held)} of ${plural(total, "sample and session", "samples and sessions")}. One with no call for longest makes way for a new one.`
    : undefined;
