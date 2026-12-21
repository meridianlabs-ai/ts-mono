import type { UiGenerateSetting } from "../../types/api-types";

import { formatSeconds, Shown, utcDate } from "./settings";

/** "Jan 2 2026 03:04:05 UTC", or the text as sent if it does not parse. */
export const utcDateTime = (iso: string): string => {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return iso;
  const clock = new Date(time).toISOString().slice(11, 19);
  return `${utcDate(time)} ${clock} UTC`;
};

// Anything a POSIX shell would read as more than one plain word.
const NEEDS_QUOTES = /[\s'"\\$`!*?;&|<>(){}[\]#~]/;

const shellWord = (arg: string): string =>
  arg === "" || NEEDS_QUOTES.test(arg)
    ? `'${arg.replaceAll("'", `'\\''`)}'`
    : arg;

/**
 * The command line as one line a shell would read back into the same
 * arguments. The first item is the command as click names it
 * ("sentinel serve"), so it is written as it is.
 */
export const commandLineText = ([command, ...args]: string[]): string =>
  [command ?? "", ...args.map(shellWord)].join(" ").trim();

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

export const generateValue = (setting: UiGenerateSetting): Shown => {
  const { key, value } = setting;
  if (setting.withheld) return { text: "set (hidden)", none: true };
  if (value === null) return NONE;
  if (Array.isArray(value)) {
    return value.length === 0 ? NONE : { text: value.join(", "), none: false };
  }
  if (typeof value === "number" && SECONDS.has(key)) return secondsShown(value);
  if (typeof value === "object") {
    const pairs = Object.entries(value).map(([name, n]) => `${name} ${n}`);
    return pairs.length === 0 ? NONE : { text: pairs.join(", "), none: false };
  }
  return { text: String(value), none: false };
};
