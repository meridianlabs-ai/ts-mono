import type {
  Event,
  EventsData,
  ModelEvent,
} from "@tsmono/inspect-common/types";
import { expandEvents } from "@tsmono/inspect-common/utils";
import { isRecord } from "@tsmono/util";

const displayLimits = {
  // Limit expanded message and API entries per call and across the view.
  perEvent: 1024,
  total: 100_000,
  // Bound rendering work in UTF-16 code units plus estimated formatting costs.
  work: 2_000_000,
  totalWork: 64_000_000,
};

/** Return complete events for the requested view, or undefined if they can't be displayed. */
export function eventsForDisplay(
  events: Event[],
  pools?: EventsData,
  limits = displayLimits
): Event[] | undefined {
  let remaining = limits.total;
  let hasRefs = false;
  for (const event of events) {
    if (event.event !== "model") continue;
    const inputRefs = event.input_refs;
    const callRefs = event.call?.call_refs;
    if (inputRefs == null && callRefs == null) continue;
    const key: unknown = event.call?.call_key;
    if (callRefs != null && key != null && typeof key !== "string") {
      return undefined;
    }
    hasRefs = true;
    const count =
      positions(inputRefs, pools?.messages.length ?? 0) +
      positions(callRefs, pools?.calls.length ?? 0);
    remaining -= count;
    if (count > limits.perEvent || remaining < 0) return undefined;
  }

  if (!pools) return events;
  const expanded = hasRefs ? expandEvents(events, pools) : events;
  // Even a request without ranges can repeat the same large attachment.
  let remainingWork = limits.totalWork;
  for (const event of expanded) {
    if (event.event !== "model") continue;
    const allowance = Math.min(remainingWork, limits.work);
    remainingWork -= estimateEventWork(event, allowance);
    if (remainingWork < 0) return undefined;
  }
  return expanded;
}

function isRange(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    Number.isSafeInteger(value[0]) &&
    Number.isSafeInteger(value[1])
  );
}

// Mirror pool.slice(start, end) without allocating. Unusable wire refs exceed any limit.
function positions(refs: unknown, size: number): number {
  if (refs == null) return 0;
  if (!Array.isArray(refs)) return Infinity;
  const index = (n: number) =>
    n < 0 ? Math.max(0, size + n) : Math.min(n, size);
  let count = 0;
  for (const range of refs) {
    if (!isRange(range)) return Infinity;
    const [start, end] = range;
    if (size === 0 && end !== 0) {
      // Without a pool, opposite-sign endpoints could span a nonempty slice.
      if (start < end || (start >= 0 && end < 0)) return Infinity;
    }
    count += Math.max(0, index(end) - index(start));
  }
  return count;
}

function estimateEventWork(event: ModelEvent, max: number): number {
  let work = 0;
  // Estimate formatting and indentation per occurrence without serializing the event.
  function fits(value: unknown, depth: number): boolean {
    work += 16 + 2 * depth + (typeof value === "string" ? value.length : 0);
    if (work > max || depth > 256) return false;
    if (Array.isArray(value)) {
      for (const child of value) {
        if (!fits(child, depth + 1)) return false;
      }
    } else if (isRecord(value)) {
      for (const key in value) {
        if (!Object.hasOwn(value, key)) continue;
        work += key.length;
        if (work > max || !fits(value[key], depth + 1)) return false;
      }
    }
    return true;
  }
  return fits(event, 0) ? work : Infinity;
}
