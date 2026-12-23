import type {
  CallsBucket,
  CallsResponse,
  CallsWindow,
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

export interface ChartBucket extends CallsBucket {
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
  /** The judging-time strip's y-axis top, in seconds. */
  judgingTop: number;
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

/**
 * A bucket counted only in part, the current one or the one counting began
 * in, whose judging time the strip draws faint and apart from the lines: a
 * percentile of part of a bucket is a fair reading, unlike a count of part of
 * one, but it may be of only a few calls, and joining it would make the line
 * look as continuous as the counts are not.
 */
export const isPartial = (bucket: ChartBucket): boolean =>
  bucket.kind === "current" || bucket.kind === "started";

/** The buckets the judging-time strip draws, in the lines or apart. */
export const judgingDrawn = (buckets: ChartBucket[]): ChartBucket[] =>
  buckets.filter((bucket) => bucket.kind === "whole" || isPartial(bucket));

/**
 * Runs of consecutive whole buckets with a judging time, which the strip
 * draws as lines; a bucket with none judged breaks the line.
 */
export const judgingRuns = (model: CallsModel): ChartBucket[][] => {
  const runs: ChartBucket[][] = [];
  let run: ChartBucket[] = [];
  for (const bucket of model.buckets) {
    if (bucket.kind === "whole" && bucket.judged > 0) {
      run.push(bucket);
    } else if (run.length > 0) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length > 0) runs.push(run);
  return runs;
};

// Axis tops in seconds, each a round number in the unit it is shown in.
const DURATION_TOPS = [
  0.001, 0.002, 0.003, 0.005, 0.01, 0.02, 0.03, 0.04, 0.06, 0.08, 0.1, 0.2, 0.3,
  0.4, 0.6, 0.8, 1, 1.5, 2, 3, 4, 6, 8, 10, 15, 20, 30, 45, 60, 90, 120, 180,
  300, 600, 900, 1200,
];

/** A round axis top a little above `max` seconds; a second when there is nothing. */
export const durationTop = (max: number): number => {
  if (max <= 0) return 1;
  const want = max * HEADROOM;
  return DURATION_TOPS.find((top) => top >= want) ?? 1200;
};

// The server reads 1000 seconds or more as 1000.
const OVERFLOW = 1000;
// Seconds up to two minutes, as the Settings card gives 90 as "90s".
const MOST_SECONDS = 120;
const TWO_FIGURES = new Intl.NumberFormat("en-US", {
  minimumSignificantDigits: 2,
  maximumSignificantDigits: 2,
});

const twoFigures = (value: number): number => Number(value.toPrecision(2));

/**
 * A judging time to two significant figures, as the server's bins are within
 * about 26% of the exact time: "450ms", "1.2s", "90s", "3.5m". Under a
 * millisecond the server is within a millisecond, so "<1ms"; 1000 seconds
 * stands for that or more, "≥17m".
 */
export const formatDuration = (seconds: number): string => {
  if (seconds >= OVERFLOW) return `≥${formatCount(Math.round(OVERFLOW / 60))}m`;
  if (seconds < 0.001) return "<1ms";
  const rounded = twoFigures(seconds);
  if (rounded < 1) return `${TWO_FIGURES.format(twoFigures(rounded * 1000))}ms`;
  if (rounded <= MOST_SECONDS) return `${TWO_FIGURES.format(rounded)}s`;
  return `${TWO_FIGURES.format(twoFigures(seconds / 60))}m`;
};

/** An axis value in seconds, as round as it is: "300ms", "5s", "90s", "2m". */
export const durationLabel = (seconds: number): string => {
  if (seconds < 1) return `${formatCount(seconds * 1000)}ms`;
  if (seconds <= MOST_SECONDS) return `${formatCount(seconds)}s`;
  return `${formatCount(seconds / 60)}m`;
};

/** A percentile as the legend shows it, "none" when no call was judged. */
export const judgingValue = (seconds: number | null): string =>
  seconds === null ? "none" : formatDuration(seconds);

/** A bucket's or the window's judging time in words, for readouts and labels. */
export const judgingText = (
  judged: number,
  p50: number | null,
  p95: number | null
): string | undefined =>
  judged > 0 && p50 !== null && p95 !== null
    ? `${formatCount(judged)} judged: p50 ${formatDuration(p50)}, p95 ${formatDuration(p95)}`
    : undefined;

export const callsModel = (data: CallsResponse): CallsModel => {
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
  // In order the buckets are: those that end before counting began, at most
  // one holding its start, the whole ones, then the current one; so the whole
  // buckets are one run.
  const line = buckets.filter((bucket) => bucket.kind === "whole");
  const max = Math.max(0, ...line.map((bucket) => bucket.rate));
  const slowest = Math.max(
    0,
    ...judgingDrawn(buckets).map((bucket) => bucket.judging_p95 ?? 0)
  );
  return {
    window: data.window,
    bucketSeconds: data.bucket_seconds,
    sinceMs,
    fromMs: buckets[0]?.startMs ?? 0,
    toMs: buckets.at(-1)?.endMs ?? 0,
    buckets,
    line,
    top: niceTop(max),
    judgingTop: durationTop(slowest),
  };
};

const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export const formatCount = (count: number): string => NUMBER.format(count);

interface ZoneFormats {
  clock: Intl.DateTimeFormat;
  clockSeconds: Intl.DateTimeFormat;
  day: Intl.DateTimeFormat;
}

// Formats by time zone; `undefined` is the viewer's own, which the app uses.
// Tests pass a zone to check daylight-saving days.
const zoneFormats = new Map<string | undefined, ZoneFormats>();

const formats = (timeZone: string | undefined): ZoneFormats => {
  const found = zoneFormats.get(timeZone);
  if (found) return found;
  const made = {
    clock: new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }),
    clockSeconds: new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }),
    day: new Intl.DateTimeFormat("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
  };
  zoneFormats.set(timeZone, made);
  return made;
};

