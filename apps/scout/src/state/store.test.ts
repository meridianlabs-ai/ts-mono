import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createWebviewStorage, isRecord } from "@tsmono/util";

import { apiScoutServer } from "../api/api-scout-server";

import {
  emptyDataframeState,
  GRID_STATE_NAME,
  type DataframeState,
} from "./dataframeState";
import { createStore } from "./store";
import { kMaxCollapseScopes } from "./transcriptSlice";

const kStorageKey = "inspect-scout-storage";

const createMemoryStorage = () => {
  const blobs = new Map<string, string>();
  return {
    blobs,
    storage: {
      getItem: (key: string) => blobs.get(key) ?? null,
      setItem: (key: string, value: string) => {
        blobs.set(key, value);
      },
      removeItem: (key: string) => {
        blobs.delete(key);
      },
    },
  };
};

const readPersistedState = (blobs: Map<string, string>) => {
  const raw = blobs.get(kStorageKey);
  if (raw === undefined) throw new Error("nothing persisted");
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !isRecord(parsed.state)) {
    throw new Error("unexpected persisted shape");
  }
  return parsed.state;
};

// Property groups are named by component ids, and transcript panels use the
// event uuid straight from the log. An id or property name that is an
// Object.prototype member must be an ordinary own entry, never a read of or
// write to the shared prototype.
describe("store properties prototype safety", () => {
  const prototypeKeys = new Set(Object.getOwnPropertyNames(Object.prototype));

  afterEach(() => {
    for (const key of Object.getOwnPropertyNames(Object.prototype)) {
      if (!prototypeKeys.has(key))
        Reflect.deleteProperty(Object.prototype, key);
    }
  });

  const actions = () => createStore(apiScoutServer()).getState();

  it.each(["__proto__", "constructor", "toString"])(
    "stores a value under id %s without touching Object.prototype",
    (id) => {
      const store = actions();

      store.setPropertyValue(id, "selectedNav", "planted-nav");

      expect(Object.hasOwn(Object.prototype, "selectedNav")).toBe(false);
      expect(store.getPropertyValue(id, "selectedNav")).toBe("planted-nav");
      expect(
        store.getPropertyValue("another-id", "selectedNav", "default")
      ).toBe("default");
    }
  );

  it.each(["bag", "__proto__", "constructor", "toString"])(
    "updates and deletes prototype-named keys in %s without losing other state",
    (bagName) => {
      const store = actions();
      store.setPropertyValue("other-bag", "keep", 42);
      store.setPropertyValue(bagName, "keep", "original");
      store.setPropertyValue(bagName, "__proto__", { version: 1 });
      store.setPropertyValue(bagName, "__proto__", { version: 2 });
      store.setPropertyValue(bagName, "constructor", "own constructor");
      store.setPropertyValue(bagName, "toString", "own toString");

      expect(store.getPropertyValue(bagName, "__proto__")).toEqual({
        version: 2,
      });
      expect(store.getPropertyValue(bagName, "keep")).toBe("original");

      store.removePropertyValue(bagName, "__proto__");
      expect(store.getPropertyValue(bagName, "__proto__", "gone")).toBe("gone");
      expect(store.getPropertyValue(bagName, "constructor")).toBe(
        "own constructor"
      );

      store.setPropertyValue(bagName, "__proto__", "restored");
      store.removeByPrefix(bagName, "__proto");
      expect(store.getPropertyValue(bagName, "__proto__", "gone")).toBe("gone");
      expect(store.getPropertyValue(bagName, "toString")).toBe("own toString");
      expect(store.getPropertyValue(bagName, "keep")).toBe("original");

      store.removeAllProperties(bagName);
      expect(store.getPropertyValue(bagName, "keep", "gone")).toBe("gone");
      expect(store.getPropertyValue("other-bag", "keep")).toBe(42);
      expect(Object.hasOwn(Object.prototype, "keep")).toBe(false);
      expect(Object.hasOwn(Object.prototype, "version")).toBe(false);
    }
  );

  it.each([false, 0, "", null, undefined])(
    "removes properties with falsy value %s and their empty group",
    (value) => {
      const store = createStore(apiScoutServer());
      for (const id of ["bag", "__proto__"]) {
        store.getState().setPropertyValue(id, "__proto__", value);
        store.getState().removePropertyValue(id, "__proto__");
        expect(Object.hasOwn(store.getState().properties, id)).toBe(false);
      }
    }
  );

  it("stores a __proto__ property inside a group as an own entry", () => {
    const store = actions();

    store.setPropertyValue("id", "__proto__", { planted_key: 1 });

    expect(Object.hasOwn(Object.prototype, "planted_key")).toBe(false);
    expect(store.getPropertyValue("id", "__proto__")).toEqual({
      planted_key: 1,
    });
  });

  it.each(["constructor", "toString", "hasOwnProperty", "__proto__"])(
    "reads an absent %s property as the default",
    (name) => {
      const store = actions();
      store.setPropertyValue("id", "other", 1);

      expect(store.getPropertyValue("id", name, "default")).toBe("default");
      expect(store.getPropertyValue(name, "other", "default")).toBe("default");
    }
  );

  it("removes properties and groups named after prototype members", () => {
    const store = actions();
    store.setPropertyValue("__proto__", "a", 1);
    store.setPropertyValue("__proto__", "b", 2);

    store.removePropertyValue("__proto__", "a");
    expect(store.getPropertyValue("__proto__", "a", "gone")).toBe("gone");
    expect(store.getPropertyValue("__proto__", "b")).toBe(2);

    store.removeByPrefix("__proto__", "b");
    expect(store.getPropertyValue("__proto__", "b", "gone")).toBe("gone");

    store.setPropertyValue("constructor", "a", 1);
    store.removeAllProperties("constructor");
    expect(store.getPropertyValue("constructor", "a", "gone")).toBe("gone");
    expect(Object.hasOwn(Object.prototype, "a")).toBe(false);
  });
});

