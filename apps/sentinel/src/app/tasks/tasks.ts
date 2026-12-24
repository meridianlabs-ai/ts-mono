import type { HeldTask } from "../../types/api-types";
import { formatCount, plural } from "../overview/calls";
import { formatElapsed } from "../shell/elapsed";

/** Said where the server holds more tasks than it lists. */
export const shownNote = (shown: number, total: number): string | undefined =>
  total > shown
    ? `The server sent ${formatCount(shown)} of ${plural(total, "task")}: all of its tasks folder's, then the ones evals registered that were used latest.`
    : undefined;

/** How long a registration is still kept, "29d 23h", floored. */
export const expiresIn = (seconds: number): string =>
  formatElapsed(seconds * 1000) ?? "";

/** Whether a call waiting for a person keeps the task's registration. */
export const isHeld = (task: HeldTask): boolean =>
  task.source === "eval" && task.expires_in === null;

/** A task with what tells its row from the others. */
export interface KeyedTask {
  key: string;
  task: HeldTask;
}

/**
 * The server gives a task no id of its own: two evals can register one name,
 * and a name can be left out. So a row is told apart by where it came from,
 * its eval and its name, and by its turn among any that share all three.
 */
export const keyed = (tasks: HeldTask[]): KeyedTask[] => {
  const seen = new Map<string, number>();
  return tasks.map((task) => {
    const base = JSON.stringify([task.source, task.eval_id, task.task]);
    const turn = seen.get(base) ?? 0;
    seen.set(base, turn + 1);
    return { key: `${base}#${turn}`, task };
  });
};
