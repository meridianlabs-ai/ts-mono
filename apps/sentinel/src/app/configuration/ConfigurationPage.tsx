import { FC } from "react";

import styles from "./ConfigurationPage.module.css";
import { SettingsCard } from "./SettingsCard";

export const ConfigurationPage: FC = () => (
  <div className={styles.page}>
    <div className={styles.left}>
      <SettingsCard />
    </div>
  </div>
);
