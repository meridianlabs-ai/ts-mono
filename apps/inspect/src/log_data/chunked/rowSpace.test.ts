import { describe, expect, it } from "vitest";

import { testModelEvent } from "@tsmono/inspect-common/testing";

import { sequenceReaderOver } from "../testFixtures";

import { RowSpace } from "./rowSpace";
import { SkeletonIndex } from "./skeletonIndex";
import type { ChunkedEvent } from "./types";

/**
 * A row space over one unloaded chunk of `events` events, `rows` of them
 * visible: the hidden ones are logger events the filter excludes.
 */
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
    new SkeletonIndex({
      version: 1,
      counts: { events, models: rows },
      spans: [],
      notables: [],
      overflow: {},
    }),
    new Set(),
    (type) => type !== "logger"
  );

describe("RowSpace", () => {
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
