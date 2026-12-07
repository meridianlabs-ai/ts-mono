/**
 * View-model hook for outline collapse state (the outline twin of
 * useTranscriptCollapse).
 *
 * Bridges the app store's outline collapse scope to the outline component.
 * The store holds only the user's choices; each row without one gets its
 * default on read.
 */

import { useMemo } from "react";

import { effectiveCollapsedIds } from "../transform/collapse";
import { type TranscriptCollapseState } from "../types";

export interface OutlineCollapseState {
  /** The user's choices for the outline; other rows get their default. */
  collapsed?: Record<string, boolean>;
  /** Collapse/expand a single outline node. */
  onCollapse?: (nodeId: string, collapsed: boolean) => void;
}

/** Project the transcript-level collapse store down to the outline scope. */
export function outlineCollapseState(
  collapseState: TranscriptCollapseState | undefined
): OutlineCollapseState | undefined {
  return collapseState
    ? {
        collapsed: collapseState.outline,
        onCollapse: collapseState.onCollapseOutline,
      }
    : undefined;
}

export interface OutlineCollapse {
  /** Collapsed-id map for outline row derivation: choices over defaults. */
  collapsedIds: Record<string, boolean>;
  /** Per-row collapsed accessor. */
  getCollapsed: (id: string) => boolean;
  /** Collapse/expand a single outline row. */
  setCollapsed: ((id: string, collapsed: boolean) => void) | undefined;
}

export function useOutlineCollapse(
  defaultCollapsedIds: Record<string, boolean>,
  collapse?: OutlineCollapseState
): OutlineCollapse {
  const choices = collapse?.collapsed;
  // The compiler skips a hook that calls no hooks, and the outline rebuilds
  // and re-measures its rows whenever this map's identity changes.
  const { collapsedIds, getCollapsed } = useMemo(() => {
    const ids = effectiveCollapsedIds(defaultCollapsedIds, choices);
    return {
      collapsedIds: ids,
      getCollapsed: (id: string) => ids[id] === true,
    };
  }, [defaultCollapsedIds, choices]);
  return { collapsedIds, getCollapsed, setCollapsed: collapse?.onCollapse };
}