/** A date, "Jun 1, 2026", in the viewer's time zone. */
export const dayOf = (ms: number, timeZone?: string): string =>
  formats(timeZone).day.format(ms);

/** A date without its year, "Jun 1", in the viewer's time zone. */
export const shortDay = (ms: number, timeZone?: string): string =>
  formats(timeZone)
    .day.formatToParts(ms)
    .filter((part) => part.type === "month" || part.type === "day")
    .map((part) => part.value)
    .join(" ");

/** A clock time on a 24-hour clock, in the viewer's time zone. */
export const clock = (ms: number, seconds = false, timeZone?: string): string =>
  (seconds ? formats(timeZone).clockSeconds : formats(timeZone).clock).format(
    ms
  );

const minuteOfDay = (ms: number, timeZone?: string): number => {
  let minutes = 0;
  for (const part of formats(timeZone).clock.formatToParts(ms)) {
    if (part.type === "hour") minutes += Number(part.value) * 60;
    if (part.type === "minute") minutes += Number(part.value);
  }
  return minutes;
};

/** A bucket's span, with its day when that isn't the window's last day. */
export const bucketLabel = (model: CallsModel, bucket: ChartBucket): string => {
  const seconds = model.bucketSeconds < 60;
  const span = `${clock(bucket.startMs, seconds)}–${clock(bucket.endMs, seconds)}`;
  return dayOf(bucket.startMs) === dayOf(model.toMs)
    ? span
    : `${shortDay(bucket.startMs)}, ${span}`;
};

export interface Tick {
  ms: number;
  label: string;
}

// Tick steps in minutes, each a round interval of local time.
const TICK_STEPS: Record<CallsWindow, number[]> = {
  "15m": [1, 2, 3, 5, 10, 15],
  "1h": [5, 10, 15, 20, 30, 60],
  "6h": [30, 60, 90, 120, 180, 360],
  "24h": [120, 180, 240, 360, 720],
};
// The design asks for five labels; the step whose interval comes nearest
// five across the window is used, among those far enough apart to read.
const TARGET_TICKS = 5;
// The widest label ("Dec 20") with room either side.
const MIN_TICK_PX = 56;
// Every zone's offset from UTC is a whole number of quarter hours, so an
// instant on a quarter hour in UTC is on one in local time too.
const ZONE_GRAIN = 15;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

const tickStep = (window: CallsWindow, spanMinutes: number, width: number) => {
  const steps = TICK_STEPS[window];
  const readable = steps.filter(
    (step) => (width * step) / spanMinutes >= MIN_TICK_PX
  );
  const candidates = readable.length > 0 ? readable : steps.slice(-1);
  let best = candidates[0] ?? 60;
  for (const step of candidates) {
    const off = Math.abs(spanMinutes / step - TARGET_TICKS);
    // On a tie the wider step wins: fewer labels, never more than six.
    if (off <= Math.abs(spanMinutes / best - TARGET_TICKS)) best = step;
  }
  return best;
};

/**
 * Clock-time labels at round local times across the window: about five, or
 * fewer, further apart, when the chart is narrow. On the 6h and 24h windows a
 * label at midnight gives the date instead, so the day a time is on is never
 * in doubt. Ticks are found by walking real instants and keeping those whose
 * local time is a multiple of the step, so a daylight-saving change neither
 * repeats a tick nor leaves the repeated hour without one.
 */
export const ticks = (
  model: CallsModel,
  width: number,
  timeZone?: string
): Tick[] => {
  const spanMinutes = (model.toMs - model.fromMs) / 60000;
  const step = tickStep(model.window, spanMinutes, width);
  const grain = gcd(step, ZONE_GRAIN) * 60000;
  const dated = model.window === "6h" || model.window === "24h";
  const found: Tick[] = [];
  for (
    let ms = Math.ceil(model.fromMs / grain) * grain;
    ms <= model.toMs;
    ms += grain
  ) {
    const minutes = minuteOfDay(ms, timeZone);
    if (minutes % step !== 0) continue;
    found.push({
      ms,
      label:
        dated && minutes === 0
          ? shortDay(ms, timeZone)
          : clock(ms, false, timeZone),
    });
  }
  return found;
};

export const plural = (
  count: number,
  noun: string,
  nouns = `${noun}s`
): string => `${formatCount(count)} ${count === 1 ? noun : nouns}`;

export const seriesCount = (count: number, series: Series): string =>
  series === "errors"
    ? plural(count, "error")
    : plural(count, series, `${series}s`);

export const callsCount = (count: number): string => plural(count, "call");

/** The chart's text alternative. */
export const summary = (data: CallsResponse, model: CallsModel): string => {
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
  text +=
    data.judging_p50 !== null && data.judging_p95 !== null
      ? ` Judging time of ${plural(data.judged, "judged call")}: p50 ${formatDuration(data.judging_p50)}, p95 ${formatDuration(data.judging_p95)}.`
      : " No calls judged.";
  if (model.sinceMs > model.fromMs) {
    text += ` Counting began at ${clock(model.sinceMs)}; there is no data before it.`;
  }
  return text;
};
