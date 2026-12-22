import clsx from "clsx";
import { FC, Fragment, useId, useState } from "react";

import { useResizeObserver } from "@tsmono/react/hooks";

import type { UiMonitor, UiMonitors } from "../../types/api-types";
import { ConfigCard } from "../configuration/ConfigCard";
import { utcDateTime } from "../configuration/details";
import { useMonitors } from "../server/polled";
import { formatElapsed } from "../shell/elapsed";
import { useNow } from "../shell/useNow";

import { formatCount, formatDuration } from "./calls";
import {
  binRange,
  failureTitle,
  formatScore,
  localTime,
  outOfRangeText,
  scoreCount,
  scoresText,
  sharedNames,
} from "./monitors";
import styles from "./MonitorsCard.module.css";

// Rows drawn while the first answer loads, so the card doesn't jump far.
const LOADING_ROWS = 3;
const COLUMNS = 11;

/** The Overview's Monitors card: how each monitor has fared since the start. */
export const MonitorsCard: FC = () => {
  const { data, failing } = useMonitors();
  const loading = data === undefined && !failing;
  const stale = data !== undefined && failing;

  return (
    <div className={styles.card}>
      <ConfigCard
        title="Monitors"
        busy={loading}
        control={data && <Since since={data.since} />}
      >
        {data === undefined && failing ? (
          <p className={styles.message}>The monitors could not be read.</p>
        ) : data?.monitors.length === 0 ? (
          <p className={styles.message}>none</p>
        ) : (
          <>
            {stale && (
              <p className="visually-hidden">
                These counts are from before the last update failed.
              </p>
            )}
            <MonitorsTable data={data} stale={stale} />
          </>
        )}
      </ConfigCard>
    </div>
  );
};

