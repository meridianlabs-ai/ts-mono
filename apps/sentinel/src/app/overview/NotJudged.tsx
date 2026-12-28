import clsx from "clsx";
import { FC, useId } from "react";

import type { NotJudgedCount } from "../../types/api-types";
import { reasonWords } from "../calls/ended";

import { formatCount } from "./calls";
import { Mark } from "./CallsChart";
import styles from "./NotJudged.module.css";

const PERCENT = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 0,
});

/** A share of the calls, as a percentage: "56%", and "<1%" for a sliver. */
export const share = (count: number, calls: number): string => {
  if (calls <= 0) return "—";
  const part = count / calls;
  return part > 0 && part < 0.01 ? "<1%" : PERCENT.format(part);
};

const keyOf = (counted: NotJudgedCount): string =>
  `${counted.reason}:${counted.unreadable_code ?? ""}`;

const Reasons: FC<{
  counts: readonly NotJudgedCount[];
  calls: number;
  labelledBy: string;
}> = ({ counts, calls, labelledBy }) => (
  <ul className={styles.reasons} aria-labelledby={labelledBy}>
    {counts.map((counted) => (
      <li key={keyOf(counted)} className={styles.reason}>
        <span className={styles.words}>
          {reasonWords(counted.reason, counted.unreadable_code)}
        </span>
        <span className={styles.count}>{formatCount(counted.count)}</span>
        <span className={styles.share}>{share(counted.count, calls)}</span>
      </li>
    ))}
  </ul>
);

/**
 * Under the Calls chart: the calls of the window that failed, by why, with
 * each reason's count and its share of all calls, and apart from them the
 * calls that ended for a reason outside the server. The failures stand out
 * when there are any.
 */
export const NotJudged: FC<{
  counts: readonly NotJudgedCount[];
  /** All calls of the window. */
  calls: number;
  /** Whether the counts may be out of date. */
  muted: boolean;
}> = ({ counts, calls, muted }) => {
  const failedId = useId();
  const elsewhereId = useId();
  const failures = counts.filter((counted) => counted.failure);
  const elsewhere = counts.filter((counted) => !counted.failure);
  const failed = failures.reduce((sum, counted) => sum + counted.count, 0);
  const ended = elsewhere.reduce((sum, counted) => sum + counted.count, 0);
  return (
    <div
      className={clsx(styles.notJudged, muted && styles.muted)}
      data-muted={muted || undefined}
    >
      <section
        className={clsx(styles.group, failed > 0 && styles.failing)}
        data-failing={failed > 0 || undefined}
      >
        <h3 id={failedId} className={styles.heading}>
          {failed > 0 ? (
            <>
              <svg
                aria-hidden="true"
                width={12}
                height={12}
                className={styles.key}
              >
                <Mark series="errors" cx={6} cy={6} />
              </svg>
              {formatCount(failed)} of {formatCount(calls)} calls failed (
              {share(failed, calls)})
            </>
          ) : (
            "No failed calls"
          )}
        </h3>
        {failed > 0 && (
          <Reasons counts={failures} calls={calls} labelledBy={failedId} />
        )}
      </section>
      {ended > 0 && (
        <section className={styles.group}>
          <h3 id={elsewhereId} className={styles.heading}>
            {formatCount(ended)} ended for a reason outside the server
          </h3>
          <Reasons counts={elsewhere} calls={calls} labelledBy={elsewhereId} />
        </section>
      )}
    </div>
  );
};
