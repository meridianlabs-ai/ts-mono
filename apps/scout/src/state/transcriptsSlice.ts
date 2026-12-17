import { ColumnSizingState, SortingState } from "@tanstack/react-table";

import type { ColumnFilter } from "@tsmono/inspect-components/columnFilter";

import { TranscriptInfo } from "../types/api-types";

import type { StoreSlice } from "./store";

// Transcripts table UI state
export interface TranscriptsTableState {
  columnSizing: ColumnSizingState;
  columnOrder: string[];
  sorting: SortingState;
  focusedRowId: string | null;
  columnFilters: Record<string, ColumnFilter>;
  visibleColumns?: Array<keyof TranscriptInfo>;
}

// The transcripts list's table state.
export interface TranscriptsSlice {
  transcriptsTableState: TranscriptsTableState;

  setTranscriptsTableState: (
    updater:
      | TranscriptsTableState
      | ((prev: TranscriptsTableState) => TranscriptsTableState)
  ) => void;
}

export const createTranscriptsSlice: StoreSlice<TranscriptsSlice> = (set) => ({
  transcriptsTableState: {
    columnSizing: {},
    columnOrder: [],
    sorting: [{ id: "date", desc: true }],
    focusedRowId: null,
    columnFilters: {},
  },

  setTranscriptsTableState: (updater) => {
    set((state) => {
      state.transcriptsTableState =
        typeof updater === "function"
          ? updater(state.transcriptsTableState)
          : updater;
    });
  },
});
