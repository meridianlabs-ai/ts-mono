/**
 * View-model hook for transcript collapse state.
 *
 * Bridges the app store's collapse callbacks (TranscriptCollapseState) to the
 * event list: single toggles and batched expansion for deep links. The store
 * holds only the user's choices; defaults, including collapse-all and
 * expand-all (`bulkCollapseDefaults`), are applied on read
 * (`effectiveCollapsedIds`), so a node that joins the tree later still gets
 * its default.
 */

import { useCallback } from "react";

import type { TranscriptCollapseState } from "../types";

export interface UseTranscriptCollapseOptions {
  /** Collapse state and callbacks from the app store. */
  collapseState?: TranscriptCollapseState;
}

export interface TranscriptCollapse {
  /** Record the user's collapse/expand of a single node. */
  onCollapseTranscript: (nodeId: string, collapsed: boolean) => void;
  /** Batched expansion for deep links into collapsed regions. Undefined when
   *  the store provides no bulk setter. */
  onExpandNodes: ((nodeIds: string[]) => void) | undefined;
}

export function useTranscriptCollapse(
  options: UseTranscriptCollapseOptions
): TranscriptCollapse {
  const { collapseState } = options;

  const onSetTranscriptCollapsed = collapseState?.onSetTranscriptCollapsed;

  const onCollapseTranscriptRaw = collapseState?.onCollapseTranscript;
  const onCollapseTranscript = useCallback(
    (nodeId: string, collapsed: boolean) => {
      onCollapseTranscriptRaw?.(nodeId, collapsed);
    },
    [onCollapseTranscriptRaw]
  );

  // One update for all ancestors, not a re-render per ancestor.
  const transcriptCollapsed = collapseState?.transcript;
  const onExpandNodes = useCallback(
    (nodeIds: string[]) => {
      if (!onSetTranscriptCollapsed) return;
      const next = { ...transcriptCollapsed };
      for (const id of nodeIds) next[id] = false;
      onSetTranscriptCollapsed(next);
    },
    [onSetTranscriptCollapsed, transcriptCollapsed]
  );

  return {
    onCollapseTranscript,
    onExpandNodes: onSetTranscriptCollapsed ? onExpandNodes : undefined,
  };
}
