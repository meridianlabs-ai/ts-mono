import type { RowSlot } from "../../../../log_data";

/**
 * The event held at the top of the transcript while row counts are corrected:
 * its ordinal, and the row index that ordinal resolved to when the anchor was
 * taken or last scrolled to. `jump` marks an anchor set by navigation rather
 * than taken from where the user scrolled.
 */
export interface ScrollAnchor {
  ordinal: number;
  index: number;
  jump: boolean;
}

/**
 * The anchor after the view scrolled, with `top` now the row at the top of
 * the viewport. A jump keeps its exact ordinal while the view is still where
 * the jump scrolled it (`atJumpOffset`): its row may be a placeholder, which
 * only estimates its ordinal, or sit below the top at the end of the list.
 * Any other scroll is the user's, and the anchor follows the viewport.
 */
export const anchorAfterScroll = (
  anchor: ScrollAnchor | undefined,
  atJumpOffset: boolean,
  top: RowSlot
): ScrollAnchor =>
  anchor?.jump && atJumpOffset
    ? anchor
    : {
        ordinal: top.kind === "row" ? top.row.ordinal : top.estOrdinal,
        index: top.globalIndex,
        jump: false,
      };

/**
 * The anchor after row counts changed, `index` being where its ordinal
 * resolves now, and whether the view has to scroll to that row: when the row
 * moved, or when a jump has yet to reach it because the list was shorter
 * when it scrolled. Chunks loading below a settled view leave both alone.
 */
export const anchorAfterCorrection = (
  anchor: ScrollAnchor,
  index: number,
  atJumpOffset: boolean
): { anchor: ScrollAnchor; scroll: boolean } => ({
  anchor: index === anchor.index ? anchor : { ...anchor, index },
  scroll: index !== anchor.index || (anchor.jump && !atJumpOffset),
});
