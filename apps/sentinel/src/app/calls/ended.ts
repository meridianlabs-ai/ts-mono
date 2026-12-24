import type { EndedCall } from "../../types/api-types";
import { Series } from "../overview/calls";
import { countLabel, heldNote as held, noneAmong } from "../overview/marked";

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
  countLabel(FILTER_LABEL[filter], shown(calls, filter).length);

/** Said where older calls have made way: "The latest 500 of 1,234 calls." */
export const heldNote = (kept: number, total: number): string | undefined =>
  held(kept, total, "call");

const PLURAL: Record<Series, string> = {
  reject: "rejects",
  terminate: "terminates",
  errors: "errors",
};

/** Said where a filter shows none of the calls held. */
export const noneOf = (filter: Filter): string =>
  noneAmong(filter === "all" ? null : PLURAL[filter], "calls");

/** What a call came to, as text: "proceed", or "not judged". */
export const outcomeText = (call: EndedCall): string =>
  call.outcome ?? "not judged";

/** The four things a call comes to, to pick from in the column's filter. */
export const OUTCOMES: readonly string[] = [
  "proceed",
  "reject",
  "terminate",
  "not judged",
];

/**
 * Why a call wasn't judged, in the server's word; null for a judged call and
 * where the server has no word of its own for it.
 */
export const reasonText = (call: EndedCall): string | null =>
  call.outcome === null && call.reason !== null && call.reason !== "other"
    ? call.reason
    : null;
