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
  const suppressedTopId = useRef<string | null>(null);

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
      if (isProgrammaticScrolling.current) {
        suppressedTopId.current = scrolledId;
      } else {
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
  const { ignoreUntilScroll } = useScrollTrack(
    elementIds,
    onTopElement,
    scrollRef,
    { topOffset: scrollTrackOffset }
  );

  const beginProgrammaticScroll = () => {
    isProgrammaticScrolling.current = true;
    lastScrollPosition.current = null;
    stableFrameCount.current = 0;
    suppressedTopId.current = null;
    // A label click selects twice (the click, then its ?event link); one loop
    // keeps each stable frame counting once.
    if (settleFrame.current !== null) {
      cancelAnimationFrame(settleFrame.current);
    }

    const checkScrollStabilized = () => {
      settleFrame.current = null;
      if (!isProgrammaticScrolling.current) {
        // The user took over. Tracking already saw the row it reports, so it
        // won't report it again; apply it here.
        if (suppressedTopId.current !== null) {
          onTopElement(suppressedTopId.current);
        }
        return;
      }

      const currentPosition = scrollRef?.current?.scrollTop ?? null;

      if (currentPosition === lastScrollPosition.current) {
        stableFrameCount.current++;
        if (stableFrameCount.current >= kFramesToStabilize) {
          // A later throttled or polled check at the landing would report its
          // own pick over the selection; the next scroll is the user's.
          ignoreUntilScroll();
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
  const loadedLinkId =
    linkedEventId && allNodesList.some((node) => node.id === linkedEventId)
      ? linkedEventId
      : undefined;
  useMirrorToStore(loadedLinkId, (id) => {
    const target = rowEventId?.(id) ?? id;
    if (!findNearestOutlineAbove(target, allNodesList, outlineIds)) return;
    onOutlineSelect(target);
    onLinkSelected?.(id);
  });

  return { onOutlineSelect };
}
