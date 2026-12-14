import { clearDocumentSelection, getOwn } from "@tsmono/util";

import { AppState } from "../app/types";
import { Capabilities } from "../client/api/types";

import { StoreState } from "./store";

export interface AppSlice {
  app: AppState;
  capabilities: Capabilities;
  appActions: {
    setShowFind: (show: boolean) => void;
    hideFind: () => void;

    setShowingTranscriptFilterDialog: (showing: boolean) => void;
    setShowingOptionsDialog: (showing: boolean) => void;

    getMessageVisible: (name: string, defaultValue?: boolean) => boolean;
    setMessageVisible: (name: string, value: boolean) => void;

    getPropertyValue: <T>(bagName: string, key: string, defaultValue?: T) => T;
    setPropertyValue: <T>(bagName: string, key: string, value: T) => void;
    removePropertyValue: (bagName: string, key: string) => void;
    removeAllProperties: (bagName: string) => void;
    removeBagsByPrefix: (bagNamePrefix: string) => void;
    removeByPrefix: (bagName: string, prefix: string) => void;

    setDisplayMode: (mode: "raw" | "rendered") => void;
  };
}

const initialState: AppState = {
  showFind: false,
  dialogs: {
    transcriptFilter: false,
    options: false,
  },
  messages: {},
  propertyBags: {},
  displayMode: "rendered",
};

export const createAppSlice = (
  set: (fn: (state: StoreState) => void) => void,
  get: () => StoreState
): AppSlice => {
  const getBoolRecord = (
    record: Record<string, boolean>,
    name: string,
    defaultValue?: boolean
  ) => {
    if (Object.hasOwn(record, name)) {
      return record[name] ?? false;
    } else {
      return defaultValue || false;
    }
  };

  const slice = {
    // State
    app: initialState,
    // Replaced by initializeStore; nothing is available until it runs.
    capabilities: {
      downloadFiles: false,
      downloadLogs: false,
      webWorkers: false,
      streamSamples: false,
    },

    // Actions
    appActions: {
      setShowFind: (show: boolean) =>
        set((state) => {
          state.app.showFind = show;
        }),

      hideFind: () => {
        clearDocumentSelection();
        set((state) => {
          state.app.showFind = false;
        });
      },
      setShowingTranscriptFilterDialog: (showing: boolean) => {
        const state = get();
        const isShowing = state.app.dialogs.transcriptFilter;
        if (showing === isShowing) {
          return;
        }
        set((state) => {
          state.app.dialogs.transcriptFilter = showing;
        });
      },
      setShowingOptionsDialog: (showing: boolean) => {
        const state = get();
        const isShowing = state.app.dialogs.options;
        if (showing === isShowing) {
          return;
        }
        set((state) => {
          state.app.dialogs.options = showing;
        });
      },
      getMessageVisible: (name: string, defaultValue?: boolean) => {
        return getBoolRecord(get().app.messages, name, defaultValue);
      },
      setMessageVisible: (name: string, value: boolean) => {
        set((state) => {
          state.app.messages[name] = value;
        });
      },
      getPropertyValue: <T>(
        bagName: string,
        key: string,
        defaultValue?: T
      ): T => {
        const bag = getOwn(get().app.propertyBags, bagName);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- unsound-by-design generic accessor: property bags hold unknown, and T is the caller's claim about their own property
        return (
          bag !== undefined && Object.hasOwn(bag, key) ? bag[key] : defaultValue
        ) as T;
      },

      setPropertyValue: <T>(bagName: string, key: string, value: T) => {
        set((state) => {
          const bags = state.app.propertyBags;
          const bag = getOwn(bags, bagName);
          if (bag !== undefined && key !== "__proto__") {
            bag[key] = value;
            return;
          }
          // Computed keys bypass the inherited __proto__ setter, which
          // Immer rejects even when the draft already owns that property.
          const next = { ...bag, [key]: value };
          if (bagName === "__proto__") {
            state.app.propertyBags = { ...bags, [bagName]: next };
          } else {
            bags[bagName] = next;
          }
        });
      },

      removePropertyValue: (bagName: string, key: string) => {
        set((state) => {
          const bag = getOwn(state.app.propertyBags, bagName);
          if (bag !== undefined) {
            delete bag[key];
          }
        });
      },

      removeAllProperties: (bagName: string) => {
        set((state) => {
          delete state.app.propertyBags[bagName];
        });
      },

      // Remove every bag whose name starts with the prefix. Used to drop a
      // sample's scroll snapshots on exit, where the bag name carries a dynamic
      // suffix (e.g. the transcript's `:<timeline>` selection).
      removeBagsByPrefix: (bagNamePrefix: string) => {
        set((state) => {
          for (const name of Object.keys(state.app.propertyBags)) {
            if (name.startsWith(bagNamePrefix)) {
              delete state.app.propertyBags[name];
            }
          }
        });
      },

      removeByPrefix: (bagName: string, prefix: string) => {
        set((state) => {
          const bag = getOwn(state.app.propertyBags, bagName);
          if (!bag) return;
          let changed = false;
          for (const key of Object.keys(bag)) {
            if (key.startsWith(prefix)) {
              delete bag[key];
              changed = true;
            }
          }
          if (changed && Object.keys(bag).length === 0) {
            delete state.app.propertyBags[bagName];
          }
        });
      },

      setDisplayMode: (mode: "raw" | "rendered") => {
        set((state) => {
          state.app.displayMode = mode;
        });
      },
    },
  } as const;

  return slice;
};

export const initializeAppSlice = (
  set: (fn: (state: StoreState) => void) => void,
  capabilities: Capabilities
) => {
  set((state) => {
    state.capabilities = capabilities;
    if ("scrollPositions" in state.app) delete state.app.scrollPositions;
    if ("listPositions" in state.app) delete state.app.listPositions;
    if ("visibleRanges" in state.app) delete state.app.visibleRanges;
    if ("collapsed" in state.app) delete state.app.collapsed;
    if ("logsSampleView" in state.app) delete state.app.logsSampleView;
  });
};
