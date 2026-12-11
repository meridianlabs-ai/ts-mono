import { describe, expect, it } from "vitest";

import { testStateEvent } from "@tsmono/inspect-common/testing";

import type { RowSlot } from "../../../../log_data";

import {
  anchorAfterScroll,
  anchorScrollTop,
  holdScrolls,
} from "./scrollAnchor";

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

const jump = { ordinal: 81, index: 40, offset: 0, exact: true };

describe("anchorAfterScroll", () => {
  it("anchors on the loaded row at the top", () => {
    expect(anchorAfterScroll(undefined, false, loadedRow(5, 10), 30)).toEqual({
      ordinal: 10,
      index: 5,
      offset: 30,
      exact: false,
    });
  });

  it("anchors on a placeholder's estimated ordinal", () => {
    expect(
      anchorAfterScroll(
        { ordinal: 2, index: 1, offset: 0, exact: true },
        false,
        placeholder(40, 80),
        12
      )
    ).toEqual({ ordinal: 80, index: 40, offset: 12, exact: false });
  });

  it("keeps a jump's exact ordinal while the view is held on its placeholder", () => {
    expect(anchorAfterScroll(jump, true, placeholder(40, 80), 0)).toBe(jump);
  });

  it("keeps a jump the end of the list holds short of its row", () => {
    expect(anchorAfterScroll(jump, true, loadedRow(33, 66), 250)).toBe(jump);
  });

  it("drops the anchor above the first row, where nothing can shift the view", () => {
    expect(
      anchorAfterScroll(jump, false, loadedRow(0, 0), -40)
    ).toBeUndefined();
  });

  it("anchors on a later row the view is a fraction of a pixel short of", () => {
    expect(anchorAfterScroll(undefined, false, loadedRow(5, 10), -0.5)).toEqual(
      { ordinal: 10, index: 5, offset: -0.5, exact: false }
    );
  });

  it("follows the viewport once the user scrolls away", () => {
    expect(anchorAfterScroll(jump, false, loadedRow(43, 86), 7)).toEqual({
      ordinal: 86,
      index: 43,
      offset: 7,
      exact: false,
    });
  });
});

describe("anchorScrollTop", () => {
  it("returns to the same point within the anchor's row", () => {
    expect(
      anchorScrollTop(
        { ordinal: 80, index: 47, offset: 12, exact: true },
        { start: 3100, size: 400 },
        9000
      )
    ).toBe(3112);
  });

  it("stays inside a row shorter than the offset, as a placeholder is", () => {
    expect(
      anchorScrollTop(
        { ordinal: 80, index: 47, offset: 3000, exact: true },
        { start: 3100, size: 64 },
        9000
      )
    ).toBe(3163);
  });

  it("stops at the end of the list", () => {
    expect(anchorScrollTop(jump, { start: 3100, size: 64 }, 2800)).toBe(2800);
  });
});

describe("holdScrolls", () => {
  it("scrolls when the anchor's position moved under a view that stayed", () => {
    expect(holdScrolls(3200, 3100, 3100)).toBe(true);
  });

  it("leaves a view that someone scrolled off an anchor that has not moved", () => {
    expect(holdScrolls(3100, 3100.4, 3200)).toBe(false);
  });

  it("leaves a view that is already on the moved position", () => {
    expect(holdScrolls(3200, 3100, 3199.6)).toBe(false);
  });

  it("scrolls to an anchor that has not been held yet", () => {
    expect(holdScrolls(3200, undefined, 0)).toBe(true);
  });
});
