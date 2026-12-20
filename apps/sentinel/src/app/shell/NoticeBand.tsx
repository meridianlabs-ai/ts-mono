import { FC, useState } from "react";

import { Icon } from "@tsmono/react/icons";

import styles from "./NoticeBand.module.css";

export const NoticeBand: FC<{ notice: string | null }> = ({ notice }) => {
  // Holding the dismissed text, not a flag, brings back a notice that changes.
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (notice === null || notice === dismissed) return null;
  return (
    <div role="status" className={styles.band}>
      <Icon name="warning" />
      <span className={styles.text}>{notice}</span>
      <button
        type="button"
        aria-label="Dismiss"
        title="Dismiss"
        className={styles.dismiss}
        onClick={() => setDismissed(notice)}
      >
        <Icon name="closeLarge" />
      </button>
    </div>
  );
};
