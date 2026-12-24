import clsx from "clsx";
import { FC } from "react";

import type { SeenSample } from "../../types/api-types";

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
