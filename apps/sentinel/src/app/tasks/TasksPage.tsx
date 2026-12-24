import { FC } from "react";

import {
  Figure,
  ListPage,
  Name,
  NotShown,
  Time,
  timeTip,
} from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { Missing } from "../overview/OverviewTable";
import { useTasks } from "../server/polled";

import { expiresIn, isHeld, keyed, KeyedTask, shownNote } from "./tasks";
import styles from "./TasksPage.module.css";

const HINT =
  "The tasks this server holds now: those of its tasks folder, and those evals registered.";

const UNNAMED = "The name the eval registered doesn't look like a task's name";
const UNNAMED_EVAL = "The eval's id doesn't look like an id";
const HELD = "Kept while a call waits for a person's answer";

const used = ({ task }: KeyedTask): number | null =>
  task.last_used === null ? null : Date.parse(task.last_used);

const COLUMNS: ListColumn<KeyedTask>[] = [
  {
    header: "Task",
    kind: "text",
    value: ({ task }) => task.task,
    cell: ({ task }) =>
      task.task === null ? (
        <NotShown what="name" why={UNNAMED} />
      ) : (
        <Name>{task.task}</Name>
      ),
    tip: ({ task }) => task.task ?? undefined,
    width: 200,
    grow: 3,
  },
  {
    header: "Source",
    help: "file: registered beforehand, in the server's tasks folder. eval: registered by an eval as it started.",
    kind: "text",
    value: ({ task }) => task.source,
    cell: ({ task }) => task.source,
    choices: ["file", "eval"],
    filled: true,
    width: 80,
  },
  {
    header: "Eval",
    help: "The id of the eval that registered the task",
    kind: "text",
    value: ({ task }) => task.eval_id,
    cell: ({ task }) =>
      task.eval_id !== null ? (
        <Name>{task.eval_id}</Name>
      ) : task.source === "eval" ? (
        <NotShown what="id" why={UNNAMED_EVAL} />
      ) : (
        <Missing />
      ),
    tip: ({ task }) => task.eval_id ?? undefined,
    width: 130,
    grow: 2,
  },
  {
    header: "Samples",
    help: "How many samples the task has",
    kind: "number",
    value: ({ task }) => task.samples,
    cell: ({ task }) => <Figure value={task.samples} />,
    width: 90,
  },
  {
    header: "Epochs",
    help: "How many epochs the eval runs each sample",
    kind: "number",
    value: ({ task }) => task.epochs,
    cell: ({ task }) => <Figure value={task.epochs} />,
    width: 90,
  },
  {
    header: "Runs in progress",
    help: "Runs of the task's samples the server counts as in progress now",
    kind: "number",
    value: ({ task }) => task.runs_in_progress,
    cell: ({ task }) => <Figure value={task.runs_in_progress} />,
    width: 140,
  },
  {
    header: "Last used",
    help: "When a registration or a request last named the task",
    kind: "time",
    value: used,
    cell: (row) => <Time at={used(row)} />,
    tip: (row) => timeTip(used(row)),
    width: 130,
  },
  {
    header: "Expires in",
    help: "How long the server keeps the registration if nothing names the task again",
    kind: "duration",
    value: ({ task }) => task.expires_in,
    cell: ({ task }) =>
      task.expires_in !== null ? (
        <span>{expiresIn(task.expires_in)}</span>
      ) : isHeld(task) ? (
        <span className={styles.held} title={HELD}>
          held
        </span>
      ) : (
        <Missing />
      ),
    width: 100,
  },
];

const rowId = (row: KeyedTask): string => row.key;

/** The Tasks page: every task the server holds now. */
export const TasksPage: FC = () => {
  const { data, failing } = useTasks();
  return (
    <ListPage
      title="Tasks"
      hint={HINT}
      caption="Tasks"
      rows={data && keyed(data.tasks)}
      columns={COLUMNS}
      rowId={rowId}
      failing={failing}
      unread="The tasks could not be read."
      none="This server holds no tasks: none were registered beforehand, and no eval has registered one."
      what="tasks"
      note={data && shownNote(data.tasks.length, data.total)}
    />
  );
};
