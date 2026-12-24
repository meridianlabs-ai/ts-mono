import { FC } from "react";

import type { FileTaskInfo } from "../../types/api-types";
import { formatCount } from "../overview/calls";

import { ConfigCard } from "./ConfigCard";
import styles from "./Details.module.css";

interface TasksCardProps {
  tasks: FileTaskInfo[];
  /** How many tasks the server loaded from its tasks folder, where it says. */
  loaded: number | null;
}

/** The tasks registered beforehand, in the server's tasks folder. */
export const TasksCard: FC<TasksCardProps> = ({ tasks, loaded }) => (
  <ConfigCard
    title="Tasks"
    hint="The tasks registered beforehand, in the files of the server's tasks folder. A task an eval registers as it starts is on the Sessions page."
  >
    {tasks.length === 0 ? (
      <p className={styles.message}>none</p>
    ) : (
      <>
        <table className={styles.table}>
          <colgroup>
            <col />
            <col className={styles.labelColumn} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Task</th>
              <th scope="col">Samples</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map(({ task, samples }) => (
              <tr key={task}>
                <th scope="row" className={styles.mono}>
                  {task}
                </th>
                <td>{formatCount(samples)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {loaded !== null && loaded > tasks.length && (
          <p className={styles.message}>
            The first {formatCount(tasks.length)} of {formatCount(loaded)}{" "}
            tasks, by name.
          </p>
        )}
      </>
    )}
  </ConfigCard>
);
