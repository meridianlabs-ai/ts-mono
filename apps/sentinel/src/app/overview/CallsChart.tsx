import clsx from "clsx";
import { FC, KeyboardEvent, PointerEvent, useId, useState } from "react";

import { useResizeObserver } from "@tsmono/react/hooks";

import type { CallsResponse } from "../../types/api-types";

import {
  bucketLabel,
  callsCount,
  callsModel,
  CallsModel,
  ChartBucket,
  clock,
  formatCount,
  judgingText,
  SERIES,
  Series,
  seriesCount,
  summary,
  ticks,
} from "./calls";
import styles from "./CallsChart.module.css";
import {
  JudgingAxis,
  JudgingLegend,
  JudgingLines,
  STRIP_H,
  STRIP_TOP,
} from "./JudgingStrip";

const AREA_H = 200;
const PAD_TOP = 8;
const LANE_H = 24;
// Keeps the 0 label clear of the first lane's label.
const LANES_TOP = AREA_H + 6;
const PLOT_H = LANES_TOP + SERIES.length * LANE_H;
const AXIS_H = 22;
// The judging-time strip and, under it, the x-axis both share.
const STRIP_SVG_H = STRIP_H + AXIS_H;
const MID_Y = PAD_TOP + (AREA_H - PAD_TOP) / 2;
// A tick label this near an edge would run past it centred, so is aligned to
// it: half the widest label ("Dec 20").
const EDGE_PX = 22;
const LABEL_CHAR_PX = 6.5;
// The readout sits right of the cursor until it would run off the plot.
const FLIP_PX = 180;

const laneY = (lane: number): number => LANES_TOP + lane * LANE_H + LANE_H / 2;

const SERIES_CLASS: Record<Series, string | undefined> = {
  terminate: styles.terminate,
  reject: styles.reject,
  errors: styles.errors,
};

/** A series' mark, centred on (cx, cy). A reject is larger for more than one. */
export const Mark: FC<{
  series: Series;
  cx: number;
  cy: number;
  count?: number;
  className?: string;
}> = ({ series, cx, cy, count = 1, className }) => {
  const shared = { className: clsx(SERIES_CLASS[series], className) };
  if (series === "terminate") {
    return (
      <rect {...shared} x={cx - 5} y={cy - 5} width={10} height={10} rx={2} />
    );
  }
  if (series === "reject") {
    return <circle {...shared} cx={cx} cy={cy} r={count > 1 ? 6 : 4.5} />;
  }
  return (
    <path
      {...shared}
      d={`M${cx},${cy - 5.5} L${cx + 6},${cy + 5} L${cx - 6},${cy + 5} Z`}
    />
  );
};

interface Scale {
  width: number;
  bucketWidth: number;
  x: (ms: number) => number;
  centre: (bucket: ChartBucket) => number;
  y: (rate: number) => number;
}

const scaleFor = (model: CallsModel, width: number): Scale => {
  const span = model.toMs - model.fromMs;
  const x = (ms: number) => ((ms - model.fromMs) / span) * width;
  return {
    width,
    bucketWidth: width / Math.max(model.buckets.length, 1),
    x,
    centre: (bucket) => (x(bucket.startMs) + x(bucket.endMs)) / 2,
    y: (rate) => AREA_H - (rate / model.top) * (AREA_H - PAD_TOP),
  };
};

// The line runs through each whole bucket's centre, held flat to the outer
// edges of the first and last so it fills the buckets it stands for.
const linePoints = (model: CallsModel, scale: Scale): [number, number][] => {
  const first = model.line[0];
  const last = model.line.at(-1);
  if (!first || !last) return [];
  return [
    [scale.x(first.startMs), scale.y(first.rate)],
    ...model.line.map((bucket): [number, number] => [
      scale.centre(bucket),
      scale.y(bucket.rate),
    ]),
    [scale.x(last.endMs), scale.y(last.rate)],
  ];
};

