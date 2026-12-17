import type { StoreSlice } from "./store";

export interface AppSlice {
  singleFileMode?: boolean;
  showFind?: boolean;

  setShowFind: (show: boolean) => void;
  setSingleFileMode: (enabled: boolean) => void;
}

export const createAppSlice: StoreSlice<AppSlice> = (set) => ({
  setShowFind(show: boolean) {
    set((state) => {
      state.showFind = show;
    });
  },
  setSingleFileMode: (enabled: boolean) => {
    set((state) => {
      state.singleFileMode = enabled;
    });
  },
});
