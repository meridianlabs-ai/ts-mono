import type { RecentEvent } from "../../types/api-types";
import { formatCount, plural, Series } from "../overview/calls";

export type Kind = RecentEvent["kind"];
export type Filter = "all" | Kind;

export const KINDS: readonly Kind[] = ["reject", "terminate", "error"];
export const FILTERS: readonly Filter[] = ["all", ...KINDS];

export const isFilter = (id: string): id is Filter =>
  FILTERS.some((filter) => filter === id);

/** The Calls chart's series whose mark an event of the kind carries. */
export const SERIES: Record<Kind, Series> = {
  reject: "reject",
  terminate: "terminate",
  error: "errors",
};

const FILTER_LABEL: Record<Filter, string> = {
  all: "All",
  reject: "reject",
  terminate: "terminate",
  error: "errors",
};

/** A filter's button: its name and how many of the events held it shows. */
export const filterLabel = (filter: Filter, events: RecentEvent[]): string =>
  `${FILTER_LABEL[filter]} ${formatCount(shown(events, filter).length)}`;

export const shown = (events: RecentEvent[], filter: Filter): RecentEvent[] =>
  filter === "all" ? events : events.filter((event) => event.kind === filter);

/** Said where older events have made way: "The latest 500 of 1,234 events." */
export const heldNote = (held: number, total: number): string | undefined =>
  total > held
    ? `The latest ${formatCount(held)} of ${plural(total, "event")}. Older ones are in the record log.`
    : undefined;

const NONE: Record<Kind, string> = {
  reject: "No rejects among these events.",
  terminate: "No terminates among these events.",
  error: "No errors among these events.",
};

/** Said where a filter shows none of the events held. */
export const noneOf = (filter: Filter): string =>
  filter === "all" ? "No events." : NONE[filter];

/** A monitor's score, to two places: "0.90". */
export const formatScore = (score: number): string => score.toFixed(2);
