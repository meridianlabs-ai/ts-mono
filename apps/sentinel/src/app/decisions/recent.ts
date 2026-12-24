import type { RecentEvent } from "../../types/api-types";
import { Series } from "../overview/calls";
import { heldNote as held } from "../overview/marked";

export type Kind = RecentEvent["kind"];
export const KINDS: readonly Kind[] = ["reject", "terminate", "error"];

/** The Calls chart's series whose mark an event of the kind carries. */
export const SERIES: Record<Kind, Series> = {
  reject: "reject",
  terminate: "terminate",
  error: "errors",
};

/** Said where older events have made way: "The latest 500 of 1,234 events." */
export const heldNote = (kept: number, total: number): string | undefined =>
  held(kept, total, "event");

/** A monitor's score, to two places: "0.90". */
export const formatScore = (score: number): string => score.toFixed(2);

/** Why a call wasn't judged, where the server's word says more than "error". */
export const reasonText = (event: RecentEvent): string | null =>
  event.reason === null || event.reason === "error" ? null : event.reason;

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
