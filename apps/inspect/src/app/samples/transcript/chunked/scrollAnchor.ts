import type { RowSlot } from "../../../../log_data";

/**
 * The event held in place at the top of the transcript while row counts are
 * corrected: its ordinal, the row index that ordinal resolved to when the
 * anchor was taken or last scrolled to, and how many pixels of that row are
 * above the viewport's top edge. `jump` marks an anchor set by navigation
 * rather than taken from where the user scrolled.
 */
export interface ScrollAnchor {
  ordinal: number;
  index: number;
  offset: number;
  jump: boolean;
}

/** A row to align to the viewport's top, or a scroll offset to move to. */
export type AnchorScroll = { index: number } | { offset: number };

/**
 * The anchor after the view scrolled, with `top` now the row at the top of
 * the viewport, `offset` pixels of it scrolled past. A jump keeps its exact
 * ordinal while the view is still where the jump scrolled it (`atJumpOffset`):
 * its row may be a placeholder, which only estimates its ordinal, or sit
 * below the top at the end of the list. Any other scroll is the user's, and
 * the anchor follows the viewport.
 */
export const anchorAfterScroll = (
  anchor: ScrollAnchor | undefined,
  atJumpOffset: boolean,
  top: RowSlot,
  offset: number
): ScrollAnchor =>
  anchor?.jump && atJumpOffset
    ? anchor
    : {
        ordinal: top.kind === "row" ? top.row.ordinal : top.estOrdinal,
        index: top.globalIndex,
        offset,
        jump: false,
      };

/**
 * The anchor after row counts changed, and where the view has to scroll to
 * stay on it. `index` is the row its ordinal resolves to now and `rowStart`
 * that row's scroll offset. A viewport anchor whose row moved scrolls back to
 * the same point within the row. A jump scrolls to its row when the row
 * moved, or when it has yet to get there because the list was shorter when
 * it scrolled (`atRowStart` false). Chunks loading below a settled view move
 * nothing.
 */
export const anchorAfterCorrection = (
  anchor: ScrollAnchor,
  index: number,
  rowStart: number,
  atRowStart: boolean
): { anchor: ScrollAnchor; scroll?: AnchorScroll } => {
  const moved = index !== anchor.index;
  const corrected = moved ? { ...anchor, index } : anchor;
  if (anchor.jump) {
    return moved || !atRowStart
      ? { anchor: corrected, scroll: { index } }
      : { anchor: corrected };
  }
  return moved
    ? { anchor: corrected, scroll: { offset: rowStart + anchor.offset } }
    : { anchor: corrected };
};
