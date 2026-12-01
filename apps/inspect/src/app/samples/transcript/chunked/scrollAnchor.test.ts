import { describe, expect, it } from "vitest";

import { testStateEvent } from "@tsmono/inspect-common/testing";

import type { RowSlot } from "../../../../log_data";

import { anchorAtTop } from "./scrollAnchor";

const loadedRow = (globalIndex: number, ordinal: number): RowSlot => ({
  kind: "row",
  globalIndex,
  row: { kind: "event", ordinal, depth: 0, ev: testStateEvent() },
});

const placeholder = (globalIndex: number, estOrdinal: number): RowSlot => ({
  kind: "placeholder",
  globalIndex,
  chunkIdx: 0,
  estOrdinal,
});

// Two events per row, as when every other event is filtered out.
const rowIndexForOrdinal = (ordinal: number) => Math.floor(ordinal / 2);

describe("anchorAtTop", () => {
  it("anchors on the loaded row at the top", () => {
    expect(
      anchorAtTop(undefined, loadedRow(5, 10), rowIndexForOrdinal)
    ).toEqual({ ordinal: 10, index: 5 });
  });

  it("anchors on a placeholder's estimated ordinal", () => {
    expect(
      anchorAtTop(
        { ordinal: 2, index: 1 },
        placeholder(40, 80),
        rowIndexForOrdinal
      )
    ).toEqual({ ordinal: 80, index: 40 });
  });

  it("keeps a jump's exact ordinal while its placeholder is at the top", () => {
    const jump = { ordinal: 81, index: 40 };
    expect(anchorAtTop(jump, placeholder(40, 80), rowIndexForOrdinal)).toBe(
      jump
    );
  });

  it("follows the viewport once another row is at the top", () => {
    expect(
      anchorAtTop(
        { ordinal: 81, index: 40 },
        loadedRow(43, 86),
        rowIndexForOrdinal
      )
    ).toEqual({ ordinal: 86, index: 43 });
  });
});
