import { FC } from "react";

import { SegmentedControl } from "@tsmono/react/components";

import type { PollFailure } from "../server/polled";

import { formatElapsed } from "./elapsed";
import styles from "./Footer.module.css";

interface FooterProps {
  updatedAt: number | undefined;
  failure: PollFailure;
  now: number;
  live: boolean;
  onLiveChange: (live: boolean) => void;
}

const SEGMENTS = [
  { id: "live", label: "Live" },
  { id: "paused", label: "Paused" },
];

export const Footer: FC<FooterProps> = ({
  updatedAt,
  failure,
  now,
  live,
  onLiveChange,
}) => (
  <footer className={styles.footer}>
    <span className={styles.spacer} />
    {failure && (
      <span role="alert" className={styles.failure}>
        {failure === "unreachable" ? "Server unreachable" : "Update failed"}
      </span>
    )}
    {updatedAt !== undefined && (
      <span>Updated {formatElapsed(now - updatedAt)} ago</span>
    )}
    <div role="group" aria-label="Refresh">
      <SegmentedControl
        segments={SEGMENTS}
        selectedId={live ? "live" : "paused"}
        onSegmentChange={(id) => onLiveChange(id === "live")}
      />
    </div>
  </footer>
);