const path = (points: [number, number][]): string =>
  points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x},${y}`).join(" ");

const Hatch: FC<{ id: string }> = ({ id }) => (
  <pattern
    id={id}
    width={6}
    height={6}
    patternUnits="userSpaceOnUse"
    patternTransform="rotate(45)"
  >
    <line className={styles.hatch} x1={0} y1={0} x2={0} y2={6} />
  </pattern>
);

const BeforeRegion: FC<{
  model: CallsModel;
  scale: Scale;
  hatch: string;
  height: number;
  labelled: boolean;
}> = ({ model, scale, hatch, height, labelled }) => {
  const right = Math.min(Math.max(scale.x(model.sinceMs), 0), scale.width);
  if (right <= 0) return null;
  // The longest label that fits, by a generous estimate of its width.
  const label = !labelled
    ? undefined
    : [
        `No data before the server started at ${clock(model.sinceMs)}`,
        "No data before start",
        "No data",
      ].find((text) => text.length * LABEL_CHAR_PX + 24 <= right);
  const labelWidth = (label?.length ?? 0) * LABEL_CHAR_PX + 12;
  return (
    <g data-region="before">
      <rect x={0} y={0} width={right} height={height} fill={`url(#${hatch})`} />
      {label && (
        <>
          <rect
            className={styles.beforeLabelBack}
            x={right / 2 - labelWidth / 2}
            y={AREA_H / 2 - 11}
            width={labelWidth}
            height={20}
            rx={3}
          />
          <text
            className={styles.beforeLabel}
            x={right / 2}
            y={AREA_H / 2}
            textAnchor="middle"
            dominantBaseline="middle"
          >
            {label}
          </text>
        </>
      )}
    </g>
  );
};

interface ReadoutLine {
  text: string;
  series?: Series;
  note?: boolean;
}

/** What the readout says of a bucket, line by line. */
const readoutLines = (
  model: CallsModel,
  bucket: ChartBucket,
  shown: (series: Series) => boolean
): ReadoutLine[] => {
  const lines: ReadoutLine[] = [{ text: bucketLabel(model, bucket) }];
  if (bucket.kind === "before") {
    return [
      ...lines,
      {
        text: `No data: counting began at ${clock(model.sinceMs, true)}`,
        note: true,
      },
    ];
  }
  lines.push({
    text: `${callsCount(bucket.calls)}${bucket.kind === "current" ? " so far" : ""}`,
  });
  for (const series of SERIES) {
    if (shown(series) && bucket[series] > 0) {
      lines.push({ text: seriesCount(bucket[series], series), series });
    }
  }
  const judging = judgingText(
    bucket.judged,
    bucket.judging_p50,
    bucket.judging_p95
  );
  if (judging) lines.push({ text: judging });
  if (bucket.kind === "started") {
    lines.push({
      text: `Counted from ${clock(model.sinceMs, true)}`,
      note: true,
    });
  }
  if (bucket.kind === "current") {
    lines.push({ text: "In progress", note: true });
  }
  return lines;
};

const Readout: FC<{ lines: ReadoutLine[]; x: number; width: number }> = ({
  lines,
  x,
  width,
}) => {
  const position =
    x > width - FLIP_PX ? { right: width - x + 10 } : { left: x + 10 };
  const [time, ...rest] = lines;
  return (
    <div className={styles.readout} style={position} aria-hidden="true">
      <div className={styles.readoutTime}>{time?.text}</div>
      {rest.map((line) => (
        <div
          key={line.text}
          className={clsx(
            line.series && styles.readoutLine,
            line.note && styles.readoutNote
          )}
        >
          {line.series && (
            <svg width={12} height={12} className={styles.key}>
              <Mark series={line.series} cx={6} cy={6} />
            </svg>
          )}
          {line.text}
        </div>
      ))}
    </div>
  );
};

interface CallsChartProps {
  data: CallsResponse | undefined;
  /** No data, and none coming: the last fetch failed. */
  failed: boolean;
  muted: boolean;
  shown: (series: Series) => boolean;
}

/**
 * Calls per minute as a filled line, with the terminate, reject and errors
 * lanes and the judging-time strip under it on the same time axis; hover or
 * the arrow keys read a bucket.
 */
