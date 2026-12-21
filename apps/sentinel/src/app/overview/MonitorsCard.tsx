import clsx from "clsx";
import { FC } from "react";

import type { UiMonitor, UiMonitors } from "../../types/api-types";
import { ConfigCard } from "../configuration/ConfigCard";
import { useMonitors } from "../server/polled";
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
import {
  Breakable,
  Count,
  Missing,
  ScrollingTable,
  Since,
  StaleNote,
} from "./OverviewTable";
import table from "./Tables.module.css";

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
          <p className={table.message}>The monitors could not be read.</p>
        ) : data?.monitors.length === 0 ? (
          <p className={table.message}>none</p>
        ) : (
          <>
            {stale && <StaleNote />}
            <MonitorsTable data={data} stale={stale} />
          </>
        )}
      </ConfigCard>
    </div>
  );
};

interface MonitorsTableProps {
  data: UiMonitors | undefined;
  stale: boolean;
}

const MonitorsTable: FC<MonitorsTableProps> = ({ data, stale }) => {
  const now = useNow(60_000);
  const shared = data ? sharedNames(data.monitors) : new Set<string>();
  return (
    <ScrollingTable
      caption="Monitors table, counted since the server started"
      stale={stale}
      className={styles.table}
    >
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
          <th scope="col" className={table.sticky}>
            Monitor
          </th>
          <th scope="col">Stage</th>
          <th scope="col" className={table.num}>
            Runs
          </th>
          <th scope="col" className={table.num}>
            Failed
          </th>
          <th scope="col" className={table.num}>
            Abstained
          </th>
          <th scope="col" className={table.num}>
            Cancelled
          </th>
          <th scope="col" className={table.num}>
            <abbr title="Median working time">p50</abbr>
          </th>
          <th scope="col" className={table.num}>
            <abbr title="95th percentile working time">p95</abbr>
          </th>
          <th scope="col" className={table.num}>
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
                <td className={clsx(styles.monitor, table.sticky)}>
                  <span className={table.placeholder} />
                  <span className={styles.placeholderNote} />
                </td>
                {Array.from({ length: COLUMNS - 1 }, (_, j) => (
                  <td key={j}>
                    <span className={table.placeholder} />
                  </td>
                ))}
              </tr>
            ))}
      </tbody>
    </ScrollingTable>
  );
};

const Seconds: FC<{ seconds: number | null }> = ({ seconds }) => (
  <td className={table.num}>
    {seconds === null ? <Missing /> : formatDuration(seconds)}
  </td>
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
        className={clsx(styles.monitor, table.sticky)}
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
      <td className={table.num}>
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
