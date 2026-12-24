import clsx from "clsx";
import { FC, Fragment, ReactNode, useId, useState } from "react";

import { useResizeObserver } from "@tsmono/react/hooks";

import { utcDateTime } from "../configuration/details";
import {
  useDecisions,
  useEndpoints,
  useModelRoles,
  useMonitors,
} from "../server/polled";
import { useNow } from "../shell/useNow";

import { formatCount, formatDuration } from "./calls";
import { localTime } from "./monitors";
import scrollStyles from "./SidewaysScroll.module.css";
import styles from "./Tables.module.css";

/**
 * Says once, over the tables of counts, what they count from. Each table's
 * answer carries the same start, so the first that has loaded gives it.
 */
export const CountedSince: FC = () => {
  const now = useNow(60_000);
  const decisions = useDecisions().data;
  const monitors = useMonitors().data;
  const modelRoles = useModelRoles().data;
  const endpoints = useEndpoints().data;
  const since =
    decisions?.since ??
    monitors?.since ??
    modelRoles?.since ??
    endpoints?.since;
  if (since === undefined) return null;
  return (
    <p
      className={styles.since}
      title="These tables do not follow the Calls chart's window."
    >
      Counts below are since the server started at{" "}
      {/* In local time, as the chart above and the failure times below are. */}
      <time
        className={styles.sinceTime}
        dateTime={since}
        title={utcDateTime(since)}
      >
        {localTime(since, now)}
      </time>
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
