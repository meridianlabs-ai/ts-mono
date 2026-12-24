import { FC } from "react";

import type { HeldTask, TasksResponse } from "../../types/api-types";
import { Breakable, Missing, ScrollingTable } from "../overview/OverviewTable";
import {
  Figure,
  NAME_CELL,
  NotShown,
  PlaceholderRows,
  ROW_NAME,
  TableCard,
  TimeCell,
} from "../overview/TableCard";
import table from "../overview/Tables.module.css";
import { useTasks } from "../server/polled";

import { expiresIn, isHeld, shownNote } from "./tasks";
import styles from "./TasksPage.module.css";

const HINT =
  "The tasks this server holds now: those of its tasks folder, and those evals registered.";

const HELP = {
  source:
    "file: registered beforehand, in the server's tasks folder. eval: registered by an eval as it started.",
  eval: "The id of the eval that registered the task",
  samples: "How many samples the task has",
  epochs: "How many epochs the eval runs each sample",
  runs: "Runs of the task's samples the server counts as in progress now",
  lastUsed: "When a registration or a request last named the task",
  expires:
    "How long the server keeps the registration if nothing names the task again",
  held: "Kept while a call waits for a person's answer",
  unnamed: "The name the eval registered doesn't look like a task's name",
  unnamedEval: "The eval's id doesn't look like an id",
};

const COLUMNS = 8;

/** The Tasks page: every task the server holds now. */
export const TasksPage: FC = () => {
  const { data, failing } = useTasks();
  return (
    <TableCard
      title="Tasks"
      hint={HINT}
      rows={data?.tasks.length}
      failing={failing}
      unread="The tasks could not be read."
      none="This server holds no tasks: none were registered beforehand, and no eval has registered one."
      what="tasks"
      note={data && shownNote(data.tasks.length, data.total)}
    >
      <TasksTable data={data} stale={data !== undefined && failing} />
    </TableCard>
  );
};

interface TasksTableProps {
  data: TasksResponse | undefined;
  stale: boolean;
}

const TasksTable: FC<TasksTableProps> = ({ data, stale }) => (
  <ScrollingTable
    caption="Tasks, those of the tasks folder first"
    stale={stale}
    className={styles.table}
  >
    <colgroup>
      <col className={styles.taskColumn} />
      <col className={styles.sourceColumn} />
      <col className={styles.evalColumn} />
      <col />
      <col />
      <col />
      <col className={styles.timeColumn} />
      <col />
    </colgroup>
    <thead>
      <tr>
        <th scope="col">Task</th>
        <th scope="col">
          <abbr title={HELP.source}>Source</abbr>
        </th>
        <th scope="col">
          <abbr title={HELP.eval}>Eval</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.samples}>Samples</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.epochs}>Epochs</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.runs}>Runs in progress</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.lastUsed}>Last used</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.expires}>Expires in</abbr>
        </th>
      </tr>
    </thead>
    <tbody>
      {data === undefined ? (
        <PlaceholderRows columns={COLUMNS} />
      ) : (
        // The server gives a row no id of its own, and a row holds no
        // state, so its place in the list is its key.
        data.tasks.map((task, i) => <TaskRow key={i} task={task} />)
      )}
    </tbody>
  </ScrollingTable>
);

const TaskRow: FC<{ task: HeldTask }> = ({ task }) => {
  const used = task.last_used === null ? null : Date.parse(task.last_used);
  return (
    <tr>
      <th scope="row" className={ROW_NAME}>
        {task.task === null ? (
          <NotShown what="name" why={HELP.unnamed} />
        ) : (
          <Breakable text={task.task} />
        )}
      </th>
      <td>{task.source}</td>
      <td className={NAME_CELL}>
        {task.eval_id !== null ? (
          task.eval_id
        ) : task.source === "eval" ? (
          <NotShown what="id" why={HELP.unnamedEval} />
        ) : (
          <Missing />
        )}
      </td>
      <Figure value={task.samples} />
      <Figure value={task.epochs} />
      <Figure value={task.runs_in_progress} />
      <TimeCell at={used} end />
      <td className={table.num}>
        {task.expires_in !== null ? (
          expiresIn(task.expires_in)
        ) : isHeld(task) ? (
          <span className={styles.held} title={HELP.held}>
            held
          </span>
        ) : (
          <Missing />
        )}
      </td>
    </tr>
  );
};
