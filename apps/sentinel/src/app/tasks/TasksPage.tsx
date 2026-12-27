import { FC } from "react";
import { useNavigate } from "react-router";

import type { ListedTask } from "../../types/api-types";
import { Figure, ListPage, Name } from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { Missing } from "../overview/OverviewTable";
import { useTasks } from "../server/polled";
import { Unnamed } from "../sessions/RunName";

import {
  sourceOf,
  sourceTip,
  taskPath,
  tasksTally,
  unreadTasks,
  unreadText,
} from "./tasks";

const HINT =
  "Every task the server has: tasks the server loaded from its tasks folder at startup, and tasks an eval registered when it started. The server lists an eval's task until the eval's registration expires. Click a row to open the task.";

const described = (task: ListedTask): string | null =>
  task.description === null
    ? null
    : task.description.cut
      ? `${task.description.text}…`
      : task.description.text;

const COLUMNS: ListColumn<ListedTask>[] = [
  {
    header: "Task",
    kind: "text",
    value: (task) => task.task,
    cell: (task) =>
      task.task === null ? <Unnamed what="task" /> : <Name>{task.task}</Name>,
    tip: (task) => task.task ?? undefined,
    width: 220,
    grow: 2,
  },
  {
    header: "Source",
    help: "The file the server loaded the task from, or 'eval' if an eval registered the task",
    kind: "text",
    value: sourceOf,
    cell: (task) => <span>{sourceOf(task)}</span>,
    tip: sourceTip,
    filled: true,
    width: 150,
  },
  {
    header: "Description",
    help: "What the task asks the agent to do",
    kind: "text",
    value: described,
    cell: (task) => {
      const text = described(task);
      return text === null ? <Missing /> : <span>{text}</span>;
    },
    tip: (task) => described(task) ?? undefined,
    width: 340,
    grow: 5,
  },
  {
    header: "Samples",
    help: "How many samples the task has, or how many of them the eval runs",
    kind: "number",
    value: (task) => task.samples,
    cell: (task) => <Figure value={task.samples} />,
    width: 100,
  },
  {
    header: "Tools",
    help: "How many of its own tools a task from the tasks folder names",
    kind: "number",
    value: (task) => task.tools,
    cell: (task) =>
      task.tools === null ? <Missing /> : <Figure value={task.tools} />,
    width: 90,
  },
];

const rowId = (task: ListedTask): string => `${task.registered}/${task.number}`;

const pathOf = (task: ListedTask): string =>
  taskPath(task.registered, task.number);

const href = (task: ListedTask): string => `#${pathOf(task)}`;

/** The Tasks page: every task the server has, and where each came from. */
export const TasksPage: FC = () => {
  const { data, failing } = useTasks();
  const navigate = useNavigate();
  const open = (task: ListedTask): void => {
    navigate(pathOf(task));
  };
  const unread = data
    ? unreadTasks(data.tasks.length, data.total, data.eval_total)
    : 0;
  return (
    <ListPage
      id="tasks"
      title="Tasks"
      hint={HINT}
      caption="Tasks"
      order="those from the tasks folder first"
      rows={data?.tasks}
      columns={COLUMNS}
      rowId={rowId}
      opens={{ href, open }}
      failing={failing}
      unread="Couldn't load the tasks."
      none={
        unread > 0
          ? unreadText(unread)
          : "No tasks yet. Add a tasks file to the server's tasks folder and restart the server, or start an eval that registers its task."
      }
      what="tasks"
      one="task"
      tally={data && tasksTally(data.tasks.length, data.total, data.eval_total)}
    />
  );
};
