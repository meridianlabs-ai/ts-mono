import { describe, expect, it } from "vitest";

import {
  testLoggerEvent,
  testModelEvent,
  testSandboxEvent,
  testSpanBeginEvent,
  testSpanEndEvent,
  testStateEvent,
} from "@tsmono/inspect-common/testing";

import {
  sequenceReaderOver,
  testSkeleton,
  testSkeletonSpan,
} from "../testFixtures";

import { ChunkByteStore, SequenceReader } from "./chunkStore";
import { RowSpace } from "./rowSpace";
import { SkeletonIndex } from "./skeletonIndex";
import type { ChunkedEvent, EventChunkStats } from "./types";

// One unloaded chunk: `rows` model events, the rest logger events the filter hides.
const unloadedChunk = (events: number, rows: number): RowSpace =>
  new RowSpace(
    sequenceReaderOver<ChunkedEvent>(
      Array.from({ length: events }, () => testModelEvent())
    ),
    [
      {
        start: 0,
        type_counts: { model: rows, logger: events - rows },
        first: { type: "model" },
        last: { type: "model" },
      },
    ],
    new SkeletonIndex(testSkeleton()),
    new Set(),
    (type) => type !== "logger"
  );

const noSpans = new SkeletonIndex(testSkeleton());

// Three events per chunk, each chunk its own read.
const chunkedReader = (chunks: ChunkedEvent[][]) =>
  new SequenceReader<ChunkedEvent>(
    new ChunkByteStore({
      readFile: (name) =>
        Promise.resolve(
          new TextEncoder().encode(JSON.stringify(chunks[Number(name) / 3]))
        ),
    }),
    (start) => String(start),
    chunks.map((_, i) => i * 3),
    chunks.reduce((count, chunk) => count + chunk.length, 0)
  );
const sandbox = { type: "sandbox" };
const model = { type: "model" };

