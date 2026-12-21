import clsx from "clsx";
import { FC } from "react";
import { NavLink } from "react-router";

import { Icon } from "@tsmono/react/icons";

import type { StatusResponse } from "../../types/api-types";

import { formatElapsed } from "./elapsed";
import styles from "./Header.module.css";
import { TABS } from "./tabs";

interface HeaderProps {
  status: StatusResponse | undefined;
  now: number;
}

export const Header: FC<HeaderProps> = ({ status, now }) => {
  const uptime = status && formatElapsed(now - Date.parse(status.started));
  return (
    <header className={styles.header}>
      <div className={styles.brand}>
        <Icon name="approve" className={styles.icon} />
        <h1 className={styles.title}>Sentinel</h1>
        <span aria-hidden="true" className={styles.secondary}>
          ›
        </span>
        <span>Health</span>
      </div>
      <nav
        aria-label="Sections"
        className={clsx("nav", "nav-pills", styles.tabs)}
      >
        {TABS.map((tab) => (
          <NavLink
            key={tab.path}
            to={tab.path}
            className={clsx("nav-link", styles.tab)}
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>
      {status && (
        <div className={styles.server}>
          <span
            className={clsx(
              styles.chip,
              status.serving ? styles.serving : styles.outOfService
            )}
          >
            {status.serving ? "Serving" : "Out of service"}
          </span>
          {uptime && <span className={styles.secondary}>Up {uptime}</span>}
          <span className={clsx(styles.mono, styles.secondary)}>
            {status.host} · {status.listen}
          </span>
        </div>
      )}
    </header>
  );
};
