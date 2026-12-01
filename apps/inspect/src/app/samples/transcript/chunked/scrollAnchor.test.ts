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

const jump = { ordinal: 81, index: 40, jump: true };
const scrolledTo = { ordinal: 80, index: 40, jump: false };

describe("anchorAfterScroll", () => {
  it("anchors on the loaded row at the top", () => {
    expect(anchorAfterScroll(undefined, false, loadedRow(5, 10))).toEqual({
      ordinal: 10,
      index: 5,
      jump: false,
    });
  });

  it("anchors on a placeholder's estimated ordinal", () => {
    expect(
      anchorAfterScroll(
        { ordinal: 2, index: 1, jump: false },
        false,
        placeholder(40, 80)
      )
    ).toEqual(scrolledTo);
  });

  it("keeps a jump's exact ordinal while the view is where the jump left it", () => {
    expect(anchorAfterScroll(jump, true, placeholder(40, 80))).toBe(jump);
  });

  it("keeps a jump held short of its row by the end of the list", () => {
    expect(anchorAfterScroll(jump, true, loadedRow(33, 66))).toBe(jump);
  });

  it("follows the viewport once the user scrolls away from a jump", () => {
    expect(anchorAfterScroll(jump, false, loadedRow(43, 86))).toEqual({
      ordinal: 86,
      index: 43,
      jump: false,
    });
  });
});

describe("anchorAfterCorrection", () => {
  it("leaves the view alone when the anchor's row did not move", () => {
    expect(anchorAfterCorrection(scrolledTo, 40, false)).toEqual({
      anchor: scrolledTo,
      scroll: false,
    });
  });

  it("scrolls to the anchor's row when rows above it were corrected", () => {
    expect(anchorAfterCorrection(scrolledTo, 47, false)).toEqual({
      anchor: { ordinal: 80, index: 47, jump: false },
      scroll: true,
    });
  });

  it("scrolls again for a jump the shorter list held short of its row", () => {
    expect(anchorAfterCorrection(jump, 40, false)).toEqual({
      anchor: jump,
      scroll: true,
    });
  });

  it("leaves a jump that has reached its row alone", () => {
    expect(anchorAfterCorrection(jump, 40, true)).toEqual({
      anchor: jump,
      scroll: false,
    });
  });
});
