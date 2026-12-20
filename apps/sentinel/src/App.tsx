import "@tsmono/theme/tokens";
import "@tsmono/theme/reset";
import "@tsmono/theme/components";
import "@tsmono/theme/utilities";
import "@tsmono/theme/base";
import "@tsmono/theme/vscode";

import { FC } from "react";

import { Icon } from "@tsmono/react/icons";

import styles from "./App.module.css";
import { StatusSection } from "./app/status/StatusSection";

export const App: FC = () => (
  <div className={styles.app}>
    <header className={styles.header}>
      <Icon name="approve" className={styles.icon} />
      <span className={styles.title}>Sentinel</span>
      <span aria-hidden="true">›</span>
      <span>Health</span>
    </header>
    <main className={styles.main}>
      <StatusSection />
    </main>
  </div>
);
