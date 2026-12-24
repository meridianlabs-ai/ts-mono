import type { HeldTask } from "../../types/api-types";
import { formatCount, plural } from "../overview/calls";
import { formatElapsed } from "../shell/elapsed";

/** Said where the server holds more tasks than it lists. */
export const shownNote = (shown: number, total: number): string | undefined =>
  total > shown
    ? `${formatCount(shown)} of ${plural(total, "task")}: those evals registered, the latest used first, then those of the tasks folder.`
    : undefined;

/** How long a registration is still kept, "29d 23h", floored. */
export const expiresIn = (seconds: number): string =>
  formatElapsed(seconds * 1000) ?? "";

/** Whether a call waiting for a person keeps the task's registration. */
export const isHeld = (task: HeldTask): boolean =>
  task.source === "eval" && task.expires_in === null;