export const CallsChart: FC<CallsChartProps> = ({
  data,
  failed,
  muted,
  shown,
}) => {
  const [width, setWidth] = useState(0);
  const plotRef = useResizeObserver((entry) =>
    setWidth(entry.contentRect.width)
  );
  // The bucket under the cursor, by its start, so a poll that moves the
  // window on keeps it on the same time; it clears once it leaves the window.
  const [cursorMs, setCursorMs] = useState<number | null>(null);
  const hatch = `calls-hatch-${useId().replace(/[^\w-]/g, "")}`;

  const model = data ? callsModel(data) : undefined;
  const count = model?.buckets.length ?? 0;
  const scale = model && width > 0 ? scaleFor(model, width) : undefined;
  const at = model?.buckets.find((bucket) => bucket.startMs === cursorMs);
  if (cursorMs !== null && model && !at) setCursorMs(null);

  const readout = model && at ? readoutLines(model, at, shown) : undefined;

  const moveTo = (index: number | null): void => {
    const bucket =
      index === null
        ? undefined
        : model?.buckets[Math.min(Math.max(index, 0), count - 1)];
    setCursorMs(bucket?.startMs ?? null);
  };

  const pointAt = (event: PointerEvent<HTMLDivElement>): void => {
    if (!scale) return;
    const left = event.currentTarget.getBoundingClientRect().left;
    moveTo(Math.floor((event.clientX - left) / scale.bucketWidth));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (count === 0) return;
    const index = at?.index;
    // As a slider's PageUp and PageDown do: a tenth of the window.
    const page = Math.max(1, Math.round(count / 10));
    const from = (step: number) =>
      index === undefined ? count - 1 : index + step;
    const next: Record<string, number | null> = {
      ArrowLeft: from(-1),
      ArrowRight: from(1),
      PageDown: from(-page),
      PageUp: from(page),
      Home: 0,
      End: count - 1,
      Escape: null,
    };
    if (!(event.key in next)) return;
    event.preventDefault();
    moveTo(next[event.key] ?? null);
  };

  const line = model && scale ? linePoints(model, scale) : [];
  const areaPath =
    line.length > 0
      ? `${path(line)} L${line.at(-1)?.[0] ?? 0},${AREA_H} L${line[0]?.[0] ?? 0},${AREA_H} Z`
      : "";
  const current = model?.buckets.at(-1);
  const tickList = model && scale ? ticks(model, scale.width) : [];

  return (
    <div className={clsx(styles.chart, muted && styles.muted)}>
      <div
        className={clsx(styles.gutter, styles.mainGutter)}
        aria-hidden="true"
        style={{ height: PLOT_H }}
      >
        {model && (
          <>
            <span className={styles.gutterLabel} style={{ top: PAD_TOP }}>
              {formatCount(model.top)} / min
            </span>
            <span className={styles.gutterLabel} style={{ top: MID_Y }}>
              {formatCount(model.top / 2)}
            </span>
            <span className={styles.gutterLabel} style={{ top: AREA_H }}>
              0
            </span>
          </>
        )}
        {SERIES.map((series, lane) => (
          <span
            key={series}
            className={clsx(
              styles.gutterLabel,
              !shown(series) && styles.hidden
            )}
            style={{ top: laneY(lane) }}
          >
            {series}
          </span>
        ))}
      </div>
      <svg
        className={clsx(styles.svg, styles.mainSvg)}
        width={width}
        height={PLOT_H}
        role="img"
        aria-label={
          data && model
            ? summary(data, model)
            : failed
              ? "Calls: no data."
              : "Calls: loading."
        }
      >
        <defs>
          <Hatch id={hatch} />
        </defs>
        <line
          className={styles.grid}
          x1={0}
          x2={width}
          y1={PAD_TOP}
          y2={PAD_TOP}
        />
        <line className={styles.grid} x1={0} x2={width} y1={MID_Y} y2={MID_Y} />
        {SERIES.map((series, lane) => (
          <line
            key={series}
            className={styles.grid}
            x1={0}
            x2={width}
            y1={LANES_TOP + (lane + 1) * LANE_H}
            y2={LANES_TOP + (lane + 1) * LANE_H}
          />
        ))}
        {model && scale && (
          <g className={styles.drawn}>
            {current && current.kind === "current" && (
              <g data-region="current">
                <rect
                  className={styles.current}
                  x={scale.x(current.startMs)}
                  y={PAD_TOP}
                  width={scale.bucketWidth}
                  height={AREA_H - PAD_TOP}
                />
              </g>
            )}
            {areaPath && <path className={styles.area} d={areaPath} />}
            {line.length > 0 && (
              <path
                className={styles.line}
                d={path(line)}
                data-line={model.line.length}
              />
            )}
            {SERIES.filter(shown).map((series) => {
              const lane = SERIES.indexOf(series);
              return (
                <g key={series} data-lane={series}>
                  {model.buckets
                    .filter((bucket) => bucket[series] > 0)
                    .map((bucket) => (
                      <g
                        key={bucket.index}
                        data-start={bucket.start}
                        data-count={bucket[series]}
                        data-size={
                          series === "reject" && bucket[series] > 1
                            ? "large"
                            : undefined
                        }
                      >
                        <Mark
                          series={series}
                          cx={scale.centre(bucket)}
                          cy={laneY(lane)}
                          count={bucket[series]}
                        />
                      </g>
                    ))}
                </g>
              );
            })}
            <BeforeRegion
              model={model}
              scale={scale}
              hatch={hatch}
              height={PLOT_H}
              labelled
            />
          </g>
        )}
        <line
          className={styles.baseline}
          x1={0}
          x2={width}
          y1={AREA_H}
          y2={AREA_H}
        />
        {!model && failed && width > 0 && (
          <text
            className={styles.message}
            x={width / 2}
            y={AREA_H / 2}
            textAnchor="middle"
            dominantBaseline="middle"
          >
            No data
          </text>
        )}
        {at && scale && (
          <g>
            <line
              className={styles.cursor}
              x1={scale.centre(at)}
              x2={scale.centre(at)}
              y1={0}
              y2={PLOT_H}
            />
            {at.kind === "whole" && (
              <circle
                className={styles.dot}
                cx={scale.centre(at)}
                cy={scale.y(at.rate)}
                r={3.5}
              />
            )}
          </g>
        )}
      </svg>
      <div className={styles.stripLegend}>
        <JudgingLegend data={data} loading={!data && !failed} muted={muted} />
      </div>
      <div
        className={clsx(styles.gutter, styles.stripGutter)}
        aria-hidden="true"
        style={{ height: STRIP_SVG_H }}
      >
        {model && <JudgingAxis model={model} className={styles.gutterLabel} />}
      </div>
      <svg
        className={clsx(styles.svg, styles.stripSvg)}
        width={width}
        height={STRIP_SVG_H}
        aria-hidden="true"
        data-strip="judging"
      >
        <defs>
          <Hatch id={`${hatch}-strip`} />
        </defs>
        <line
          className={styles.grid}
          x1={0}
          x2={width}
          y1={STRIP_TOP}
          y2={STRIP_TOP}
        />
        {model && scale && (
          <g className={styles.drawn}>
            {current && current.kind === "current" && (
              <rect
                className={styles.current}
                x={scale.x(current.startMs)}
                y={0}
                width={scale.bucketWidth}
                height={STRIP_H}
              />
            )}
            <JudgingLines model={model} scale={scale} at={at} />
            <BeforeRegion
              model={model}
              scale={scale}
              hatch={`${hatch}-strip`}
              height={STRIP_H}
              labelled={false}
            />
          </g>
        )}
        <line
          className={styles.baseline}
          x1={0}
          x2={width}
          y1={STRIP_H}
          y2={STRIP_H}
        />
        {scale &&
          tickList.map((tick) => {
            const x = scale.x(tick.ms);
            const anchor =
              x < EDGE_PX ? "start" : x > width - EDGE_PX ? "end" : "middle";
            return (
              <g key={tick.ms}>
                <line
                  className={styles.tickMark}
                  x1={x}
                  x2={x}
                  y1={STRIP_H}
                  y2={STRIP_H + 4}
                />
                <text
                  className={styles.tick}
                  x={x}
                  y={STRIP_H + 16}
                  textAnchor={anchor}
                >
                  {tick.label}
                </text>
              </g>
            );
          })}
        {at && scale && (
          <line
            className={styles.cursor}
            x1={scale.centre(at)}
            x2={scale.centre(at)}
            y1={0}
            y2={STRIP_H}
          />
        )}
      </svg>
      <div ref={plotRef} className={styles.plot}>
        {readout && scale && at && (
          <Readout lines={readout} x={scale.centre(at)} width={scale.width} />
        )}
        {model && scale && (
          <div
            className={styles.cursorTarget}
            style={{ bottom: AXIS_H }}
            role="slider"
            tabIndex={0}
            aria-label="Time bucket"
            aria-orientation="horizontal"
            aria-valuemin={1}
            aria-valuemax={count}
            aria-valuenow={(at?.index ?? count - 1) + 1}
            aria-valuetext={
              readout?.map((line) => line.text).join(", ") ??
              "Use the arrow keys to read each time bucket"
            }
            onKeyDown={onKeyDown}
            onFocus={() =>
              setCursorMs((now) => now ?? model.buckets.at(-1)?.startMs ?? null)
            }
            onBlur={() => moveTo(null)}
            onPointerDown={pointAt}
            onPointerMove={pointAt}
            // A finger lifted keeps its reading; a mouse leaving clears it.
            onPointerLeave={(event) => {
              if (event.pointerType !== "touch") moveTo(null);
            }}
            onPointerCancel={() => moveTo(null)}
          />
        )}
      </div>
    </div>
  );
};
