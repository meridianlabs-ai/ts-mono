import { FC } from "react";

import { Icon } from "@tsmono/react/icons";

import styles from "./NoticeBand.module.css";

interface NoticeBandProps {
  notice: string;
  onDismiss: () => void;
}

export const NoticeBand: FC<NoticeBandProps> = ({ notice, onDismiss }) => (
  <div role="status" className={styles.band}>
    <Icon name="warning" />
    <span className={styles.text}>{notice}</span>
    <button
      type="button"
      aria-label="Dismiss notice"
      title="Dismiss notice"
      className={styles.dismiss}
      onClick={onDismiss}
    >
      <Icon name="closeLarge" />
    </button>
  </div>
);
