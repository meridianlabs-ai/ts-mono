import clsx from "clsx";
import { FC, ReactNode } from "react";

import { useInFlight } from "../server/polled";

import styles from "./InFlightStrip.module.css";

const HELP = {
  judging:
    "judging: places taken by calls being judged, against the max_agent_calls limit. Up to three tries of one call share a place.",
  generating:
    "awaiting_reply: tries sent to the model provider whose reply hasn't finished coming back",
  humanReview: "awaiting_review: calls waiting for a person to decide",
};

const format = (count: number): string => count.toLocaleString("en-US");

/** A count, a placeholder while loading, or a dash when it could not be read. */
const Count: FC<{ value: number | undefined; loading: boolean }> = ({
  value,
  loading,
}) => {
  if (value !== undefined) return <>{format(value)}</>;
  if (loading)
    return <span aria-hidden="true" className={styles.placeholder} />;
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="visually-hidden">unknown</span>
    </>
  );
};

interface CellProps {
  label: string;
  help: string;
  className?: string;
  state?: string;
  children: ReactNode;
}

const Cell: FC<CellProps> = ({ label, help, className, state, children }) => (
  <div className={clsx(styles.cell, className)} data-state={state}>
    <dt className={styles.label} title={help}>
      {label}
    </dt>
    {children}
  </div>
);

const JudgingBar: FC<{ judging: number; max: number }> = ({ judging, max }) => {
  const limit =
    judging > max
      ? ", over the limit"
      : judging === max
        ? ", at the limit"
        : "";
  return (
    <div
      role="meter"
      aria-label="Judging"
      aria-valuemin={0}
      aria-valuemax={max}
      // aria-valuenow must lie within the range; the text carries the truth.
      aria-valuenow={Math.min(judging, max)}
      aria-valuetext={`${format(judging)} of ${format(max)}${limit}`}
      className={styles.bar}
    >
      <div
        className={styles.fill}
        style={{ width: `${Math.min(judging / max, 1) * 100}%` }}
      />
    </div>
  );
};

/** Calls in flight now: judging against the limit, generating, and human review. */
export const InFlightStrip: FC = () => {
  const { data, failing } = useInFlight();
  const loading = data === undefined && !failing;
  const full = data !== undefined && data.judging >= data.max_agent_calls;
  const waiting = data !== undefined && data.human_review > 0;

  const stale = failing && data !== undefined;

  return (
    <section aria-label="Calls in flight" aria-busy={loading}>
      {stale && (
        <p className="visually-hidden">
          These counts may be out of date: the last update failed.
        </p>
      )}
      <dl className={clsx(styles.strip, stale && styles.stale)}>
        <Cell
          label="Judging"
          help={HELP.judging}
          className={clsx(styles.judging, full && styles.full)}
          state={full ? "full" : undefined}
        >
          <dd className={styles.judgingValue}>
            {data ? (
              <JudgingBar judging={data.judging} max={data.max_agent_calls} />
            ) : (
              <div aria-hidden="true" className={styles.bar} />
            )}
            <span className={styles.ratio}>
              <strong className={styles.count}>
                <Count value={data?.judging} loading={loading} />
              </strong>{" "}
              <span className={styles.of}>
                of <Count value={data?.max_agent_calls} loading={loading} />
              </span>
            </span>
          </dd>
        </Cell>
        <Cell label="Generating" help={HELP.generating}>
          <dd className={styles.count}>
            <Count value={data?.running} loading={loading} />
          </dd>
        </Cell>
        <Cell
          label="Human review"
          help={HELP.humanReview}
          className={clsx(waiting ? styles.waiting : data && styles.none)}
          state={data ? (waiting ? "waiting" : "none") : undefined}
        >
          <dd className={styles.count}>
            <Count value={data?.human_review} loading={loading} />
          </dd>
        </Cell>
      </dl>
    </section>
  );
};
