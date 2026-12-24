import type { EndedCall } from "../../types/api-types";
import { formatCount, plural, Series } from "../overview/calls";

/** What the table shows: every call held, or those the chart marks one way. */
export type Filter = "all" | Series;

export const FILTERS: readonly Filter[] = [
  "all",
  "reject",
  "terminate",
  "errors",
];

export const isFilter = (id: string): id is Filter =>
  FILTERS.some((filter) => filter === id);

const FILTER_LABEL: Record<Filter, string> = {
  all: "All",
  reject: "reject",
  terminate: "terminate",
  errors: "errors",
};

export const shown = (calls: EndedCall[], filter: Filter): EndedCall[] =>
  filter === "all" ? calls : calls.filter((call) => call.mark === filter);

/** A filter's button: its name and how many of the calls held it shows. */
export const filterLabel = (filter: Filter, calls: EndedCall[]): string =>
  `${FILTER_LABEL[filter]} ${formatCount(shown(calls, filter).length)}`;

/** Said where older calls have made way: "The latest 500 of 1,234 calls." */
export const heldNote = (held: number, total: number): string | undefined =>
  total > held
    ? `The latest ${formatCount(held)} of ${plural(total, "call")}. Older ones are in the record log, where the server writes one.`
    : undefined;

const NONE: Record<Series, string> = {
  reject: "No rejects among these calls.",
  terminate: "No terminates among these calls.",
  errors: "No errors among these calls.",
};

/** Said where a filter shows none of the calls held. */
export const noneOf = (filter: Filter): string =>
  filter === "all" ? "No calls." : NONE[filter];
