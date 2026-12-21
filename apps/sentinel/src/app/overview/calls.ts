import type {
  CallsWindow,
  UiCalls,
  UiCallsBucket,
} from "../../types/api-types";

export const WINDOWS: readonly CallsWindow[] = ["15m", "1h", "6h", "24h"];
export const DEFAULT_WINDOW: CallsWindow = "1h";

export const isCallsWindow = (value: string): value is CallsWindow =>
  WINDOWS.some((window) => window === value);

const WINDOW_WORDS: Record<CallsWindow, string> = {
  "15m": "the last 15 minutes",
  "1h": "the last hour",
  "6h": "the last 6 hours",
  "24h": "the last 24 hours",
};

export type Series = "terminate" | "reject" | "errors";
export const SERIES: readonly Series[] = ["terminate", "reject", "errors"];

/**
 * Where a bucket stands against what the server has counted:
 * `before` ends before counting began, so its zeros mean nothing;
 * `started` holds the moment counting began, so is counted only from it;
 * `current` is the last, the one now falls in, counted so far;
 * `whole` is counted in full.
 */
export type BucketKind = "before" | "started" | "current" | "whole";

export interface ChartBucket extends UiCallsBucket {
  index: number;
  startMs: number;
  endMs: number;
  kind: BucketKind;
  /** Calls per minute. */
  rate: number;
}

export interface CallsModel {
  window: CallsWindow;
  bucketSeconds: number;
  sinceMs: number;
  /** The x-axis runs from the first bucket's start to the last's end. */
  fromMs: number;
  toMs: number;
  buckets: ChartBucket[];
  /** The longest run of whole buckets, drawn as the line. */
  line: ChartBucket[];
  /** The y-axis top, in calls per minute. */
  top: number;
}

const bucketKind = (
  startMs: number,
  endMs: number,
  sinceMs: number,
  last: boolean
): BucketKind => {
  if (endMs <= sinceMs) return "before";
  if (last) return "current";
  return startMs < sinceMs ? "started" : "whole";
};

// Each top halves to a value as round as itself, for the midpoint label.
const NICE = [1, 1.2, 1.6, 2, 3, 4, 6, 8, 10];
// The peak stays clear of the top gridline, so it doesn't read as clipped.
const HEADROOM = 1.05;

/** A round axis top a little above `max`; 1 when there is nothing. */
export const niceTop = (max: number): number => {
  if (max <= 0) return 1;
  const want = max * HEADROOM;
  const decade = 10 ** Math.floor(Math.log10(want));
  for (const step of NICE) {
    // Rounded so float noise (6 * 0.1) can't skip a step.
    const top = Number((step * decade).toPrecision(6));
    if (top >= want) return top;
  }
  return 10 * decade;
};

export const callsModel = (data: UiCalls): CallsModel => {
  const span = data.bucket_seconds * 1000;
  const sinceMs = Date.parse(data.since);
  const perMinute = 60 / data.bucket_seconds;
  const buckets = data.buckets.map((bucket, index): ChartBucket => {
    const startMs = Date.parse(bucket.start);
    const endMs = startMs + span;
    return {
      ...bucket,
      index,
      startMs,
      endMs,
      kind: bucketKind(
        startMs,
        endMs,
        sinceMs,
        index === data.buckets.length - 1
      ),
      rate: bucket.calls * perMinute,
    };
  });
  // Only the first bucket can start before counting began and only the last
  // is current, so the whole buckets are one run.
  const line = buckets.filter((bucket) => bucket.kind === "whole");
  const max = Math.max(0, ...line.map((bucket) => bucket.rate));
  return {
    window: data.window,
    bucketSeconds: data.bucket_seconds,
    sinceMs,
    fromMs: buckets[0]?.startMs ?? 0,
    toMs: buckets.at(-1)?.endMs ?? 0,
    buckets,
    line,
    top: niceTop(max),
  };
};

const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export const formatCount = (count: number): string => NUMBER.format(count);

