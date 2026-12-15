/**
 * Scroll↔selection sync for the transcript outline.
 *
 * Tracks which transcript node is scrolled into view and reflects it as the
 * outline selection (via the nearest outline row at or above the scrolled
 * node). Outline clicks scroll the transcript programmatically; while that
 * scroll settles, tracking is suppressed so the selection doesn't flicker
 * through intermediate rows.
 */

import { useCallback, useMemo, useRef, type RefObject } from "react";

import {
  useChromeNavOwnershipRelease,
  useLatestRef,
  useMirrorToStore,
  useScrollTrack,
} from "@tsmono/react/hooks";

import { EventNode } from "../types";

const kFramesToStabilize = 10;

const noScroller: RefObject<HTMLElement | null> = { current: null };

/**
 * Find the nearest outline row at or above `targetId` in flat-list order.
 * Returns null when the target is not in the list or no outline row
 * precedes it.
 */
export function findNearestOutlineAbove(
  targetId: string,
  allNodesList: EventNode[],
  outlineIds: ReadonlySet<string>
): EventNode | null {
  const targetIndex = allNodesList.findIndex((node) => node.id === targetId);
  if (targetIndex === -1) return null;

  for (let i = targetIndex; i >= 0; i--) {
    const node = allNodesList[i];
    if (node !== undefined && node.id) {
      if (outlineIds.has(node.id)) {
        return node;
      }
    }
  }

  return null;
}

export interface UseOutlineScrollSyncOptions {
  /** Full flattened node list (unfiltered), in transcript order. */
  allNodesList: EventNode[];
  /** Rows displayed in the outline. */
  outlineNodeList: EventNode[];
  /** The transcript's scroll container. */
  scrollRef?: RefObject<HTMLDivElement | null>;
  /** Offset from the top of the scroll container where visible content begins. */
  scrollTrackOffset?: number;
  /** Set the selected outline node ID. */
  setSelectedOutlineId?: (id: string) => void;
  /** The deep-linked event, selected like an outline click when it changes. */
  linkedEventId?: string | null;
  /** Called once the linked event is selected. */
  onLinkSelected?: (id: string) => void;
  /** Maps an event to the transcript row that renders it inline, if any. */
  rowEventId?: (eventId: string) => string;
}

export interface OutlineScrollSync {
  /** Click handler for outline rows: selects the row and suppresses scroll
   *  tracking until the resulting programmatic scroll stabilizes. */
  onOutlineSelect: (nodeId: string) => void;
}

export function useOutlineScrollSync(
  options: UseOutlineScrollSyncOptions
): OutlineScrollSync {
  const {
    allNodesList,
    outlineNodeList,
    scrollRef,
    scrollTrackOffset,
    setSelectedOutlineId,
    linkedEventId,
    onLinkSelected,
    rowEventId,
  } = options;

  // Flag to indicate programmatic scrolling is in progress.
  const isProgrammaticScrolling = useRef(false);
  const lastScrollPosition = useRef<number | null>(null);
  const stableFrameCount = useRef(0);
  const settleFrame = useRef<number | null>(null);

  // A wheel, touch or scroll key is the user taking over mid-scroll.
  useChromeNavOwnershipRelease(
    isProgrammaticScrolling,
    scrollRef ?? noScroller
  );

  // Stable identities: a fresh array/callback per render would make the
  // tracker re-run its content compare (O(n)) on every streaming re-render.
  const elementIds = useMemo(
    () => allNodesList.map((node) => node.id),
    [allNodesList]
  );
  const outlineIds = useMemo(
    () => new Set(outlineNodeList.map((node) => node.id)),
    [outlineNodeList]
  );
  const onTopElement = useCallback(
    (scrolledId: string) => {
      if (!isProgrammaticScrolling.current) {
        const parentNode = findNearestOutlineAbove(
          scrolledId,
          allNodesList,
          outlineIds
        );
        if (parentNode) {
          setSelectedOutlineId?.(parentNode.id);
        }
      }
    },
    [allNodesList, outlineIds, setSelectedOutlineId]
  );
  const { checkNow } = useScrollTrack(elementIds, onTopElement, scrollRef, {
    topOffset: scrollTrackOffset,
  });
  // The settle loop outlives its render; check with the current offset.
  const checkNowRef = useLatestRef(checkNow);

  const beginProgrammaticScroll = () => {
    isProgrammaticScrolling.current = true;
    lastScrollPosition.current = null;
    stableFrameCount.current = 0;
    // A label click selects twice (the click, then its ?event link); one loop
    // keeps each stable frame counting once.
    if (settleFrame.current !== null) {
      cancelAnimationFrame(settleFrame.current);
    }

    const checkScrollStabilized = () => {
      settleFrame.current = null;
      if (!isProgrammaticScrolling.current) return;

      const currentPosition = scrollRef?.current?.scrollTop ?? null;

      if (currentPosition === lastScrollPosition.current) {
        stableFrameCount.current++;
        if (stableFrameCount.current >= kFramesToStabilize) {
          // Tracking sees the landing while still suppressed, so a later
          // throttled or polled check doesn't report it over the selection.
          checkNowRef.current();
          isProgrammaticScrolling.current = false;
          return;
        }
      } else {
        stableFrameCount.current = 0;
        lastScrollPosition.current = currentPosition;
      }

      settleFrame.current = requestAnimationFrame(checkScrollStabilized);
    };

    settleFrame.current = requestAnimationFrame(checkScrollStabilized);
  };

  const onOutlineSelect = (nodeId: string) => {
    setSelectedOutlineId?.(nodeId);
    beginProgrammaticScroll();
  };

  // A link scrolls the transcript like a click does, so it takes the same
  // suppression; otherwise tracking's report of the landing overwrites it.
  // A link no row resolves to stays with tracking, or nothing gets selected.
  const linkedRowEventId =
    linkedEventId &&
    findNearestOutlineAbove(linkedEventId, allNodesList, outlineIds)
      ? linkedEventId
      : undefined;
  useMirrorToStore(linkedRowEventId, (id) => {
    onOutlineSelect(rowEventId?.(id) ?? id);
    onLinkSelected?.(id);
  });

  return { onOutlineSelect };
}
