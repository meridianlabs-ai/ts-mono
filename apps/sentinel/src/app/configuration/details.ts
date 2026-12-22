import type { GenerateSettingInfo } from "../../types/api-types";

import { formatSeconds, Shown, utcDate } from "./settings";

/** "Jan 2 2026 03:04:05 UTC", or the text as sent if it does not parse. */
export const utcDateTime = (iso: string): string => {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return iso;
  const clock = new Date(time).toISOString().slice(11, 19);
  return `${utcDate(time)} ${clock} UTC`;
};

/** What the server shows in place of a value that may hold a secret. */
export const HIDDEN = "…";

// Anything a POSIX shell would read as more than one plain word.
const NEEDS_QUOTES = /[\s'"\\$`!*?;&|<>(){}[\]#~]/;

const shellWord = (arg: string): string =>
  arg === "" || NEEDS_QUOTES.test(arg)
    ? `'${arg.replaceAll("'", `'\\''`)}'`
    : arg;

/**
 * The command line as the words a shell would read back into the same
 * arguments. The first item is the command as click names it
 * ("sentinel serve"), so it is written as it is.
 */
export const commandLineWords = ([command, ...args]: string[]): string[] =>
  command === undefined ? [] : [command, ...args.map(shellWord)];

/** Whether the server hid a value, as `…` or `--option=…`. */
export const hasHiddenValue = (args: string[]): boolean =>
  args.some((arg) => arg === HIDDEN || arg.endsWith(`=${HIDDEN}`));

/** A param as the record log writes it: text as itself, anything else as compact JSON. */
export const paramText = (value: unknown): string =>
  typeof value === "string" ? value : JSON.stringify(value);

export const secondsShown = (seconds: number): Shown => ({
  text: formatSeconds(seconds),
  none: false,
  title: `${seconds} ${seconds === 1 ? "second" : "seconds"}`,
});

// The settings for every judge model that are times, in seconds, as
// inspect_ai's GenerateConfig gives them.
const SECONDS = new Set(["timeout", "attempt_timeout", "stream_idle_timeout"]);

const NONE: Shown = { text: "none", none: true };

// A field of a setting given by name, such as adaptive_connections's, with
// the ones in seconds put in units.
const namedNumber = (name: string, n: number): string =>
  name.endsWith("_seconds")
    ? `${name.slice(0, -"_seconds".length)} ${formatSeconds(n)}`
    : `${name} ${n}`;

export const generateValue = (setting: GenerateSettingInfo): Shown => {
  const { key, value } = setting;
  if (setting.withheld) return { text: "set (hidden)", none: true };
  if (value === null) return NONE;
  if (Array.isArray(value)) {
    return value.length === 0 ? NONE : { text: value.join(", "), none: false };
  }
  if (typeof value === "number" && SECONDS.has(key)) return secondsShown(value);
  if (typeof value === "object") {
    const pairs = Object.entries(value).map(([name, n]) =>
      namedNumber(name, n)
    );
    return pairs.length === 0 ? NONE : { text: pairs.join(", "), none: false };
  }
  return { text: String(value), none: false };
};
