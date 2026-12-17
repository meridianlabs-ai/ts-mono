import { kTranscriptCollapseScope } from "@tsmono/inspect-components/transcript";

import {
  EvidenceSelectionState,
  SampleHandle,
  SampleState,
} from "../app/types";

import { StoreState } from "./store";

export interface SampleSlice {
  sample: SampleState;
  sampleActions: {
    setCollapsedEvents: (
      scope: string,
      collapsed: Record<string, boolean>
    ) => void;
    collapseEvent: (scope: string, id: string, collapsed: boolean) => void;
    clearCollapsedEvents: () => void;

    setCollapsedMode: (mode: "collapsed" | "expanded" | null) => void;

    setFilteredEventTypes: (types: string[] | null) => void;

    setTerminalsViewOpen: (open: boolean) => void;

    setSelectedOutlineId: (id: string) => void;

    /** Turn the mode on/off for the sample tab `key`; a different key starts
     *  from an empty selection. */
    setEvidenceSelectionActive: (key: string, active: boolean) => void;
    setEvidenceSelection: (
      key: string,
      selectedIds: string[],
      lastToggledId: string | null
    ) => void;
    /** Drop the selected rows; the mode toggle is left as is. */
    clearEvidenceSelection: () => void;
    resetEvidenceSelection: () => void;

    setTimelineSelected: (selected: string | null) => void;
    setActiveTimelineIndex: (index: number) => void;
  };
}

const kNoEvidenceSelection: EvidenceSelectionState = {
  key: null,
  active: false,
  selectedIds: [],
  lastToggledId: null,
};

/** Key of the evidence selection for a sample tab. */
export const evidenceSelectionKey = (
  handle: SampleHandle | undefined,
  tabId: string
): string =>
  `${handle?.logFile ?? ""}:${handle?.id ?? ""}:${handle?.epoch ?? ""}:${tabId}`;

const initialState: SampleState = {
  terminalsViewOpen: false,

  collapsedEvents: null,
  collapsedMode: null,
  eventFilter: {
    // null = the Default preset, resolved dynamically from the sample's
    // events (see dynamicDefaultExcludeEvents)
    filteredTypes: null,
  },

  selectedOutlineId: undefined,

  evidenceSelection: kNoEvidenceSelection,

  timelineSelected: null,
  activeTimelineIndex: 0,
};

export const createSampleSlice = (
  set: (fn: (state: StoreState) => void) => void
): SampleSlice => {
  const slice = {
    // Actions
    sample: initialState,
    sampleActions: {
      setCollapsedEvents: (
        scope: string,
        collapsed: Record<string, boolean>
      ) => {
        set((state) => {
          if (state.sample.collapsedEvents === null) {
            state.sample.collapsedEvents = {};
          }
          state.sample.collapsedEvents[scope] = collapsed;
        });
      },
      clearCollapsedEvents: () => {
        set((state) => {
          if (state.sample.collapsedEvents !== null) {
            state.sample.collapsedEvents = null;
          }
          state.sample.collapsedMode = null;
        });
      },
      collapseEvent: (scope: string, id: string, collapsed: boolean) => {
        set((state) => {
          if (state.sample.collapsedEvents === null) {
            state.sample.collapsedEvents = {};
          }
          if (!state.sample.collapsedEvents[scope]) {
            state.sample.collapsedEvents[scope] = {};
          }

          // An explicit false overrides a node that starts collapsed.
          state.sample.collapsedEvents[scope][id] = collapsed;
        });
      },
      // Collapse-all / expand-all starts over: earlier per-event choices
      // would otherwise win over the new mode.
      setCollapsedMode: (mode: "collapsed" | "expanded" | null) => {
        set((state) => {
          state.sample.collapsedMode = mode;
          if (state.sample.collapsedEvents !== null) {
            delete state.sample.collapsedEvents[kTranscriptCollapseScope];
          }
        });
      },
      setFilteredEventTypes: (types: string[] | null) => {
        set((state) => {
          state.sample.eventFilter.filteredTypes = types;
        });
      },
      setTerminalsViewOpen: (open: boolean) => {
        set((state) => {
          state.sample.terminalsViewOpen = open;
        });
      },
      setSelectedOutlineId: (id: string) => {
        set((state) => {
          state.sample.selectedOutlineId = id;
        });
      },
      setEvidenceSelectionActive: (key: string, active: boolean) => {
        set((state) => {
          if (state.sample.evidenceSelection.key !== key) {
            state.sample.evidenceSelection = { ...kNoEvidenceSelection, key };
          }
          state.sample.evidenceSelection.active = active;
        });
      },
      setEvidenceSelection: (
        key: string,
        selectedIds: string[],
        lastToggledId: string | null
      ) => {
        set((state) => {
          state.sample.evidenceSelection = {
            key,
            active: true,
            selectedIds,
            lastToggledId,
          };
        });
      },
      clearEvidenceSelection: () => {
        set((state) => {
          state.sample.evidenceSelection.selectedIds = [];
          state.sample.evidenceSelection.lastToggledId = null;
        });
      },
      resetEvidenceSelection: () => {
        set((state) => {
          state.sample.evidenceSelection = kNoEvidenceSelection;
        });
      },
      setTimelineSelected: (selected: string | null) => {
        set((state) => {
          state.sample.timelineSelected = selected;
        });
      },
      setActiveTimelineIndex: (index: number) => {
        set((state) => {
          state.sample.activeTimelineIndex = index;
        });
      },
    },
  } as const;

  return slice;
};
