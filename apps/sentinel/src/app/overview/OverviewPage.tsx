import { FC } from "react";

import { CallsCard } from "./CallsCard";
import { DecisionsCard } from "./DecisionsCard";
import { EndpointUseCard } from "./EndpointUseCard";
import { InFlightStrip } from "./InFlightStrip";
import { ModelRoleUseCard } from "./ModelRoleUseCard";
import { MonitorsCard } from "./MonitorsCard";
import styles from "./OverviewPage.module.css";
import { CountedSince } from "./OverviewTable";

export const OverviewPage: FC = () => (
  <div className={styles.page}>
    <InFlightStrip />
    <CallsCard />
    <CountedSince />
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
