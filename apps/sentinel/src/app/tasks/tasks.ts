import type { TaskSampleInfo, TaskSource } from "../../types/api-types";
import type { Tally } from "../list/ListPage";
import { formatCount, plural } from "../overview/calls";
import { pageNumber } from "../sessions/sessions";

/** Where a task's page is, in the app. */
export const taskPath = (registered: TaskSource, task: number): string =>
  `/tasks/${registered}/${task}`;

/** What in a task's address says which of its samples is open. */
export const SAMPLE_PARAM = "sample";

/** Where a task's page is with one of its samples open. */
export const taskSamplePath = (
  registered: TaskSource,
  task: number,
  sample: number
): string => `${taskPath(registered, task)}?${SAMPLE_PARAM}=${sample}`;

/** Whether a sample's id, description or input holds what is searched for. */
export const matchesSearch = (
  sample: TaskSampleInfo,
  search: string
): boolean => {
  const wanted = search.trim().toLowerCase();
  return (
    wanted === "" ||
    [sample.sample_id, sample.description?.text, sample.input?.text].some(
      (text) => text?.toLowerCase().includes(wanted) === true
    )
  );
};

/** Which task an address names, or null where it names none. */
export const taskOf = (
  registered: string | undefined,
  task: string | undefined
): { registered: TaskSource; number: number } | null => {
  const number = pageNumber(task);
  if (number === null) return null;
  return registered === "file" || registered === "eval"
    ? { registered, number }
    : null;
};

interface Sourced {
  registered: TaskSource;
  file: string | null;
}

/** Where a task came from: its file in the tasks folder, or "eval". */
export const sourceOf = (task: Sourced): string =>
  task.registered === "eval" ? "eval" : (task.file ?? "tasks folder");

/** What a task's source means, for a hover tip. */
export const sourceTip = (task: Sourced): string =>
  task.registered === "eval"
    ? "An eval sent this task when it started."
    : task.file === null
      ? "The server loaded this task from its tasks folder at startup."
      : `The server loaded this task from ${task.file} in its tasks folder at startup.`;

/** Shown where the server left out the name of an eval's task. */
export const HIDDEN_TASK = "task not shown";

// "First 500 of 900 tasks", where the server lists only the first of more.
const firstOf = (
  listed: number,
  total: number,
  one: string,
  tip: string
): Tally | undefined =>
  total > listed
    ? { text: `First ${formatCount(listed)} of ${plural(total, one)}`, tip }
    : undefined;

/** How many tasks the list shows, where there are more than it lists. */
export const tasksTally = (listed: number, total: number): Tally | undefined =>
  firstOf(
    listed,
    total,
    "task",
    "The server lists the first 500 tasks from the tasks folder and the first 500 that evals sent."
  );

/** How many samples a task's page shows, where the task has more. */
export const samplesTally = (
  listed: number,
  total: number
): Tally | undefined =>
  firstOf(
    listed,
    total,
    "sample",
    "The server lists the task's first samples."
  );
