import { describe, expect, it } from "vitest";

import { testStateEvent } from "@tsmono/inspect-common/testing";

import type { RowSlot } from "../../../../log_data";

import { anchorAfterCorrection, anchorAfterScroll } from "./scrollAnchor";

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

const jump = { ordinal: 81, index: 40, offset: 0, jump: true };
const scrolledTo = { ordinal: 80, index: 40, offset: 12, jump: false };

describe("anchorAfterScroll", () => {
  it("anchors on the loaded row at the top", () => {
    expect(anchorAfterScroll(undefined, false, loadedRow(5, 10), 30)).toEqual({
      ordinal: 10,
      index: 5,
      offset: 30,
      jump: false,
    });
  });

  it("anchors on a placeholder's estimated ordinal", () => {
    expect(
      anchorAfterScroll(
        { ordinal: 2, index: 1, offset: 0, jump: false },
        false,
        placeholder(40, 80),
        12
      )
    ).toEqual(scrolledTo);
  });

  it("keeps a jump's exact ordinal while the view is where the jump left it", () => {
    expect(anchorAfterScroll(jump, true, placeholder(40, 80), 0)).toBe(jump);
  });

  it("keeps a jump held short of its row by the end of the list", () => {
    expect(anchorAfterScroll(jump, true, loadedRow(33, 66), 250)).toBe(jump);
  });

  it("follows the viewport once the user scrolls away from a jump", () => {
    expect(anchorAfterScroll(jump, false, loadedRow(43, 86), 7)).toEqual({
      ordinal: 86,
      index: 43,
      offset: 7,
      jump: false,
    });
  });
});

describe("anchorAfterCorrection", () => {
  it("leaves the view alone when the anchor's row did not move", () => {
    expect(anchorAfterCorrection(scrolledTo, 40, 2600, false)).toEqual({
      anchor: scrolledTo,
    });
  });

  it("scrolls back to the same point in the anchor's row when rows above it were corrected", () => {
    expect(anchorAfterCorrection(scrolledTo, 47, 3100, false)).toEqual({
      anchor: { ordinal: 80, index: 47, offset: 12, jump: false },
      scroll: { offset: 3112 },
    });
  });

  it("scrolls a jump to its row when rows above it were corrected", () => {
    expect(anchorAfterCorrection(jump, 47, 3100, false)).toEqual({
      anchor: { ordinal: 81, index: 47, offset: 0, jump: true },
      scroll: { index: 47 },
    });
  });

  it("scrolls again for a jump the shorter list held short of its row", () => {
    expect(anchorAfterCorrection(jump, 40, 2600, false)).toEqual({
      anchor: jump,
      scroll: { index: 40 },
    });
  });

  it("leaves a jump that has reached its row alone", () => {
    expect(anchorAfterCorrection(jump, 40, 2600, true)).toEqual({
      anchor: jump,
    });
  });
});
