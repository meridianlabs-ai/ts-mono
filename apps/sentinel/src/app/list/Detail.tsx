import clsx from "clsx";
import { FC, Fragment, ReactNode } from "react";

import { formatCount } from "../overview/calls";
import { Mark } from "../overview/CallsChart";
import marks from "../overview/Marks.module.css";
import { Missing } from "../overview/OverviewTable";

import styles from "./Detail.module.css";
import { Time, timeTip } from "./ListPage";

/** Said in place of a page of one thing; the trail above leads back. */
export const Instead: FC<{
  /** Names the page for a screen reader: "Session". */
  title: string;
  busy?: boolean;
  children: ReactNode;
}> = ({ title, busy, children }) => (
  <section className={styles.page} aria-label={title} aria-busy={busy}>
    <div className={styles.instead}>{children}</div>
  </section>
);

/**
 * Said where the server has nothing for the number in the address: it
 * removed the record, or it has started again since the number was given.
 */
export const NotHeld: FC<{
  title: string;
  /** What it is, in the singular and the plural: "session", "sessions". */
  what: string;
  whats: string;
}> = ({ title, what, whats }) => (
  <Instead title={title}>
    <h2 className={styles.gone}>This {what} is no longer available</h2>
    <p>
      The server keeps a limited number of {whats}, and numbers them from 1
      again each time it starts.
    </p>
  </Instead>
);

/** A value set as code is: an id. */
export const Code: FC<{ children: ReactNode }> = ({ children }) => (
  <span className={styles.mono}>{children}</span>
);

/** A time in the line under the name: "started 24 Dec 10:02:11". */
export const When: FC<{ label: string; at: string | null }> = ({
  label,
  at,
}) => {
  const ms = at === null ? null : Date.parse(at);
  return (
    <span title={timeTip(ms)}>
      {label} <Time at={ms} />
    </span>
  );
};

/** One of the figures at the right of the name: what it is, over its value. */
export const Figure: FC<{
  label: string;
  /** Mutes the value: a count of none. */
  quiet?: boolean;
  children: ReactNode;
}> = ({ label, quiet, children }) => (
  <div className={styles.figure}>
    <dt>{label}</dt>
    <dd className={clsx(quiet && styles.quiet)}>{children}</dd>
  </div>
);

/** A count among the figures, muted where it is none, and a dash where the server sent none. */
export const CountFigure: FC<{ label: string; value: number | null }> = ({
  label,
  value,
}) => (
  <Figure label={label} quiet={value === 0 || value === null}>
    {value === null ? <Missing /> : formatCount(value)}
  </Figure>
);

/**
 * A count of rejects, terminates or errors among the figures: after the
 * Calls chart's mark for it where there are any, and muted where there are
 * none.
 */
export const MarkedFigure: FC<{
  label: string;
  series: "reject" | "terminate" | "errors";
  value: number;
}> = ({ label, series, value }) => (
  <Figure label={label} quiet={value === 0}>
    {value > 0 && (
      <svg aria-hidden="true" width={12} height={12} className={styles.mark}>
        <Mark series={series} cx={6} cy={6} />
      </svg>
    )}
    {formatCount(value)}
  </Figure>
);

/**
 * The page of one session, sample, call or task: its name at the left, with what
 * it is in one tight line beneath, and at the right the figures that say how
 * it went; over the rows it lists, which fill what is left of the window.
 */
export const Detail: FC<{
  /** Its name, large. */
  name: ReactNode;
  /** The whole name, for a hover tip where it is cut. */
  tip?: string;
  /** What it is: "Eval session". */
  kind: string;
  /** Its id, or whose it is, right after what it is. */
  id?: ReactNode;
  /** What else is said of it in the line beneath the name, in order. */
  about: ReactNode[];
  /** The figures at the right, where it has any. */
  figures?: ReactNode;
  children: ReactNode;
}> = ({ name, tip, kind, id, about, figures, children }) => (
  <div className={clsx(styles.page, marks.marks)}>
    <div className={styles.header}>
      <div className={styles.what}>
        <h2 className={styles.name} title={tip}>
          {name}
        </h2>
        <p className={styles.about}>
          <span className={styles.kind}>{kind}</span>
          {id !== undefined && <> {id}</>}
          {about.map((part, i) => (
            <Fragment key={i}>
              <span aria-hidden="true"> · </span>
              {part}
            </Fragment>
          ))}
        </p>
      </div>
      {figures !== undefined && <dl className={styles.figures}>{figures}</dl>}
    </div>
    <div className={styles.rows}>{children}</div>
  </div>
);
