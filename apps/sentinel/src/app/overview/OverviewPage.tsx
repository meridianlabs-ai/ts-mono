import { FC } from "react";

import { CallsCard } from "./CallsCard";
import { InFlightStrip } from "./InFlightStrip";
import { MonitorsCard } from "./MonitorsCard";
import styles from "./OverviewPage.module.css";

export const OverviewPage: FC = () => (
  <div className={styles.page}>
    <InFlightStrip />
    <CallsCard />
    <MonitorsCard />
  </div>
);
