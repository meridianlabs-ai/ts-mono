import clsx from "clsx";
import { FC } from "react";

import { CallsCard } from "./CallsCard";
import { DecisionsCard } from "./DecisionsCard";
import { EndpointUseCard } from "./EndpointUseCard";
import { InFlightStrip } from "./InFlightStrip";
import marks from "./Marks.module.css";
import { ModelRoleUseCard } from "./ModelRoleUseCard";
import { MonitorsCard } from "./MonitorsCard";
import styles from "./OverviewPage.module.css";

export const OverviewPage: FC = () => (
  <div className={clsx(marks.marks, styles.page)}>
    <InFlightStrip />
    <CallsCard />
    <DecisionsCard />
    <MonitorsCard />
    <div className={styles.pair}>
      <div className={styles.wide}>
        <ModelRoleUseCard />
      </div>
      <EndpointUseCard className={styles.narrow} />
    </div>
  </div>
);
