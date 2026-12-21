import { FC } from "react";

import { InFlightStrip } from "./InFlightStrip";
import styles from "./OverviewPage.module.css";

export const OverviewPage: FC = () => (
  <div className={styles.page}>
    <InFlightStrip />
  </div>
);
