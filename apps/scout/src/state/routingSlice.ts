import { clearResultsListState } from "./scanSlice";
import type { StoreSlice } from "./store";

// Session memory for list selection and directory choices outside their routes.
export interface RoutingSlice {
  selectedScanLocation?: string;
  userTranscriptsDir?: string;
  userScansDir?: string;

  setSelectedScanLocation: (location: string) => void;
  setUserScansDir: (path: string) => void;
  setUserTranscriptsDir: (path: string) => void;
}

export const createRoutingSlice: StoreSlice<RoutingSlice> = (set) => ({
  // Every scan route selects its scan, result pages included, so this is
  // where the results list's view state is dropped for the scan being left.
  setSelectedScanLocation: (location: string) =>
    set((state) => {
      if (state.selectedScanLocation === location) return;
      state.selectedScanLocation = location;
      clearResultsListState(state);
    }),
  setUserScansDir: (path: string) => {
    set((state) => {
      state.userScansDir = path;
    });
  },
  setUserTranscriptsDir: (path: string) => {
    set((state) => {
      state.userTranscriptsDir = path;
    });
  },
});
