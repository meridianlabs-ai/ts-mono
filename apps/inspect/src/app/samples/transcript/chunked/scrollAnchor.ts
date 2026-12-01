import type { RowSlot } from "../../../../log_data";

/**
 * The event held at the top of the transcript while row counts are corrected:
 * its ordinal, and the row index that ordinal resolved to when it was taken.
 */
export interface ScrollAnchor {
  ordinal: number;
  index: number;
}

/**
 * The anchor once `top` is the row at the top of the viewport. An anchor
 * whose row is still there is kept: a jump's exact ordinal has to outlive the
 * placeholder shown until its chunk loads, which only estimates its ordinal.
 */
export const anchorAtTop = (
  anchor: ScrollAnchor | undefined,
  top: RowSlot,
  rowIndexForOrdinal: (ordinal: number) => number
): ScrollAnchor => {
  if (anchor?.index === top.globalIndex) {
    return anchor;
  }
  const ordinal = top.kind === "row" ? top.row.ordinal : top.estOrdinal;
  return { ordinal, index: rowIndexForOrdinal(ordinal) };
};
