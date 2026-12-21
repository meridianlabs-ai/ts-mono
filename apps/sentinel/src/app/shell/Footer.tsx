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
    {/* Always there, so its text is announced when it appears; a status
        region is polite, and a poll that changes nothing says nothing. It is
        also the spacer, so while empty it adds no gap. */}
    <span role="status" className={styles.status}>
      {failure && (
        <span className={styles.failure}>
          {failure === "unreachable" ? "Server unreachable" : "Update failed"}
        </span>
      )}
    </span>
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
