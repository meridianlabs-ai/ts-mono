import type {
  ChatMessage,
  Event,
  EventsData,
  ModelEvent,
} from "@tsmono/inspect-common/types";

// Timeline transforms spread events. A symbol survives those copies without
// serializing the shared pools into every event's JSON.
const poolsKey = Symbol("model event pools");
type ViewModelEvent = ModelEvent & { [poolsKey]?: EventsData };

export function withEventPools(events: Event[], pools?: EventsData): Event[] {
  if (!pools) return events;
  return events.map((event) =>
    event.event === "model" && (event.input_refs || event.call?.call_refs)
      ? { ...event, [poolsKey]: pools }
      : event
  );
}

type Range = [number, number];

export class PooledItems<T> {
  readonly length: number;

  constructor(
    private readonly pool: T[],
    private readonly ranges: Range[]
  ) {
    this.length = ranges.reduce(
      (n, [start, end]) =>
        n + Math.max(0, Math.min(pool.length, end) - Math.max(0, start)),
      0
    );
  }

  slice(offset: number, limit: number): T[] {
    const items: T[] = [];
    for (const [start, end] of this.ranges) {
      const from = Math.max(0, start);
      const to = Math.min(this.pool.length, end);
      const size = Math.max(0, to - from);
      if (offset >= size) {
        offset -= size;
        continue;
      }
      items.push(
        ...this.pool.slice(
          from + offset,
          Math.min(to, from + offset + limit - items.length)
        )
      );
      if (items.length >= limit) break;
      offset = 0;
    }
    return items;
  }

  *[Symbol.iterator](): Generator<T> {
    for (const [start, end] of this.ranges) {
      for (let i = Math.max(0, start); i < end && i < this.pool.length; i++) {
        const item = this.pool[i];
        if (item !== undefined) yield item;
      }
    }
  }
}

export function pooledInput(
  event: ViewModelEvent
): PooledItems<ChatMessage> | undefined {
  const messages = event[poolsKey]?.messages;
  if (messages?.length && event.input_refs) {
    return new PooledItems(messages, event.input_refs);
  }
  return undefined;
}

export function pooledCall(event: ViewModelEvent) {
  const calls = event[poolsKey]?.calls;
  if (calls?.length && event.call?.call_refs) {
    return new PooledItems(calls, event.call.call_refs);
  }
  return undefined;
}

export function modelInput(event: ModelEvent) {
  return pooledInput(event) ?? event.input;
}

// Find and the Summary tab must agree about which messages are visible.
export function inputPreview(event: ModelEvent): ChatMessage[] {
  const input = pooledInput(event);
  const limit = 20;
  return input
    ? input.slice(Math.max(0, input.length - limit), limit)
    : event.input;
}
