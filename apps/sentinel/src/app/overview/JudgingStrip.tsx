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
const LONE_R = 2.5;

export interface StripScale {
  x: (ms: number) => number;
  centre: (bucket: ChartBucket) => number;
}

const stripY = (model: CallsModel, seconds: number): number =>
  STRIP_H -
  (Math.min(seconds, model.judgingTop) / model.judgingTop) *
    (STRIP_H - STRIP_TOP);

type Point = [number, number];

const segments = (points: Point[]): string =>
  points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x},${y}`).join(" ");

// Like the chart's line, each run passes through its buckets' centres, held
// flat to the outer edges of its first and last.
const runPoints = (
  model: CallsModel,
  scale: StripScale,
  run: ChartBucket[],
  percentile: Percentile
): Point[] => {
  const first = run[0];
  const last = run.at(-1);
  if (!first || !last) return [];
  const y = (bucket: ChartBucket) =>
    stripY(model, bucket[FIELD[percentile]] ?? 0);
  return [
    [scale.x(first.startMs), y(first)],
    ...run.map((bucket): Point => [scale.centre(bucket), y(bucket)]),
    [scale.x(last.endMs), y(last)],
  ];
};

// From the p95 along the top and back along the p50, so the band has an edge
// at each end of its run.
const bandPath = (
  model: CallsModel,
  scale: StripScale,
  run: ChartBucket[]
): string =>
  `${segments([
    ...runPoints(model, scale, run, "p95"),
    ...runPoints(model, scale, run, "p50").reverse(),
  ])} Z`;

interface LoneProps {
  model: CallsModel;
  scale: StripScale;
  bucket: ChartBucket;
  percentile: Percentile;
  /** The bucket is counted only in part. */
  partial?: boolean;
}

// A bucket with no neighbour to join: a dot at its p50 and a tick up to its
// p95, since one bucket's worth of line or band would be a speck.
const Lone: FC<LoneProps> = ({ model, scale, bucket, percentile, partial }) => {
  const x = scale.centre(bucket);
  const y50 = stripY(model, bucket.judging_p50 ?? 0);
  const marks = partial
    ? { "data-partial": bucket.kind }
    : { "data-start": bucket.start, "data-buckets": 1 };
  return percentile === "p50" ? (
    <circle
      className={clsx(styles.lone, partial && styles.faint)}
      cx={x}
      cy={y50}
      r={LONE_R}
      {...marks}
    />
  ) : (
    <path
      className={clsx(styles.tick, partial && styles.faint)}
      d={segments([
        [x, y50],
        [x, stripY(model, bucket.judging_p95 ?? 0)],
      ])}
      {...marks}
    />
  );
};

/**
 * The judging-time strip's marks, in its SVG: for each run of buckets with
 * judged calls, the p50 as a line and a band from it up to the p95; a bucket
 * alone between gaps as a dot and a tick; and the buckets counted only in
 * part drawn the same way, faint.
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
      {/* The band first, so the p50 line is drawn over its lower edge. */}
      {[...PERCENTILES].reverse().map((percentile) => (
        <g key={percentile} data-judging={percentile}>
          {runs.map((run) => {
            const [first, second] = run;
            if (!first) return null;
            if (!second) {
              return (
                <Lone
                  key={first.index}
                  model={model}
                  scale={scale}
                  bucket={first}
                  percentile={percentile}
                />
              );
            }
            return (
              <path
                key={first.index}
                className={percentile === "p50" ? styles.p50 : styles.band}
                d={
                  percentile === "p50"
                    ? segments(runPoints(model, scale, run, "p50"))
                    : bandPath(model, scale, run)
                }
                data-start={first.start}
                data-buckets={run.length}
              />
            );
          })}
          {partial.map((bucket) => (
            <Lone
              key={bucket.index}
              model={model}
              scale={scale}
              bucket={bucket}
              percentile={percentile}
              partial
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

// The p50's key is its line; the p95's is the band whose top it is.
const Key: FC<{ percentile: Percentile }> = ({ percentile }) => (
  <svg aria-hidden="true" width={18} height={8} className={styles.key}>
    {percentile === "p50" ? (
      <line className={styles.p50} x1={1} x2={17} y1={4} y2={4} />
    ) : (
      <rect className={styles.band} x={1} y={0} width={16} height={8} />
    )}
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
