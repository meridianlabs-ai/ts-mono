import { FC, ReactNode } from "react";
import { Link } from "react-router";

import styles from "./Detail.module.css";

/** The way back from a page of one thing to the list it was opened from. */
export const Back: FC<{ to: string; children: ReactNode }> = ({
  to,
  children,
}) => (
  <Link to={to} className={styles.back}>
    ← {children}
  </Link>
);

/** Said in place of a page of one thing, under the way back. */
export const Instead: FC<{
  /** Names the page for a screen reader: "Session". */
  title: string;
  back: ReactNode;
  busy?: boolean;
  children: ReactNode;
}> = ({ title, back, busy, children }) => (
  <section className={styles.page} aria-label={title} aria-busy={busy}>
    <div className={styles.header}>{back}</div>
    <div className={styles.instead}>{children}</div>
  </section>
);

/**
 * Said where the server holds nothing of the number in the address: it has
 * made way for newer ones, or the server has started again since.
 */
export const NotHeld: FC<{
  title: string;
  back: ReactNode;
  /** What it is, in the singular and the plural: "session", "sessions". */
  what: string;
  whats: string;
}> = ({ title, back, what, whats }) => (
  <Instead title={title} back={back}>
    <h1 className={styles.gone}>This {what} is not held any more</h1>
    <p>
      The server keeps the latest {whats} since it started. This one has made
      way for newer ones, or the server has started again since, and numbers its{" "}
      {whats} afresh.
    </p>
  </Instead>
);

/** One fact of the header: what it is, and its value. */
export const Fact: FC<{ label: string; children: ReactNode }> = ({
  label,
  children,
}) => (
  <div className={styles.fact}>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

/** A value set as code is: an id. */
export const Code: FC<{ children: ReactNode }> = ({ children }) => (
  <span className={styles.mono}>{children}</span>
);

/**
 * The page of one thing: its way back, its name and its facts, over the rows
 * it lists, which fill what is left of the window.
 */
export const Detail: FC<{
  back: ReactNode;
  name: ReactNode;
  facts: ReactNode;
  children: ReactNode;
}> = ({ back, name, facts, children }) => (
  <div className={styles.page}>
    <div className={styles.header}>
      {back}
      <h1 className={styles.name}>{name}</h1>
      <dl className={styles.facts}>{facts}</dl>
    </div>
    <div className={styles.rows}>{children}</div>
  </div>
);
