import { FC } from "react";

import type { MonitorScoreInfo } from "../../types/api-types";
import { Name } from "../list/ListPage";
import { formatScore } from "../overview/monitors";
import { Missing } from "../overview/OverviewTable";

import styles from "./Monitors.module.css";

/** A step's monitors and their scores, as text; null where none reported. */
export const monitorsText = (
  monitors: readonly MonitorScoreInfo[]
): string | null =>
  monitors.length === 0
    ? null
    : monitors
        .map(
          (monitor) =>
            `${monitor.path} ${monitor.score === null ? "—" : formatScore(monitor.score)}`
        )
        .join(", ");

/** Each monitor that reported on a step, with its score; a dash where none did. */
export const Monitors: FC<{ monitors: readonly MonitorScoreInfo[] }> = ({
  monitors,
}) =>
  monitors.length === 0 ? (
    <Missing />
  ) : (
    <ul className={styles.monitors}>
      {monitors.map((monitor, i) => (
        <li key={i}>
          <Name>{monitor.path}</Name>{" "}
          <span className={styles.score}>
            {monitor.score === null ? <Missing /> : formatScore(monitor.score)}
          </span>
        </li>
      ))}
    </ul>
  );