describe("RowSpace", () => {
  it("shows a known event on the run that holds it", async () => {
    const events = sequenceReaderOver<ChunkedEvent>([
      testModelEvent(),
      testSandboxEvent(),
      testSandboxEvent(),
      testSandboxEvent(),
      testModelEvent(),
    ]);
    const stats = [
      {
        start: 0,
        type_counts: { model: 2, sandbox: 3 },
        first: { type: "model" },
        last: { type: "model" },
      },
    ];
    const space = new RowSpace(events, stats, noSpans, new Set(), () => true);
    await space.materialize(0, {
      events,
      stats,
      skel: noSpans,
      isCollapsed: () => false,
      visible: () => true,
    });
    expect([0, 1, 2, 3, 4].map((o) => space.rowIndexShowing(o))).toEqual([
      0, 1, 1, 1, 2,
    ]);
  });

  it("shows a known event on the run that carried on from an earlier chunk", async () => {
    const events = chunkedReader([
      [testModelEvent(), testSandboxEvent(), testSandboxEvent()],
      [testSandboxEvent(), testSandboxEvent(), testSandboxEvent()],
      [testSandboxEvent(), testModelEvent()],
    ]);
    const stats: EventChunkStats[] = [
      {
        start: 0,
        type_counts: { model: 1, sandbox: 2 },
        first: model,
        last: sandbox,
      },
      { start: 3, type_counts: { sandbox: 3 }, first: sandbox, last: sandbox },
      {
        start: 6,
        type_counts: { sandbox: 1, model: 1 },
        first: sandbox,
        last: model,
      },
    ];
    const space = new RowSpace(events, stats, noSpans, new Set(), () => true);
    const ctx = {
      events,
      stats,
      skel: noSpans,
      isCollapsed: () => false,
      visible: () => true,
    };
    for (const chunk of [0, 1, 2]) {
      await space.materialize(chunk, ctx);
    }
    expect(
      [0, 1, 2, 3, 4, 5, 6, 7].map((o) => space.rowIndexShowing(o))
    ).toEqual([0, 1, 1, 1, 1, 1, 1, 2]);
  });

  it("keeps a placeholder's estimate on its own row where a known event is on the run before it", async () => {
    const events = chunkedReader([
      [testModelEvent(), testSandboxEvent(), testSandboxEvent()],
      [testSandboxEvent(), testModelEvent(), testModelEvent()],
    ]);
    const stats: EventChunkStats[] = [
      {
        start: 0,
        type_counts: { model: 1, sandbox: 2 },
        first: model,
        last: sandbox,
      },
      {
        start: 3,
        type_counts: { sandbox: 1, model: 2 },
        first: sandbox,
        last: model,
      },
    ];
    const space = new RowSpace(events, stats, noSpans, new Set(), () => true);
    const ctx = {
      events,
      stats,
      skel: noSpans,
      isCollapsed: () => false,
      visible: () => true,
    };
    await space.materialize(0, ctx);
    const firstUnloaded = space.slotAt(2);
    expect(firstUnloaded).toMatchObject({ kind: "placeholder", estOrdinal: 3 });
    expect(space.rowIndexForOrdinal(3)).toBe(2);
    expect(space.rowIndexShowing(3)).toBe(1);

    // The same once the placeholder's chunk loads.
    await space.materialize(1, ctx);
    expect(space.rowIndexForOrdinal(3)).toBe(2);
    expect(space.rowIndexShowing(3)).toBe(1);
  });

  it("resolves a loaded row's own ordinal to that row when an earlier run overlaps it", async () => {
    // The hidden state event at the chunk edge splits one run into two rows that overlap.
    const events = chunkedReader([
      [testModelEvent(), testSandboxEvent(), testSandboxEvent()],
      [testStateEvent(), testSandboxEvent(), testModelEvent()],
    ]);
    const stats: EventChunkStats[] = [
      {
        start: 0,
        type_counts: { model: 1, sandbox: 2 },
        first: model,
        last: sandbox,
      },
      {
        start: 3,
        type_counts: { state: 1, sandbox: 1, model: 1 },
        first: { type: "state" },
        last: model,
      },
    ];
    const visible = (type: string) => type !== "state";
    const space = new RowSpace(events, stats, noSpans, new Set(), visible);
    const ctx = {
      events,
      stats,
      skel: noSpans,
      isCollapsed: () => false,
      visible,
    };
    await space.materialize(0, ctx);
    await space.materialize(1, ctx);
    const second = space.slotAt(2);
    expect(second).toMatchObject({
      kind: "row",
      row: { kind: "run", ordinal: 4 },
    });
    expect(space.slotAt(1)).toMatchObject({
      row: { kind: "run", extent: [1, 4] },
    });
    expect(space.rowIndexForOrdinal(4)).toBe(2);
    expect(space.rowIndexShowing(4)).toBe(1);
  });

  it("shows a known event on the collapsed span that holds its whole chunk", async () => {
    const events = chunkedReader([
      [testSpanBeginEvent({ id: "s" }), testModelEvent(), testModelEvent()],
      [testModelEvent(), testModelEvent(), testModelEvent()],
      [testSpanEndEvent({ id: "s" }), testModelEvent(), testModelEvent()],
    ]);
    const stats: EventChunkStats[] = [
      {
        start: 0,
        type_counts: { span_begin: 1, model: 2 },
        first: { type: "span_begin" },
        last: model,
      },
      { start: 3, type_counts: { model: 3 }, first: model, last: model },
      {
        start: 6,
        type_counts: { span_end: 1, model: 2 },
        first: { type: "span_end" },
        last: model,
      },
    ];
    const skel = new SkeletonIndex(
      testSkeleton([
        testSkeletonSpan({
          extent: [0, 6],
          events: 7,
          models: 5,
          gap_models: [5],
          children: { model: 5 },
        }),
      ])
    );
    const collapsed = new Set(["s"]);
    const space = new RowSpace(events, stats, skel, collapsed, () => true);
    const ctx = {
      events,
      stats,
      skel,
      isCollapsed: (id: string) => collapsed.has(id),
      visible: () => true,
    };
    await space.materialize(0, ctx);
    await space.materialize(2, ctx);
    expect(space.isMaterialized(1)).toBe(false);
    expect(space.rowIndexShowing(4)).toBe(0);
    expect(space.rowIndexShowing(7)).toBe(1);
  });

  it("shows a known event on the collapsed span that holds it", async () => {
    const events = sequenceReaderOver<ChunkedEvent>([
      testSpanBeginEvent({ id: "s" }),
      testModelEvent(),
      testModelEvent(),
      testSpanEndEvent({ id: "s" }),
      testModelEvent(),
    ]);
    const stats: EventChunkStats[] = [
      {
        start: 0,
        type_counts: { span_begin: 1, model: 3, span_end: 1 },
        first: { type: "span_begin" },
        last: { type: "model" },
      },
    ];
    const skel = new SkeletonIndex(
      testSkeleton([
        testSkeletonSpan({
          extent: [0, 3],
          events: 4,
          models: 2,
          gap_models: [2],
          children: { model: 2 },
        }),
      ])
    );
    const collapsed = new Set(["s"]);
    const space = new RowSpace(events, stats, skel, collapsed, () => true);
    await space.materialize(0, {
      events,
      stats,
      skel,
      isCollapsed: (id) => collapsed.has(id),
      visible: () => true,
    });
    expect(space.total).toBe(2);
    expect([0, 1, 2, 3, 4].map((o) => space.rowIndexShowing(o))).toEqual([
      0, 0, 0, 0, 1,
    ]);
  });

  it("gives a chunk a row to load by when its estimate rounds to none", () => {
    // The childless span is hidden, which leaves a third of the chunk: one logger event.
    const space = new RowSpace(
      sequenceReaderOver<ChunkedEvent>([
        testSpanBeginEvent({ id: "s" }),
        testSpanEndEvent({ id: "s" }),
        testLoggerEvent(),
      ]),
      [
        {
          start: 0,
          type_counts: { span_begin: 1, span_end: 1, logger: 1 },
          first: { type: "span_begin" },
          last: { type: "logger" },
        },
      ],
      new SkeletonIndex(testSkeleton([testSkeletonSpan()])),
      new Set(),
      () => true
    );
    expect(space.total).toBe(1);
    expect(space.slotAt(0).kind).toBe("placeholder");
  });

  it("resolves a placeholder's estimated ordinal back to its own row", () => {
    for (let events = 1; events <= 12; events++) {
      for (let rows = 1; rows <= events; rows++) {
        const space = unloadedChunk(events, rows);
        const resolved = Array.from({ length: space.total }, (_, i) => {
          const slot = space.slotAt(i);
          return slot.kind === "placeholder"
            ? space.rowIndexForOrdinal(slot.estOrdinal)
            : undefined;
        });
        expect(resolved, `${rows} rows over ${events} events`).toEqual(
          Array.from({ length: rows }, (_, i) => i)
        );
      }
    }
  });
});