describe("validation case selection", () => {
  it("toggles a case whose id is constructor on and off", () => {
    const store = createStore(apiScoutServer());

    store.getState().toggleValidationCaseSelection("constructor");
    expect(store.getState().validationCaseSelection).toEqual({
      constructor: true,
    });

    store.getState().toggleValidationCaseSelection("constructor");
    expect(store.getState().validationCaseSelection).toEqual({
      constructor: false,
    });
  });
});

describe("scan results list state", () => {
  const setListState = (store: ReturnType<typeof createStore>) => {
    store.getState().setScansSearchText("s1");
    store.getState().setGroupResultsBy("label");
    store.getState().setSortResults([{ column: "Value", direction: "desc" }]);
  };

  it("clears when a different scan is selected", () => {
    const store = createStore(apiScoutServer());
    store.getState().setSelectedScanLocation("scan_id=A");
    setListState(store);

    store.getState().setSelectedScanLocation("scan_id=B");

    expect(store.getState().scansSearchText).toBeUndefined();
    expect(store.getState().groupResultsBy).toBeUndefined();
    expect(store.getState().sortResults).toBeUndefined();
  });

  it("stays while the same scan stays selected", () => {
    const store = createStore(apiScoutServer());
    store.getState().setSelectedScanLocation("scan_id=A");
    setListState(store);

    store.getState().setSelectedScanLocation("scan_id=A");

    expect(store.getState().scansSearchText).toBe("s1");
    expect(store.getState().groupResultsBy).toBe("label");
    expect(store.getState().sortResults).toEqual([
      { column: "Value", direction: "desc" },
    ]);
  });
});

describe("transcript collapse scopes", () => {
  it("keeps only the most recently written scopes", () => {
    const store = createStore(apiScoutServer());
    const { setTranscriptCollapsedEvent, setTranscriptCollapsedEvents } =
      store.getState();
    setTranscriptCollapsedEvent("first", "e1", true);
    for (let i = 1; i < kMaxCollapseScopes; i++) {
      setTranscriptCollapsedEvents(`scope-${i}`, { e1: true });
    }

    // Writing to the oldest scope makes it the newest, so the next new
    // scope pushes out scope-1 instead.
    setTranscriptCollapsedEvent("first", "e2", false);
    setTranscriptCollapsedEvents("newest", { e1: true });

    const scopes = store.getState().transcriptCollapsedEvents;
    expect(Object.keys(scopes)).toHaveLength(kMaxCollapseScopes);
    expect(scopes.first).toEqual({ e1: true, e2: false });
    expect(scopes).not.toHaveProperty("scope-1");
    expect(scopes.newest).toEqual({ e1: true });
  });
});

describe("clearing transcript collapse choices", () => {
  it("drops the scopes under the prefix and keeps the rest", () => {
    const store = createStore(apiScoutServer());
    const { setTranscriptCollapsedEvents, clearTranscriptCollapsedEvents } =
      store.getState();
    setTranscriptCollapsedEvents("prefix:one", { e1: false });
    setTranscriptCollapsedEvents("prefix:two", { e1: true });
    setTranscriptCollapsedEvents("other:three", { e1: true });

    clearTranscriptCollapsedEvents("prefix:");

    expect(Object.keys(store.getState().transcriptCollapsedEvents)).toEqual([
      "other:three",
    ]);
  });
});

