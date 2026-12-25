import type { RecentEvent } from "../../types/api-types";
import type { Tally } from "../list/ListPage";
import { Series } from "../overview/calls";
import { heldTally as held } from "../overview/marked";

export type Kind = RecentEvent["kind"];
export const KINDS: readonly Kind[] = ["reject", "terminate", "error"];

/** The Calls chart's series whose mark an event of the kind carries. */
export const SERIES: Record<Kind, Series> = {
  reject: "reject",
  terminate: "terminate",
  error: "errors",
};

/** Said where older events have made way: "Latest 500 of 1,234 events". */
export const heldTally = (kept: number, total: number): Tally | undefined =>
  held(kept, total, "event");

/** Why a call wasn't judged, where the server's word says more than "error". */
export const reasonText = (event: RecentEvent): string | null =>
  event.reason === null || event.reason === "error" ? null : event.reason;