// The viewer's local time, on a 24-hour clock.
const CLOCK = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const CLOCK_SECONDS = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

const dayOf = (ms: number): string => new Date(ms).toDateString();

export const clock = (ms: number, seconds = false): string =>
  (seconds ? CLOCK_SECONDS : CLOCK).format(ms);

/** A bucket's span, with its day when that isn't the window's last day. */
export const bucketLabel = (model: CallsModel, bucket: ChartBucket): string => {
  const seconds = model.bucketSeconds < 60;
  const span = `${clock(bucket.startMs, seconds)}–${clock(bucket.endMs, seconds)}`;
  return dayOf(bucket.startMs) === dayOf(model.toMs)
    ? span
    : `${DAY.format(bucket.startMs)}, ${span}`;
};

export interface Tick {
  ms: number;
  label: string;
}

// Tick steps in minutes, finest first. Each lands on round local times; the
// finest that fits the width is used, so labels never collide.
const TICK_STEPS: Record<CallsWindow, number[]> = {
  "15m": [3, 5, 10],
  "1h": [15, 30],
  "6h": [90, 180],
  "24h": [360, 720],
};
const MAX_TICKS = 6;
const TICK_PX = 72;

const localMidnights = (fromMs: number, toMs: number): Date[] => {
  const days: Date[] = [];
  const day = new Date(fromMs);
  day.setHours(0, 0, 0, 0);
  while (day.getTime() <= toMs) {
    days.push(new Date(day));
    day.setDate(day.getDate() + 1);
  }
  return days;
};

/**
 * Clock-time labels at round local times across the window, as many as the
 * width allows up to six. On the 6h and 24h windows a label at midnight
 * gives the date instead, so the day a time is on is never in doubt.
 */
export const ticks = (model: CallsModel, width: number): Tick[] => {
  const spanMinutes = (model.toMs - model.fromMs) / 60000;
  const fit = Math.max(2, Math.min(MAX_TICKS, Math.floor(width / TICK_PX)));
  const steps = TICK_STEPS[model.window];
  const step =
    steps.find((minutes) => Math.floor(spanMinutes / minutes) + 1 <= fit) ??
    steps.at(-1) ??
    60;
  const dated = model.window === "6h" || model.window === "24h";
  const found: Tick[] = [];
  for (const midnight of localMidnights(model.fromMs, model.toMs)) {
    for (let minutes = 0; minutes < 24 * 60; minutes += step) {
      // Set from midnight, not added, so a daylight-saving change can't shift it.
      const at = new Date(midnight);
      at.setHours(0, minutes, 0, 0);
      const ms = at.getTime();
      if (ms < model.fromMs || ms > model.toMs) continue;
      found.push({
        ms,
        label: dated && minutes === 0 ? DAY.format(ms) : clock(ms),
      });
    }
  }
  return found;
};

const plural = (count: number, noun: string, nouns = `${noun}s`): string =>
  `${formatCount(count)} ${count === 1 ? noun : nouns}`;

export const seriesCount = (count: number, series: Series): string =>
  series === "errors"
    ? plural(count, "error")
    : plural(count, series, `${series}s`);

export const callsCount = (count: number): string => plural(count, "call");

/** The chart's text alternative. */
export const summary = (data: UiCalls, model: CallsModel): string => {
  const parts = [
    `Calls over ${WINDOW_WORDS[data.window]}: ${callsCount(data.calls)}`,
    ...SERIES.map((series) => seriesCount(data[series], series)),
  ];
  let text = parts.join(", ") + ".";
  const peak = model.line.reduce<ChartBucket | undefined>(
    (best, bucket) => (best && best.rate >= bucket.rate ? best : bucket),
    undefined
  );
  if (peak && peak.calls > 0) {
    text += ` Peak ${formatCount(peak.rate)} per minute at ${clock(peak.startMs, model.bucketSeconds < 60)}.`;
  }
  if (model.sinceMs > model.fromMs) {
    text += ` Counting began at ${clock(model.sinceMs)}; there is no data before it.`;
  }
  return text;
};
