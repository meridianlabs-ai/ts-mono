import clsx from "clsx";
import { FC, ReactNode } from "react";

import { ConfigCard } from "../configuration/ConfigCard";

import { clock, dayOf, formatCount, shortDay } from "./calls";
import { Missing, StaleNote } from "./OverviewTable";
import styles from "./TableCard.module.css";
import table from "./Tables.module.css";

interface TableCardProps {
  title: string;
  /** A hover tip on the title. */
  hint: string;
  /** Sits at the end of the card's header. */
  control?: ReactNode;
  /** Whether the server has answered with rows, and how many; undefined until it has. */
  rows: number | undefined;
  /** Whether the latest update failed. */
  failing: boolean;
  /** Said where the first answer failed: "The tasks could not be read." */
  unread: string;
  /** Said in place of the table where the server has no rows. */
  none: string;
  /** What the rows are, for the note over rows from before a failed update. */
  what: string;
  /** Said under the table: how many rows are listed of how many there are. */
  note?: string;
  /** Set on the page, as for the colours of the chart's marks. */
  className?: string;
  /** The table. */
  children: ReactNode;
}

/**
 * A page of one card that holds one table of rows the server lists: busy
 * until the first answer, and saying so where that answer failed, where
 * there are no rows, and where the rows are from before a failed update.
 */
export const TableCard: FC<TableCardProps> = ({
  title,
  hint,
  control,
  rows,
  failing,
  unread,
  none,
  what,
  note,
  className,
  children,
}) => (
  <div className={clsx(styles.page, className)}>
    <div className={styles.card}>
      <ConfigCard
        title={title}
        hint={hint}
        busy={rows === undefined && !failing}
        control={control}
      >
        {rows === undefined && failing ? (
          <p className={table.message}>{unread}</p>
        ) : rows === 0 ? (
          <p className={table.message}>{none}</p>
        ) : (
          <>
            {rows !== undefined && failing && <StaleNote what={what} />}
            {children}
            {note && <p className={styles.note}>{note}</p>}
          </>
        )}
      </ConfigCard>
    </div>
  </div>
);

// Rows drawn while the first answer loads, so the card doesn't jump far.
const LOADING_ROWS = 3;

/** The rows a table shows until its first answer, hidden from screen readers. */
export const PlaceholderRows: FC<{ columns: number }> = ({ columns }) => (
  <>
    {Array.from({ length: LOADING_ROWS }, (_, i) => (
      <tr key={i} aria-hidden="true">
        {Array.from({ length: columns }, (_, j) => (
          <td key={j}>
            <span className={table.placeholder} />
          </td>
        ))}
      </tr>
    ))}
  </>
);

/** A count's cell, or a dash where there is none. */
export const Figure: FC<{ value: number | null }> = ({ value }) => (
  <td className={table.num}>
    {value === null ? <Missing /> : formatCount(value)}
  </td>
);

interface TimeCellProps {
  /** The time, in milliseconds since the epoch, or null where there is none. */
  at: number | null;
  /** Set against the cell's end, as a column of figures is. */
  end?: boolean;
}

/** A day and a clock time to the second, with the year in a hover tip. */
export const TimeCell: FC<TimeCellProps> = ({ at, end }) =>
  at === null ? (
    <td className={clsx(end && table.num)}>
      <Missing />
    </td>
  ) : (
    <td
      className={clsx(styles.time, end && styles.timeEnd)}
      title={`${dayOf(at)} ${clock(at, true)}`}
    >
      <span className={styles.day}>{shortDay(at)}</span> {clock(at, true)}
    </td>
  );

/** Said in place of a name or an id the server did not send. */
export const NotShown: FC<{ what: string; why: string }> = ({ what, why }) => (
  <span className={styles.notShown} title={why}>
    {what} not shown
  </span>
);

/** The class of a cell that holds a name or an id. */
export const NAME_CELL = styles.name;

/** The class of a row's header that holds its name. */
export const ROW_NAME = clsx(styles.name, styles.rowName);
