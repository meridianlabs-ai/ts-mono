import type { Event, EventsData } from "@tsmono/inspect-common/types";
import { expandEvents } from "@tsmono/inspect-common/utils";

/** Return complete events for the requested view, or undefined for invalid references. */
export function eventsForDisplay(
  events: Event[],
  pools?: EventsData
): Event[] | undefined {
  for (const event of events) {
    if (event.event !== "model") continue;
    const call = event.call;
    const key: unknown = call?.call_key;
    if (call?.call_refs != null && key != null && typeof key !== "string") {
      return undefined;
    }
    if (
      !usableRefs(event.input_refs, pools?.messages.length) ||
      !usableRefs(call?.call_refs, pools?.calls.length)
    ) {
      return undefined;
    }
  }
  return expandEvents(events, pools ?? null);
}

function isRange(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    Number.isSafeInteger(value[0]) &&
    Number.isSafeInteger(value[1])
  );
}

function usableRefs(refs: unknown, size = 0): boolean {
  if (refs == null) return true;
  if (!Array.isArray(refs)) return false;
  for (const range of refs) {
    if (!isRange(range)) return false;
    if (size === 0) {
      // Without a pool accept only slices that must be empty for any pool size.
      const [start, end] = range;
      if (end !== 0 && (start < end || (start >= 0 && end < 0))) return false;
    }
  }
  return true;
}
