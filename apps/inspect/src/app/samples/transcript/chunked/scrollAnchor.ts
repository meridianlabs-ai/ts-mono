import type { RowSlot } from "../../../../log_data";

/**
 * The point in the transcript the view is held at while rows load: an event
 * ordinal, the row index that ordinal resolves to, and how many pixels of
 * that row are above the viewport's top edge.
 */
export interface ScrollAnchor {
  ordinal: number;
  index: number;
  offset: number;
}

/**
 * The anchor after a scroll event, with `top` the row now at the top of the
 * viewport and `offset` pixels of it scrolled past. While the view is still
 * `held` at the anchor the scroll was not the user's, and the anchor keeps
 * its ordinal: a jump's is exact, where a placeholder's is an estimate.
 */
export const anchorAfterScroll = (
  anchor: ScrollAnchor | undefined,
  held: boolean,
  top: RowSlot,
  offset: number
): ScrollAnchor =>
  anchor !== undefined && held
    ? anchor
    : {
        ordinal: top.kind === "row" ? top.row.ordinal : top.estOrdinal,
        index: top.globalIndex,
        offset,
      };

/** The scroll offset that puts the view back on `anchor`, given where its row starts. */
export const anchorScrollTop = (
  anchor: ScrollAnchor,
  rowStart: number,
  maxScrollTop: number
): number => Math.min(rowStart + anchor.offset, maxScrollTop);
