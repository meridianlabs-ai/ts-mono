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
  private readonly mayRepeat: boolean;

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
    this.length = 0;
    this.mayRepeat = false;
    let previousEnd = 0;
    if (Array.isArray(ranges)) {
      for (const range of ranges) {
        if (!isRange(range)) continue;
        const start = boundary(range[0]);
        const end = boundary(range[1]);
        if (start >= end) continue;
        if (start < previousEnd) this.mayRepeat = true;
        previousEnd = end;
        this.ranges.push([start, end]);
        this.length += end - start;
      }
    }
  }

  get paged(): boolean {
    return this.length > 500;
  }

  slice(offset: number, limit: number): T[] {
    const items: T[] = [];
    for (const [from, to] of this.ranges) {
      const size = to - from;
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
    for (const item of this.lookup(1)) {
      if (matches(item)) return item;
    }
    return undefined;
  }

  findLast(matches: (item: T) => boolean): T | undefined {
    for (const item of this.lookup(-1)) {
      if (matches(item)) return item;
    }
    return undefined;
  }

  // Lookups can skip repeated pool positions. Replay and Copy must keep them.
  // Ordered disjoint ranges need no bookkeeping, whatever the pool size.
  *lookup(step: 1 | -1 = 1): Generator<T> {
    const { pool, ranges } = this;
    const reverse = step === -1;
    let skips: Map<number, number> | undefined;
    for (let r = 0; r < ranges.length; r++) {
      const range = ranges.at(reverse ? -1 - r : r);
      if (!range) continue;
      const [start, end] = range;
      const full = end - start === pool.length;
      if (!full && this.mayRepeat) skips ??= new Map();
      const stop = reverse ? start - 1 : end;
      let i = reverse ? end - 1 : start;
      while (i >= start && i < end) {
        const jump = skips?.get(i);
        if (jump === undefined) {
          const item = pool[i];
          if (item !== undefined) yield item;
        }
        // On the next visit we can jump over this whole run, even when
        // the next range starts partway through it.
        if (
          skips &&
          (jump === undefined || (reverse ? jump > stop : jump < stop))
        ) {
          skips.set(i, stop);
        }
        i = jump ?? i + step;
      }
      if (full || skips?.size === pool.length) return;
    }
  }

  // A later message can overwrite a label for the same tool call.
  inLastOccurrenceOrder(): Iterable<T> {
    return this.mayRepeat ? Array.from(this.lookup(-1)).reverse() : this;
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
    if (!pooled.find((message) => isAgentResult(message, ids))) {
      return undefined;
    }
    const filtered = {
      ...event,
      [hiddenTools]: new Set(ids),
      agentResultsFiltered: true,
    };
    return filtered;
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
