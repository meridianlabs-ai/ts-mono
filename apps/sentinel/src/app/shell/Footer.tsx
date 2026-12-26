import clsx from "clsx";
import { FC } from "react";

import type { StatusResponse } from "../../types/api-types";

import { formatElapsed } from "./elapsed";
import styles from "./Footer.module.css";

interface FooterProps {
  status: StatusResponse | undefined;
  /** The page's latest read of the server failed. */
  outOfTouch: boolean;
  now: number;
  /** Takes the element the page in view puts its count in. */
  countRef: (slot: HTMLElement | null) => void;
}

// The one signal of how the server is: green while it serves and the page
// can read it, red where it says it isn't serving or the page can't read it.
const chipOf = (
  status: StatusResponse | undefined,
  outOfTouch: boolean
): { text: string; good: boolean } | null => {
  if (outOfTouch) return { text: "Unreachable", good: false };
  if (status === undefined) return null;
  return status.serving
    ? { text: "Serving", good: true }
    : { text: "Out of service", good: false };
};

/**
 * The bottom bar: at the left, how many rows the grid in view has, which the
 * page puts there; at the right, the server: whether it is serving, how long
 * it has been up, and its host and address.
 */
export const Footer: FC<FooterProps> = ({
  status,
  outOfTouch,
  now,
  countRef,
}) => {
  const chip = chipOf(status, outOfTouch);
  const uptime = status && formatElapsed(now - Date.parse(status.started));
  return (
    <footer className={styles.footer}>
      <div ref={countRef} className={styles.count} />
      <div className={styles.server}>
        {status && (
          <span className={clsx(styles.mono, styles.address)}>
            {status.host} · {status.listen}
          </span>
        )}
        {uptime && <span className={styles.uptime}>Up {uptime}</span>}
        {/* Always there, so a change of it is announced, politely; a poll
            that changes nothing says nothing. */}
        <span role="status" aria-label="Server">
          {chip && (
            <span
              className={clsx(
                styles.chip,
                chip.good ? styles.serving : styles.outOfService
              )}
            >
              {chip.text}
            </span>
          )}
        </span>
      </div>
    </footer>
  );
};
