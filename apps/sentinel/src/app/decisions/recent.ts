import type { RecentEvent } from "../../types/api-types";
import { Series } from "../overview/calls";
import { countLabel, heldNote as held, noneAmong } from "../overview/marked";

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
  countLabel(FILTER_LABEL[filter], shown(events, filter).length);

export const shown = (events: RecentEvent[], filter: Filter): RecentEvent[] =>
  filter === "all" ? events : events.filter((event) => event.kind === filter);

/** Said where older events have made way: "The latest 500 of 1,234 events." */
export const heldNote = (kept: number, total: number): string | undefined =>
  held(kept, total, "event");

const PLURAL: Record<Kind, string> = {
  reject: "rejects",
  terminate: "terminates",
  error: "errors",
};

/** Said where a filter shows none of the events held. */
export const noneOf = (filter: Filter): string =>
  noneAmong(filter === "all" ? null : PLURAL[filter], "events");

/** A monitor's score, to two places: "0.90". */
export const formatScore = (score: number): string => score.toFixed(2);

/** What an event was, as text: "reject", or "error judging_timeout". */
export const whatText = (event: RecentEvent): string =>
  event.reason !== null && event.reason !== "error"
    ? `${event.kind} ${event.reason}`
    : event.kind;

/** An event's monitors and their scores, as text; null where none reported. */
export const monitorsText = (event: RecentEvent): string | null =>
  event.monitors.length === 0
    ? null
    : event.monitors
        .map(
          (monitor) =>
            `${monitor.path} ${monitor.score === null ? "—" : formatScore(monitor.score)}`
        )
        .join(", ");
