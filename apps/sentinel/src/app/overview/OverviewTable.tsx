import clsx from "clsx";
import { FC, Fragment, ReactNode, useId, useState } from "react";

import { useResizeObserver } from "@tsmono/react/hooks";

import { utcDateTime } from "../configuration/details";
import { formatElapsed } from "../shell/elapsed";
import { useNow } from "../shell/useNow";

import { formatCount, formatDuration } from "./calls";
import { localTime } from "./monitors";
import scrollStyles from "./SidewaysScroll.module.css";
import styles from "./Tables.module.css";

// In local time, as the chart above and the failure times below are.
export const Since: FC<{ since: string }> = ({ since }) => {
  const now = useNow(1000);
  const age = formatElapsed(now - Date.parse(since));
  return (
    <p
      className={styles.since}
      title="Counted since the server started; these do not follow the Calls chart's window."
    >
      Since the server started at{" "}
      <time
        className={styles.sinceTime}
        dateTime={since}
        title={utcDateTime(since)}
      >
        {localTime(since, now)}
      </time>
      {age && (
        <>
          {" "}
          <span className={styles.age}>· {age} ago</span>
        </>
      )}
    </p>
  );
};

interface ScrollingTableProps {
  /** Names the table, and the scrolling box where it overflows. */
  caption: string;
  /** Its rows are from before a failed update. */
  stale: boolean;
  /** Sets the table's widths. */
  className?: string;
  children: ReactNode;
}

/** A table that keeps its width and scrolls sideways inside its card. */
export const ScrollingTable: FC<ScrollingTableProps> = ({
  caption,
  stale,
  className,
  children,
}) => {
  const captionId = useId();
  return (
    <SidewaysScroll labelledBy={captionId}>
      <table className={clsx(styles.table, className, stale && styles.stale)}>
        <caption id={captionId} className="visually-hidden">
          {caption}
        </caption>
        {children}
      </table>
    </SidewaysScroll>
  );
};

interface SidewaysScrollProps {
  /** The id of the caption that names the table. */
  labelledBy: string;
  children: ReactNode;
}

/** The box a table scrolls sideways in, where it is wider than the box. */
export const SidewaysScroll: FC<SidewaysScrollProps> = ({
  labelledBy,
  children,
}) => {
  const [scrolls, setScrolls] = useState(false);
  const scrollRef = useResizeObserver((entry) => {
    setScrolls(entry.target.scrollWidth > entry.target.clientWidth);
  });
  return (
    // Where the table is wider than its box, the box scrolls sideways, so it
    // is a named region and a keyboard stop, to be scrolled with the arrows.
    <div
      ref={scrollRef}
      className={scrollStyles.scroll}
      role={scrolls ? "region" : undefined}
      aria-labelledby={scrolls ? labelledBy : undefined}
      tabIndex={scrolls ? 0 : undefined}
    >
      {children}
    </div>
  );
};

/** Said, for screen readers, over rows kept from before a failed update. */
export const StaleNote: FC = () => (
  <p className="visually-hidden">
    These counts are from before the last update failed.
  </p>
);

/** A figure that is absent, such as the time of a monitor that never ran. */
export const Missing: FC = () => (
  <>
    <span aria-hidden="true" className={styles.missing}>
      —
    </span>
    <span className="visually-hidden">none</span>
  </>
);

/** A percentile of time, or a dash where nothing was timed. */
export const Seconds: FC<{ seconds: number | null }> = ({ seconds }) => (
  <td className={styles.num}>
    {seconds === null ? <Missing /> : formatDuration(seconds)}
  </td>
);

export const Count: FC<{ value: number; failed?: boolean }> = ({
  value,
  failed,
}) => (
  <td
    className={clsx(
      styles.num,
      value === 0 && styles.zero,
      failed && value > 0 && styles.failed
    )}
    data-state={failed ? (value > 0 ? "failed" : "none") : undefined}
  >
    {formatCount(value)}
  </td>
);

const BREAK_AFTER = {
  /** A slash or underscore, as in names and registry paths. */
  name: /(?<=[/_])/,
  /** An underscore or dot, as in setting keys such as `tls.cert`. */
  key: /(?<=[_.])/,
};

/** A name that may wrap after the given marks rather than mid-word. */
export const Breakable: FC<{
  text: string;
  after?: keyof typeof BREAK_AFTER;
}> = ({ text, after = "name" }) => (
  <>
    {text.split(BREAK_AFTER[after]).map((part, i) => (
      <Fragment key={i}>
        {i > 0 && <wbr />}
        {part}
      </Fragment>
    ))}
  </>
);