describe("dataframe state lifetime", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const dataframe: DataframeState = {
    ...emptyDataframeState,
    sorting: [{ id: "value", desc: true }],
    columnOrder: ["value", "transcript_id"],
    columnSizing: { value: 120 },
    columnPinning: { start: ["value"], end: [] },
    columnFilters: {
      value: {
        columnId: "value",
        filterType: "number",
        spec: { operator: ">", value: "0" },
      },
    },
    scroll: { top: 8500, left: 100 },
  };

  it("restores current dataframe state when VS Code recreates the webview", () => {
    let webviewState: unknown;
    const vscode = {
      getState: () => webviewState,
      setState: (state: unknown) => {
        webviewState = structuredClone(state);
      },
      postMessage: () => {},
    };
    const api = { ...apiScoutServer(), storage: createWebviewStorage(vscode) };
    const original = createStore(api);
    original.getState().setGridState(GRID_STATE_NAME, dataframe);
    original.getState().setSelectedResultRow(5);
    vi.runAllTimers();

    const restored = createStore(api);
    expect(restored.getState().gridStates[GRID_STATE_NAME]).toEqual(dataframe);
    expect(restored.getState().selectedResultRow).toBe(5);
    restored.getState().setGridState(GRID_STATE_NAME, (previous) => ({
      ...previous,
      sorting: [],
    }));
    expect(restored.getState().gridStates[GRID_STATE_NAME]?.sorting).toEqual(
      []
    );
    vi.runAllTimers();
  });

  it("starts fresh when the normal browser store is recreated", () => {
    const api = apiScoutServer();
    const original = createStore(api);
    original.getState().setGridState(GRID_STATE_NAME, dataframe);
    original.getState().setSelectedResultRow(5);
    vi.runAllTimers();

    const recreated = createStore(api);
    expect(recreated.getState().gridStates[GRID_STATE_NAME]).toBeUndefined();
    expect(recreated.getState().selectedResultRow).toBeUndefined();
  });
});

describe("persisted state", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  // The keys written to storage are the contract with VS Code webview state
  // (the browser build uses NoPersistence); a slice refactor must not move
  // them.
  const kPersistedKeys = [
    "gridStates",
    "highlightLabeled",
    "properties",
    "scansTableState",
    "searchPanelStates",
    "transcriptCollapsedEvents",
    "transcriptState",
    "transcriptsTableState",
    "validationCaseSelection",
  ];

  it("persists exactly the contracted keys, one action per slice", () => {
    const { blobs, storage } = createMemoryStorage();
    const store = createStore({ ...apiScoutServer(), storage });
    const state = store.getState();

    state.setShowFind(true);
    state.setSelectedScanLocation("scans/one");
    state.setScansTableState((prev) => ({
      ...prev,
      columnOrder: ["location"],
    }));
    state.setSelectedResultsView("dataframe");
    state.setPropertyValue("panel", "open", true);
    state.setTranscriptsTableState((prev) => ({
      ...prev,
      columnOrder: ["date"],
    }));
    state.setTranscriptOutlineId("outline-node");
    state.setSelectedValidationSetUri("validation://set");
    vi.runAllTimers();

    const persisted = readPersistedState(blobs);
    expect(Object.keys(persisted).sort()).toEqual(
      [
        ...kPersistedKeys,
        "selectedScanLocation",
        "selectedResultsView",
        "selectedValidationSetUri",
        "showFind",
        "transcriptOutlineId",
      ].sort()
    );
    expect(persisted.selectedResultsView).toBe("dataframe");
    expect(persisted.scansTableState).toMatchObject({
      columnOrder: ["location"],
    });
    expect(persisted.properties).toEqual({ panel: { open: true } });
    expect(persisted.transcriptsTableState).toMatchObject({
      columnOrder: ["date"],
    });
  });

  it("loads a blob with removed keys and stops persisting them", () => {
    const { blobs, storage } = createMemoryStorage();
    blobs.set(
      kStorageKey,
      JSON.stringify({
        version: 1,
        state: {
          highlightLabeled: true,
          scopedErrors: { scans: "old error" },
          transcriptsDir: "transcripts/dir",
          transcriptState: {
            displayMode: "raw",
            outlineCollapsed: true,
            validationSidebarCollapsed: true,
          },
        },
      })
    );
    const store = createStore({ ...apiScoutServer(), storage });
    expect(store.getState().highlightLabeled).toBe(true);
    expect(store.getState()).not.toHaveProperty("scopedErrors");
    expect(store.getState()).not.toHaveProperty("transcriptsDir");
    expect(store.getState().transcriptState).toEqual({ displayMode: "raw" });

    store.getState().setShowFind(true);
    vi.runAllTimers();

    const persisted = readPersistedState(blobs);
    expect(persisted.highlightLabeled).toBe(true);
    expect(persisted).not.toHaveProperty("scopedErrors");
    expect(persisted).not.toHaveProperty("transcriptsDir");
    expect(persisted.transcriptState).toEqual({ displayMode: "raw" });
  });

  it("fills table state keys an older build's blob lacks or nulled", () => {
    const { blobs, storage } = createMemoryStorage();
    blobs.set(
      kStorageKey,
      JSON.stringify({
        version: 1,
        state: {
          scansTableState: {
            sorting: [{ id: "timestamp", desc: true }],
            columnSizing: {},
          },
          transcriptsTableState: { columnOrder: null },
        },
      })
    );
    const store = createStore({ ...apiScoutServer(), storage });

    const { scansTableState, transcriptsTableState } = store.getState();
    expect(scansTableState.sorting).toEqual([{ id: "timestamp", desc: true }]);
    expect(scansTableState.columnOrder).toEqual([]);
    expect(scansTableState.columnFilters).toEqual({});
    expect(transcriptsTableState.columnOrder).toEqual([]);
    expect(transcriptsTableState.columnFilters).toEqual({});
  });
});
