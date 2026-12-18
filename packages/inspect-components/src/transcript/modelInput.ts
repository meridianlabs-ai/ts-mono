import type {
  ChatMessage,
  Event,
  EventsData,
  ModelEvent,
} from "@tsmono/inspect-common/types";

// Timeline transforms spread events. A symbol survives those copies without
// serializing the shared pools into every event's JSON.
const poolsKey = Symbol("model event pools");
const hiddenTools = Symbol("agent card results");
type ViewModelEvent = ModelEvent & {
  [poolsKey]?: EventsData;
  [hiddenTools]?: ReadonlySet<string>;
};

export function withEventPools(events: Event[], pools?: EventsData): Event[] {
  if (!pools) return events;
  return events.map((event) =>
    event.event === "model" && (event.input_refs || event.call?.call_refs)
      ? { ...event, [poolsKey]: pools }
      : event
  );
}

type Range = [number, number];

function isRange(value: unknown): value is Range {
  return (
    Array.isArray(value) && value.length === 2 && value.every(Number.isInteger)
  );
}

export class PooledItems<T> {
  readonly length: number;

  private readonly ranges: Range[];

  constructor(
    private readonly pool: T[],
    ranges: readonly unknown[],
    offsets?: number[]
  ) {
    // Match pool.slice(start, end), including negative indices. When
    // agent messages were hidden, map boundaries into the visible pool.
    const length = offsets ? offsets.length - 1 : pool.length;
    function boundary(index: number): number {
      const pos =
        index < 0 ? Math.max(0, length + index) : Math.min(length, index);
      return offsets?.[pos] ?? pos;
    }
    this.ranges = [];
    if (Array.isArray(ranges)) {
      for (const range of ranges) {
        if (isRange(range))
          this.ranges.push([boundary(range[0]), boundary(range[1])]);
      }
    }
    this.length = this.ranges.reduce(
      (n, [from, to]) => n + Math.max(0, to - from),
      0
    );
  }

  get paged(): boolean {
    return this.length > 500;
  }

  slice(offset: number, limit: number): T[] {
    const items: T[] = [];
    for (const [from, to] of this.ranges) {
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

  find(matches: (item: T) => boolean): T | undefined {
    return this.search(matches, 1);
  }

  findLast(matches: (item: T) => boolean): T | undefined {
    return this.search(matches, -1);
  }

  private search(matches: (item: T) => boolean, step: 1 | -1): T | undefined {
    const { pool, ranges } = this;
    const reverse = step === -1;
    let scanned = 0;
    let nearest: Int32Array | undefined;
    for (let r = 0; r < ranges.length; r++) {
      const range = ranges.at(reverse ? -1 - r : r);
      if (!range) continue;
      const [start, end] = range;
      if (start >= end) continue;
      const first = reverse ? end - 1 : start;
      if (nearest) {
        const i = nearest[first];
        if (i !== undefined && i >= start && i < end) return pool[i];
        continue;
      }

      // Scan in logical order so early matches across range boundaries need no index.
      for (let i = first; i >= start && i < end; i += step) {
        const item = pool[i];
        if (item !== undefined && matches(item)) return item;
      }
      if (end - start === pool.length) return undefined;
      scanned += end - start;
      if (scanned < pool.length || scanned === this.length) continue;

      // After a pool's worth of work, index in reverse. Skipping the last range
      // keeps the total predicate calls below two pool scans, even for overlapping ranges.
      nearest = new Int32Array(pool.length);
      let match = -1;
      for (
        let i = reverse ? 0 : pool.length - 1;
        i >= 0 && i < pool.length;
        i -= step
      ) {
        if (i < start || i >= end) {
          const item = pool[i];
          if (item !== undefined && matches(item)) match = i;
        }
        nearest[i] = match;
      }
    }
    return undefined;
  }

  *[Symbol.iterator](): Generator<T> {
    for (const [start, end] of this.ranges) {
      for (let i = start; i < end; i++) {
        const item = this.pool[i];
        if (item !== undefined) yield item;
      }
    }
  }
}

function isAgentResult(message: ChatMessage, ids: ReadonlySet<string>) {
  return (
    message.role === "tool" &&
    typeof message.tool_call_id === "string" &&
    ids.has(message.tool_call_id)
  );
}

export function withoutAgentResults(
  event: ViewModelEvent,
  ids: ReadonlySet<string>
): ModelEvent | undefined {
  const pooled = pooledInput(event);
  if (pooled) {
    for (const message of pooled) {
      if (isAgentResult(message, ids)) {
        const filtered = {
          ...event,
          [hiddenTools]: new Set(ids),
          agentResultsFiltered: true,
        };
        return filtered;
      }
    }
    return undefined;
  }
  const input = event.input.filter((message) => !isAgentResult(message, ids));
  const filtered = { ...event, input, agentResultsFiltered: true };
  return input.length < event.input.length ? filtered : undefined;
}

export function pooledInput(
  event: ViewModelEvent
): PooledItems<ChatMessage> | undefined {
  const messages = event[poolsKey]?.messages;
  if (messages?.length && event.input_refs) {
    const hidden = event[hiddenTools];
    if (!hidden) return new PooledItems(messages, event.input_refs);
    // Filter the pool once for this view. Splitting each repeated range
    // around hidden messages could itself expand to millions of ranges.
    const visible: ChatMessage[] = [];
    const offsets = [0];
    for (const message of messages) {
      if (!isAgentResult(message, hidden)) visible.push(message);
      offsets.push(visible.length);
    }
    return new PooledItems(visible, event.input_refs, offsets);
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
export function inputPreview(
  event: ModelEvent,
  input = pooledInput(event)
): ChatMessage[] {
  if (!input) return event.input;
  if (!input.paged) return input.slice(0, input.length);
  const limit = 20;
  return input.slice(input.length - limit, limit);
}
