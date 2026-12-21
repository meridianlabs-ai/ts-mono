import type {
  SettingSource,
  SettingValue,
  UiConfiguration,
  UiSetting,
} from "../../types/api-types";

export interface Shown {
  text: string;
  none: boolean;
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

export const show = (value: SettingValue, unlimited: boolean): Shown => {
  if (unlimited) return { text: "no limit", none: false };
  if (value === null) return NONE;
  if (Array.isArray(value)) {
    return value.length === 0 ? NONE : { text: value.join(", "), none: false };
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

const isDefault = (setting: UiSetting): boolean =>
  setting.unlimited || setting.default_unlimited
    ? setting.unlimited === setting.default_unlimited
    : sameValue(setting.value, setting.default);

const settingRow = (setting: UiSetting): SettingRow => ({
  key: setting.key,
  value: show(setting.value, setting.unlimited),
  source: setting.source,
  changed: setting.source !== null && setting.source !== "default",
  default:
    setting.source === null || isDefault(setting)
      ? null
      : show(setting.default, setting.default_unlimited),
});

const hostPort = (host: string, port: number): string =>
  host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`;

// One row only when it can carry one true source and one default; otherwise
// host and port stay two rows.
const hostPortRow = (host: UiSetting, port: UiSetting): SettingRow | null => {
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

const groupRows = (settings: UiSetting[]): SettingRow[] => {
  const rows: SettingRow[] = [];
  let pending: UiSetting | null = null;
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

export const rowGroups = (configuration: UiConfiguration): RowGroup[] =>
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

const utcDate = (time: number): string => {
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
