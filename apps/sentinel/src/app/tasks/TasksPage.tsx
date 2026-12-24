import clsx from "clsx";
import { FC } from "react";

import type { HeldTask, TasksResponse } from "../../types/api-types";
import { ConfigCard } from "../configuration/ConfigCard";
import { clock, dayOf, formatCount, shortDay } from "../overview/calls";
import {
  Breakable,
  Missing,
  ScrollingTable,
  StaleNote,
} from "../overview/OverviewTable";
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

// Rows drawn while the first answer loads, so the card doesn't jump far.
const LOADING_ROWS = 3;
const COLUMNS = 8;

/** The Tasks page: every task the server holds now. */
export const TasksPage: FC = () => {
  const { data, failing } = useTasks();
  const loading = data === undefined && !failing;
  const stale = data !== undefined && failing;
  const note = data && shownNote(data.tasks.length, data.total);

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <ConfigCard title="Tasks" hint={HINT} busy={loading}>
          {data === undefined && failing ? (
            <p className={table.message}>The tasks could not be read.</p>
          ) : data?.tasks.length === 0 ? (
            <p className={table.message}>
              This server holds no tasks: none were registered beforehand, and
              no eval has registered one.
            </p>
          ) : (
            <>
              {stale && <StaleNote what="tasks" />}
              <TasksTable data={data} stale={stale} />
              {note && <p className={styles.shown}>{note}</p>}
            </>
          )}
        </ConfigCard>
      </div>
    </div>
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
      {data === undefined
        ? Array.from({ length: LOADING_ROWS }, (_, i) => (
            <tr key={i} aria-hidden="true">
              {Array.from({ length: COLUMNS }, (_, j) => (
                <td key={j}>
                  <span className={table.placeholder} />
                </td>
              ))}
            </tr>
          ))
        : // The server gives a row no id of its own, and a row holds no
          // state, so its place in the list is its key.
          data.tasks.map((task, i) => <TaskRow key={i} task={task} />)}
    </tbody>
  </ScrollingTable>
);

const Figure: FC<{ value: number | null }> = ({ value }) => (
  <td className={table.num}>
    {value === null ? <Missing /> : formatCount(value)}
  </td>
);

const TaskRow: FC<{ task: HeldTask }> = ({ task }) => {
  const used = task.last_used === null ? null : Date.parse(task.last_used);
  return (
    <tr>
      <th scope="row" className={clsx(styles.name, styles.task)}>
        {task.task === null ? (
          <span className={styles.unnamed} title={HELP.unnamed}>
            name not shown
          </span>
        ) : (
          <Breakable text={task.task} />
        )}
      </th>
      <td>{task.source}</td>
      <td className={styles.name}>
        {task.eval_id !== null ? (
          task.eval_id
        ) : task.source === "eval" ? (
          <span className={styles.unnamed} title={HELP.unnamedEval}>
            id not shown
          </span>
        ) : (
          <Missing />
        )}
      </td>
      <Figure value={task.samples} />
      <Figure value={task.epochs} />
      <Figure value={task.runs_in_progress} />
      {used === null ? (
        <td className={table.num}>
          <Missing />
        </td>
      ) : (
        <td
          className={styles.time}
          title={`${dayOf(used)} ${clock(used, true)}`}
        >
          <span className={styles.day}>{shortDay(used)}</span>{" "}
          {clock(used, true)}
        </td>
      )}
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