// In local time, as the chart above and the failure times below are.
const Since: FC<{ since: string }> = ({ since }) => {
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

interface MonitorsTableProps {
  data: UiMonitors | undefined;
  stale: boolean;
}

const MonitorsTable: FC<MonitorsTableProps> = ({ data, stale }) => {
  const tableId = useId();
  const [scrolls, setScrolls] = useState(false);
  const scrollRef = useResizeObserver((entry) => {
    setScrolls(entry.target.scrollWidth > entry.target.clientWidth);
  });
  const now = useNow(60_000);
  const shared = data ? sharedNames(data.monitors) : new Set<string>();
  return (
    // Where the table is wider than its box, the box scrolls sideways, so it
    // is a named region and a keyboard stop, to be scrolled with the arrows.
    <div
      ref={scrollRef}
      className={styles.scroll}
      role={scrolls ? "region" : undefined}
      aria-labelledby={scrolls ? tableId : undefined}
      tabIndex={scrolls ? 0 : undefined}
    >
      <table className={clsx(styles.table, stale && styles.stale)}>
        <caption id={tableId} className="visually-hidden">
          Monitors table, counted since the server started
        </caption>
        <colgroup>
          <col className={styles.monitorColumn} />
          <col className={styles.stageColumn} />
          <col className={styles.countColumn} />
          <col className={styles.countColumn} />
          <col className={styles.wideCountColumn} />
          <col className={styles.wideCountColumn} />
          <col className={styles.timeColumn} />
          <col className={styles.timeColumn} />
          <col className={styles.meanColumn} />
          <col className={styles.scoresColumn} />
          <col className={styles.failureColumn} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className={styles.sticky}>
              Monitor
            </th>
            <th scope="col">Stage</th>
            <th scope="col" className={styles.num}>
              Runs
            </th>
            <th scope="col" className={styles.num}>
              Failed
            </th>
            <th scope="col" className={styles.num}>
              Abstained
            </th>
            <th scope="col" className={styles.num}>
              Cancelled
            </th>
            <th scope="col" className={styles.num}>
              <abbr title="Median working time">p50</abbr>
            </th>
            <th scope="col" className={styles.num}>
              <abbr title="95th percentile working time">p95</abbr>
            </th>
            <th scope="col" className={styles.num}>
              Mean score
            </th>
            <th scope="col" className={styles.scores}>
              Scores
            </th>
            <th scope="col">Last failure</th>
          </tr>
        </thead>
        <tbody>
          {data
            ? data.monitors.map((monitor) => (
                <MonitorRow
                  key={`${monitor.path} ${monitor.stage}`}
                  monitor={monitor}
                  showPath={shared.has(monitor.name)}
                  now={now}
                />
              ))
            : Array.from({ length: LOADING_ROWS }, (_, i) => (
                <tr key={i} aria-hidden="true">
                  <td className={clsx(styles.monitor, styles.sticky)}>
                    <span className={styles.placeholder} />
                    <span className={styles.placeholderNote} />
                  </td>
                  {Array.from({ length: COLUMNS - 1 }, (_, j) => (
                    <td key={j}>
                      <span className={styles.placeholder} />
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
};

/** A figure that is absent, such as the time of a monitor that never ran. */
const Missing: FC = () => (
  <>
    <span aria-hidden="true" className={styles.missing}>
      —
    </span>
    <span className="visually-hidden">none</span>
  </>
);

const Count: FC<{ value: number; failed?: boolean }> = ({ value, failed }) => (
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

const Seconds: FC<{ seconds: number | null }> = ({ seconds }) => (
  <td className={styles.num}>
    {seconds === null ? <Missing /> : formatDuration(seconds)}
  </td>
);

/** A name that may wrap after a slash or underscore rather than mid-word. */
const Breakable: FC<{ text: string }> = ({ text }) => (
  <>
    {text.split(/(?<=[/_])/).map((part, i) => (
      <Fragment key={i}>
        {i > 0 && <wbr />}
        {part}
      </Fragment>
    ))}
  </>
);

interface MonitorRowProps {
  monitor: UiMonitor;
  /** Another instance has this name, so the path tells them apart. */
  showPath: boolean;
  now: number;
}

const MonitorRow: FC<MonitorRowProps> = ({ monitor, showPath, now }) => {
  return (
    <tr className={clsx(monitor.runs === 0 && styles.idle)}>
      <th
        scope="row"
        className={clsx(styles.monitor, styles.sticky)}
        title={monitor.path}
      >
        <span className={styles.name}>
          <Breakable text={monitor.name} />
        </span>
        {monitor.registry_name !== monitor.name && (
          <span className={styles.note} title="Registry name">
            <Breakable text={monitor.registry_name} />
          </span>
        )}
        {showPath && (
          <span className={styles.note} title="Path in the sentinel">
            at <Breakable text={monitor.path} />
          </span>
        )}
      </th>
      <td className={styles.stage}>{monitor.stage}</td>
      <Count value={monitor.runs} />
      <Count value={monitor.failed} failed />
      <Count value={monitor.abstained} />
      <Count value={monitor.cancelled} />
      <Seconds seconds={monitor.working_p50} />
      <Seconds seconds={monitor.working_p95} />
      <td className={styles.num}>
        {monitor.mean_score === null ? (
          <Missing />
        ) : (
          formatScore(monitor.mean_score)
        )}
      </td>
      <td className={styles.scores}>
        <Histogram scores={monitor.scores} outOfRange={monitor.out_of_range} />
      </td>
      <td>
        {monitor.last_failure === null ? (
          <Missing />
        ) : (
          <span className={styles.failure}>
            <span
              className={styles.exception}
              title={monitor.last_failure.exception}
            >
              {monitor.last_failure.exception}
            </span>
            <span className={styles.failureTime}>
              {" · "}
              <time
                dateTime={monitor.last_failure.at}
                title={failureTitle(monitor.last_failure.at)}
              >
                {localTime(monitor.last_failure.at, now)}
              </time>
            </span>
          </span>
        )}
      </td>
    </tr>
  );
};

const BAR_W = 6;
const BAR_GAP = 2;
const HIST_H = 20;
const HIST_W = 10 * BAR_W + 9 * BAR_GAP;

/** Ten bars of the scores from 0 to 1, each as tall as its share of the most. */
const Histogram: FC<{ scores: number[]; outOfRange: number }> = ({
  scores,
  outOfRange,
}) => {
  const most = Math.max(...scores);
  return (
    <span className={styles.histogram}>
      <svg
        role="img"
        aria-label={scoresText(scores, outOfRange)}
        width={HIST_W}
        height={HIST_H}
        viewBox={`0 0 ${HIST_W} ${HIST_H}`}
        className={styles.bars}
      >
        <line
          className={styles.baseline}
          x1={0}
          x2={HIST_W}
          y1={HIST_H - 0.5}
          y2={HIST_H - 0.5}
        />
        {scores.map((count, bin) => {
          const h =
            count === 0 ? 0 : Math.max(2, Math.round((count / most) * HIST_H));
          const x = bin * (BAR_W + BAR_GAP);
          return (
            <g key={bin} data-bin={bin} data-count={count}>
              <title>{`${binRange(bin)}: ${scoreCount(count)}`}</title>
              <rect
                className={styles.hit}
                x={x}
                y={0}
                width={BAR_W}
                height={HIST_H}
              />
              {h > 0 && (
                <rect
                  className={styles.bar}
                  x={x}
                  y={HIST_H - h}
                  width={BAR_W}
                  height={h}
                />
              )}
            </g>
          );
        })}
      </svg>
      {outOfRange > 0 && (
        <span
          aria-hidden="true"
          className={styles.outOfRange}
          title={outOfRangeText(outOfRange)}
        >
          {formatCount(outOfRange)} outside 0–1
        </span>
      )}
    </span>
  );
};
