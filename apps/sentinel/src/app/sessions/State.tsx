import clsx from "clsx";
import { FC } from "react";

import type { SeenSample, SessionInfo } from "../../types/api-types";

import { activity } from "./sessions";
import styles from "./State.module.css";

/**
 * What state a sample is in: one the eval is still running after a dot that
 * marks it, one the sentinel ended standing out, and a finished one muted.
 */
export const State: FC<{ sample: SeenSample }> = ({ sample }) => (
  <span
    className={clsx(
      sample.state === "open" && styles.open,
      sample.state === "terminated" && styles.terminated,
      sample.state === "finished" && styles.finished
    )}
  >
    {sample.state}
  </span>
);

/**
 * Whether a session has something in progress now: an active one after the
 * dot that marks a running sample, an idle one muted.
 */
export const Activity: FC<{ session: SessionInfo }> = ({ session }) => {
  const state = activity(session);
  return (
    <span className={state === "active" ? styles.open : styles.finished}>
      {state}
    </span>
  );
};
