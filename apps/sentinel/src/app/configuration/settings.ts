import type {
  ConfigurationResponse,
  SettingInfo,
  SettingSource,
  SettingValue,
} from "../../types/api-types";

export interface Shown {
  text: string;
  none: boolean;
  /** The exact number and its unit, where the text puts it in a larger unit. */
  title?: string;
}

export interface SettingRow {
  key: string;
  value: Shown;
  source: SettingSource;
  changed: boolean;
  /** The default, only where the value differs from it. */
  default: Shown | null;
}

export interface RowGroup {
  name: string;
  rows: SettingRow[];
}

const NONE: Shown = { text: "none", none: true };

type Unit = "seconds" | "bytes";

// The units `sentinel serve --help` and docs/server.qmd give each option.
const UNITS: Record<string, Unit> = {
  judging_timeout: "seconds",
  review_timeout: "seconds",
  keepalive: "seconds",
  task_expiry: "seconds",
  sample_expiry: "seconds",
  timestamp_window: "seconds",
  max_body_bytes: "bytes",
};

// Required options, which have no default to show.
const NO_DEFAULT = new Set(["sentinel"]);

const unitOf = (key: string): Unit | undefined =>
  Object.hasOwn(UNITS, key) ? UNITS[key] : undefined;

const largestExact = (
  value: number,
  steps: readonly (readonly [number, string])[],
  smallest: string
): string => {
  for (const [size, label] of steps) {
    if (value !== 0 && value % size === 0) return `${value / size}${label}`;
  }
  return `${value}${smallest}`;
};

const TIME_STEPS = [
  [86400, "d"],
  [3600, "h"],
  [60, "m"],
] as const;

const SIZE_STEPS = [
  [2 ** 30, " GiB"],
  [2 ** 20, " MiB"],
  [2 ** 10, " KiB"],
] as const;

/** Seconds in the largest unit that holds them exactly: 300 is "5m", 90 is "90s". */
export const formatSeconds = (seconds: number): string =>
  largestExact(seconds, TIME_STEPS, "s");

/** Bytes in the largest binary unit that holds them exactly: 67108864 is "64 MiB". */
export const formatBytes = (bytes: number): string =>
  largestExact(bytes, SIZE_STEPS, bytes === 1 ? " byte" : " bytes");

export const show = (
  value: SettingValue,
  unlimited: boolean,
  unit?: Unit
): Shown => {
  if (unlimited) return { text: "no limit", none: false };
  if (value === null) return NONE;
  if (Array.isArray(value)) {
    return value.length === 0 ? NONE : { text: value.join(", "), none: false };
  }
  if (typeof value === "number" && unit) {
    const text = unit === "seconds" ? formatSeconds(value) : formatBytes(value);
    return {
      text,
      none: false,
      title: `${value} ${value === 1 ? unit.slice(0, -1) : unit}`,
    };
  }
  return { text: String(value), none: false };
};

// An empty list and null are both shown as "none", so they count as equal.
const orNull = (value: SettingValue): SettingValue =>
  Array.isArray(value) && value.length === 0 ? null : value;

const sameValue = (a: SettingValue, b: SettingValue): boolean => {
  const [x, y] = [orNull(a), orNull(b)];
  return Array.isArray(x) && Array.isArray(y)
    ? x.length === y.length && x.every((item, i) => item === y[i])
    : x === y;
};

const isDefault = (setting: SettingInfo): boolean =>
  setting.unlimited || setting.default_unlimited
    ? setting.unlimited === setting.default_unlimited
    : sameValue(setting.value, setting.default);

const settingRow = (setting: SettingInfo): SettingRow => ({
  key: setting.key,
  value: show(setting.value, setting.unlimited, unitOf(setting.key)),
  source: setting.source,
  changed: setting.source !== null && setting.source !== "default",
  default:
    setting.source === null || NO_DEFAULT.has(setting.key) || isDefault(setting)
      ? null
      : show(setting.default, setting.default_unlimited, unitOf(setting.key)),
});

const hostPort = (host: string, port: number): string =>
  host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`;

// One row only when it can carry one true source and one default; otherwise
// host and port stay two rows.
const hostPortRow = (
  host: SettingInfo,
  port: SettingInfo
): SettingRow | null => {
  if (
    host.source !== port.source ||
    typeof host.value !== "string" ||
    typeof port.value !== "number"
  ) {
    return null;
  }
  const row = {
    key: "host, port",
    value: { text: hostPort(host.value, port.value), none: false },
    source: host.source,
    changed: settingRow(host).changed,
  };
  if (host.source === null || (isDefault(host) && isDefault(port))) {
    return { ...row, default: null };
  }
  if (typeof host.default !== "string" || typeof port.default !== "number") {
    return null;
  }
  return {
    ...row,
    default: { text: hostPort(host.default, port.default), none: false },
  };
};

const groupRows = (settings: SettingInfo[]): SettingRow[] => {
  const rows: SettingRow[] = [];
  let pending: SettingInfo | null = null;
  for (const setting of settings) {
    if (pending) {
      const merged =
        setting.key === "port" ? hostPortRow(pending, setting) : null;
      if (merged) {
        rows.push(merged);
        pending = null;
        continue;
      }
      rows.push(settingRow(pending));
      pending = null;
    }
    if (setting.key === "host") pending = setting;
    else rows.push(settingRow(setting));
  }
  if (pending) rows.push(settingRow(pending));
  return rows;
};

export const rowGroups = (configuration: ConfigurationResponse): RowGroup[] =>
  configuration.groups
    .map((group) => ({ name: group.name, rows: groupRows(group.settings) }))
    .filter((group) => group.rows.length > 0);

export const changedOnly = (groups: RowGroup[]): RowGroup[] =>
  groups
    .map((group) => ({ ...group, rows: group.rows.filter((r) => r.changed) }))
    .filter((group) => group.rows.length > 0);

export const countRows = (groups: RowGroup[]): number =>
  groups.reduce((total, group) => total + group.rows.length, 0);

export const sourcesKnown = (groups: RowGroup[]): boolean =>
  groups.some((group) => group.rows.some((row) => row.source !== null));

const DAY_MS = 24 * 60 * 60 * 1000;
const WARN_DAYS = 30;

export const utcDate = (time: number): string => {
  const date = new Date(time);
  const month = new Intl.DateTimeFormat("en-US", {
    month: "short",
    timeZone: "UTC",
  }).format(date);
  return `${month} ${date.getUTCDate()} ${date.getUTCFullYear()}`;
};

export interface Expiry {
  text: string;
  tone: "normal" | "soon" | "expired";
}

export const certificateExpiry = (expires: string, now: number): Expiry => {
  const time = Date.parse(expires);
  if (Number.isNaN(time)) return { text: `expires ${expires}`, tone: "normal" };
  if (time <= now) return { text: `expired ${utcDate(time)}`, tone: "expired" };
  const days = Math.ceil((time - now) / DAY_MS);
  if (days > WARN_DAYS) {
    return { text: `expires ${utcDate(time)}`, tone: "normal" };
  }
  const inDays = days === 1 ? "1 day" : `${days} days`;
  return { text: `expires ${utcDate(time)} (in ${inDays})`, tone: "soon" };
};

export const tasksCount = (count: number): string =>
  count === 1 ? "1 task" : `${count} tasks`;
