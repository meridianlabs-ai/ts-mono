import clsx from "clsx";
import { FC, ReactNode } from "react";

import type { CallsResponse } from "../../types/api-types";

import {
  CallsModel,
  ChartBucket,
  durationLabel,
  isPartial,
  judgingRuns,
  judgingValue,
} from "./calls";
import styles from "./JudgingStrip.module.css";

export const STRIP_TOP = 6;
/** The strip's baseline, its 0. */
export const STRIP_H = 80;

type Percentile = "p50" | "p95";
const PERCENTILES: readonly Percentile[] = ["p50", "p95"];
const FIELD = {
  p50: "judging_p50",
  p95: "judging_p95",
} as const satisfies Record<Percentile, keyof ChartBucket>;
const LINE_CLASS: Record<Percentile, string | undefined> = {
  p50: styles.p50,
  p95: styles.p95,
};
// A run of one bucket is drawn at least this wide, so it shows on a narrow
// chart, and a dashed one shows at least one dash.
const MIN_RUN_PX = 8;

export interface StripScale {
  x: (ms: number) => number;
  centre: (bucket: ChartBucket) => number;
}

const stripY = (model: CallsModel, seconds: number): number =>
  STRIP_H -
  (Math.min(seconds, model.judgingTop) / model.judgingTop) *
    (STRIP_H - STRIP_TOP);

const path = (points: [number, number][]): string =>
  points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x},${y}`).join(" ");

// Like the chart's line, each run passes through its buckets' centres, held
// flat to the outer edges of its first and last.
const runPoints = (
  model: CallsModel,
  scale: StripScale,
  run: ChartBucket[],
  percentile: Percentile
): [number, number][] => {
  const first = run[0];
  const last = run.at(-1);
  if (!first || !last) return [];
  const y = (bucket: ChartBucket) =>
    stripY(model, bucket[FIELD[percentile]] ?? 0);
  let left = scale.x(first.startMs);
  let right = scale.x(last.endMs);
  if (right - left < MIN_RUN_PX) {
    const centre = (left + right) / 2;
    left = centre - MIN_RUN_PX / 2;
    right = centre + MIN_RUN_PX / 2;
  }
  return [
    [left, y(first)],
    ...run.map((bucket): [number, number] => [scale.centre(bucket), y(bucket)]),
    [right, y(last)],
  ];
};

/**
 * The judging-time strip's two lines, and the buckets counted only in part
 * drawn faint and apart from them, in its SVG.
 */
export const JudgingLines: FC<{
  model: CallsModel;
  scale: StripScale;
  at: ChartBucket | undefined;
}> = ({ model, scale, at }) => {
  const runs = judgingRuns(model);
  const partial = model.buckets.filter(
    (bucket) => isPartial(bucket) && bucket.judged > 0
  );
  return (
    <>
      {PERCENTILES.map((percentile) => (
        <g key={percentile} data-judging={percentile}>
          {runs.map((run) => (
            <path
              key={run[0]?.index}
              className={LINE_CLASS[percentile]}
              d={path(runPoints(model, scale, run, percentile))}
              data-start={run[0]?.start}
              data-buckets={run.length}
            />
          ))}
          {partial.map((bucket) => (
            <path
              key={bucket.index}
              className={clsx(LINE_CLASS[percentile], styles.faint)}
              d={path(runPoints(model, scale, [bucket], percentile))}
              data-partial={bucket.kind}
            />
          ))}
        </g>
      ))}
      {at &&
        (at.kind === "whole" || isPartial(at)) &&
        PERCENTILES.map((percentile) => {
          const seconds = at[FIELD[percentile]];
          return seconds === null ? null : (
            <circle
              key={percentile}
              className={styles.dot}
              cx={scale.centre(at)}
              cy={stripY(model, seconds)}
              r={3}
            />
          );
        })}
    </>
  );
};

/** The strip's y-axis labels, for the chart's label gutter. */
export const JudgingAxis: FC<{ model: CallsModel; className?: string }> = ({
  model,
  className,
}) => (
  <>
    <span className={className} style={{ top: STRIP_TOP }}>
      {durationLabel(model.judgingTop)}
    </span>
    <span className={className} style={{ top: STRIP_H }}>
      0
    </span>
  </>
);

const Key: FC<{ percentile: Percentile }> = ({ percentile }) => (
  <svg aria-hidden="true" width={18} height={8} className={styles.key}>
    <line className={LINE_CLASS[percentile]} x1={1} x2={17} y1={4} y2={4} />
  </svg>
);

/** The strip's title and its legend: each line's key and its window value. */
export const JudgingLegend: FC<{
  data: CallsResponse | undefined;
  loading: boolean;
  muted: boolean;
}> = ({ data, loading, muted }) => {
  const value = (percentile: Percentile): ReactNode => {
    if (data) return judgingValue(data[FIELD[percentile]]);
    if (loading)
      return <span aria-hidden="true" className={styles.placeholder} />;
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="visually-hidden">unknown</span>
      </>
    );
  };
  return (
    <div className={styles.legend}>
      <span className={styles.title}>Judging time</span>
      <span className={styles.entries}>
        {PERCENTILES.map((percentile) => (
          <span key={percentile} className={styles.entry}>
            <Key percentile={percentile} />
            {percentile}{" "}
            <span
              className={clsx(styles.value, muted && styles.muted)}
              data-muted={muted || undefined}
              data-judging-value={percentile}
            >
              {value(percentile)}
            </span>
          </span>
        ))}
      </span>
    </div>
  );
};
