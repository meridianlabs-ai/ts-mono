import type { SeenRun } from "../../types/api-types";
import { formatCount, formatDuration, plural } from "../overview/calls";

/** A session as the page names it: "opening:997d1260", "session:4be19c02". */
export const sessionName = (run: SeenRun): string =>
  `${run.named_by === "opening" ? "opening" : "session"}:${run.session ?? ""}`;

/** `eval` for a sample, `agent` for a session. */
export const client = (run: SeenRun): string =>
  run.named_by === "eval" ? "eval" : "agent";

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

/** Said where older rows have made way: "The latest 500 of 1,234 samples and sessions." */
export const heldNote = (held: number, total: number): string | undefined =>
  total > held
    ? `The latest ${formatCount(held)} of ${plural(total, "sample and session", "samples and sessions")}. When the list is full, the one idle longest is dropped to make room.`
    : undefined;
