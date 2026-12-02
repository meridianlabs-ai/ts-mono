import {
  createInitialSearchPanelState,
  normalizeSearchPanelState,
  type SearchPanelState,
} from "@tsmono/inspect-components/transcript-search";

import type { StoreSlice } from "./store";

// Each transcript view keeps its collapse choices under its own scope, and
// the map is persisted, so only the most recently written scopes are kept.
export const kMaxCollapseScopes = 20;

const writeCollapseScope = (
  scopes: Record<string, Record<string, boolean>>,
  scope: string,
  events: Record<string, boolean>
) => {
  // Re-inserting moves the scope to the end of the key order.
  delete scopes[scope];
  scopes[scope] = events;
  const keys = Object.keys(scopes);
  for (const key of keys.slice(
    0,
    Math.max(0, keys.length - kMaxCollapseScopes)
  )) {
    delete scopes[key];
  }
};

export interface TranscriptState {
  excludedTypes?: string[];
  collapsed?: boolean;
  outlineCollapsed?: boolean;
  displayMode?: "rendered" | "raw";
  validationSidebarCollapsed?: boolean;
}

// Open transcript state: collapse choices (one scope per transcript view,
// most recent kept), outline, and search panels.
export interface TranscriptSlice {
  transcriptCollapsedEvents: Record<string, Record<string, boolean>>;
  transcriptOutlineId?: string;
  searchPanelStates: Record<string, SearchPanelState | undefined>;

  // Transcript Detail Data
  transcriptState: TranscriptState;

  clearTranscriptState: () => void;

  setTranscriptOutlineId: (id: string) => void;
  clearTranscriptOutlineId: () => void;

  setSearchPanelState: (
    key: string,
    updater: SearchPanelState | ((prev: SearchPanelState) => SearchPanelState)
  ) => void;

  setTranscriptCollapsedEvent: (
    scope: string,
    event: string,
    collapsed: boolean
  ) => void;
  setTranscriptCollapsedEvents: (
    scope: string,
    events: Record<string, boolean>
  ) => void;
  clearTranscriptCollapsedEvents: (scopePrefix: string) => void;

  setTranscriptState: (
    updater: TranscriptState | ((prev: TranscriptState) => TranscriptState)
  ) => void;
}

export const createTranscriptSlice: StoreSlice<TranscriptSlice> = (set) => ({
  transcriptCollapsedEvents: {},
  searchPanelStates: {},
  transcriptState: {},

  clearTranscriptState: () => {
    set((state) => {
      state.searchPanelStates = {};
    });
  },
  setTranscriptOutlineId: (id: string) => {
    set((state) => {
      state.transcriptOutlineId = id;
    });
  },
  clearTranscriptOutlineId: () => {
    set((state) => {
      state.transcriptOutlineId = undefined;
    });
  },
  setSearchPanelState: (key, updater) => {
    set((state) => {
      const prev = normalizeSearchPanelState(
        state.searchPanelStates[key] ?? createInitialSearchPanelState()
      );
      state.searchPanelStates[key] =
        typeof updater === "function" ? updater(prev) : updater;
    });
  },
  setTranscriptCollapsedEvent: (
    scope: string,
    event: string,
    collapsed: boolean
  ) => {
    set((state) => {
      writeCollapseScope(state.transcriptCollapsedEvents, scope, {
        ...state.transcriptCollapsedEvents[scope],
        [event]: collapsed,
      });
    });
  },
  setTranscriptCollapsedEvents: (
    scope: string,
    events: Record<string, boolean>
  ) => {
    set((state) => {
      writeCollapseScope(state.transcriptCollapsedEvents, scope, events);
    });
  },
  clearTranscriptCollapsedEvents: (scopePrefix: string) => {
    set((state) => {
      for (const scope of Object.keys(state.transcriptCollapsedEvents)) {
        if (scope.startsWith(scopePrefix)) {
          delete state.transcriptCollapsedEvents[scope];
        }
      }
    });
  },
  setTranscriptState(updater) {
    set((state) => {
      state.transcriptState =
        typeof updater === "function"
          ? updater(state.transcriptState)
          : updater;
    });
  },
});
