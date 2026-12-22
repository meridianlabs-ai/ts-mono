import { FC } from "react";

import type { PollFailure } from "../server/polled";

import { Choice } from "./Choice";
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
    <Choice
      label="Refresh"
      options={SEGMENTS}
      selected={live ? "live" : "paused"}
      onChange={(id) => onLiveChange(id === "live")}
      size="small"
    />
  </footer>
);
