import clsx from "clsx";
import { FC, Fragment, ReactNode } from "react";

import styles from "./Details.module.css";
import type { Shown } from "./settings";

export const Rows: FC<{ className?: string; children: ReactNode }> = ({
  className,
  children,
}) => <dl className={clsx(styles.rows, className)}>{children}</dl>;

interface RowProps {
  label: ReactNode;
  /** Puts the label above the value, for a value that needs the width. */
  stacked?: boolean;
  children: ReactNode;
}

export const Row: FC<RowProps> = ({ label, stacked, children }) => (
  <div className={clsx(styles.row, stacked && styles.stacked)}>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

export const Value: FC<{ shown: Shown; mono?: boolean }> = ({
  shown,
  mono,
}) => (
  <span
    className={clsx(mono && styles.mono, shown.none && styles.secondary)}
    title={shown.title}
  >
    {shown.text}
  </span>
);

export const none: Shown = { text: "none", none: true };

/** Text, or "none" when it is null or empty. */
export const orNone = (text: string | null): Shown =>
  text === null || text === "" ? none : { text, none: false };

/** A snake_case key that may wrap after an underscore rather than mid-word. */
export const Key: FC<{ name: string }> = ({ name }) => (
  <span className={styles.mono}>
    {name.split("_").map((part, i) => (
      <Fragment key={i}>
        {i > 0 && (
          <>
            _<wbr />
          </>
        )}
        {part}
      </Fragment>
    ))}
  </span>
);
