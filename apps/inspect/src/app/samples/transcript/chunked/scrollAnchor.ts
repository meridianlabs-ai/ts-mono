import type { RowSlot } from "../../../../log_data";

/**
 * The point in the transcript the view is held at while rows load: an event
 * ordinal, the row index that ordinal resolves to, and how many pixels of
 * that row are above the viewport's top edge. An `exact` ordinal is a jump's:
 * the event someone named, shown by whichever row holds it. One read off the
 * view names the row it came from, or is a placeholder's estimate.
 */
export interface ScrollAnchor {
  ordinal: number;
  index: number;
  offset: number;
  exact: boolean;
}

/**
 * The anchor after a scroll event, with `top` the row now at the top of the
 * viewport and `offset` pixels of it scrolled past. While the view is still
 * `held` at the anchor the scroll was not the user's, and the anchor keeps
 * its ordinal: a jump's is exact, where a placeholder's is an estimate.
 * No anchor above the first row: that padding resizes with the sample header.
 */
export const anchorAfterScroll = (
  anchor: ScrollAnchor | undefined,
  held: boolean,
  top: RowSlot,
  offset: number
): ScrollAnchor | undefined => {
  if (anchor !== undefined && held) {
    return anchor;
  }
  return top.globalIndex === 0 && offset < 0
    ? undefined
    : {
        ordinal: top.kind === "row" ? top.row.ordinal : top.estOrdinal,
        index: top.globalIndex,
        offset,
        exact: false,
      };
};

/**
 * The scroll offset that puts the view back on `anchor`, given its row's
 * current extent. The offset stops inside the row: a rebuilt row is a short
 * placeholder until it loads, and a view scrolled past it never loads it.
 */
export const anchorScrollTop = (
  anchor: ScrollAnchor,
  row: { start: number; size: number },
  maxScrollTop: number
): number =>
  Math.min(
    row.start + Math.min(anchor.offset, Math.max(row.size - 1, 0)),
    maxScrollTop
  );

/** Within a pixel: the element rounds the offset it is given. */
export const isAt = (scrollTop: number, target: number | undefined): boolean =>
  target !== undefined && Math.abs(scrollTop - target) <= 1;

/**
 * Whether the hold has to scroll to `target`. Only a position that moved
 * since the view was last held at `heldAt` needs it. A view that is off an
 * unmoved position was scrolled by someone whose scroll event is still on its
 * way, and scrolling back would undo them.
 */
export const holdScrolls = (
  target: number,
  heldAt: number | undefined,
  scrollTop: number
): boolean => !isAt(target, heldAt) && !isAt(scrollTop, target);
