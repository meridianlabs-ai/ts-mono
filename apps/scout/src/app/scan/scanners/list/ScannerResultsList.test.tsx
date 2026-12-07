// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { from, type ColumnTable } from "arquero";
import { http, HttpResponse } from "msw";
import { type PropsWithChildren } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  ComponentNavigationProvider,
  ExtendedFindProvider,
  type FindSource,
} from "@tsmono/react/components";
import { ComponentStateProvider } from "@tsmono/react/state";
import {
  domCountByItem,
  FindSourcesProbe,
  makeStateHooks,
  ResizeObserverStub,
} from "@tsmono/react/testing";

import {
  createAppConfig,
  createStatus,
} from "../../../../test/objectFactories";
import { server } from "../../../../test/setup-msw";
import { createTestWrapperWithStore } from "../../../../test/test-utils";
import type { AppConfig, Status } from "../../../../types/api-types";
import { useVisibleScannerResults } from "../../../hooks/useVisibleScannerResults";
import { useAppConfigAsync } from "../../../server/useAppConfig";
import { kFilterAllResults } from "../results/ScannerResultsFilter";

import { ScannerResultsList } from "./ScannerResultsList";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  // jsdom has no layout; the virtualizer sizes its viewport from clientHeight.
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(600);
  // jsdom has no scrollTo; VirtualList calls it during mount.
  Element.prototype.scrollTo = function () {};
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Rows read the scan route, which needs the loaded app config.
const AppConfigGate = ({ children }: PropsWithChildren) => {
  const { data } = useAppConfigAsync();
  return data ? <>{children}</> : null;
};

const result = (
  uuid: string,
  fields: Record<string, string | number | null>
) => ({
  uuid,
  value: "true",
  value_type: "boolean",
  input_type: "transcript",
  explanation: null,
  label: null,
  scan_error: null,
  validation_result: null,
  validation_target: null,
  transcript_source_id: `hidden-source-${uuid}`,
  transcript_metadata: "{}",
  transcript_task_set: "popularity",
  transcript_task_id: 7,
  transcript_model: "mockllm/model",
  ...fields,
});

// ScanPanelBody derives the visible results and hands them to the list.
const ListWithVisibleResults = ({
  selectedScan,
  columnTable,
}: {
  selectedScan: Status;
  columnTable: ColumnTable;
}) => (
  <ScannerResultsList
    id="results"
    selectedScan={selectedScan}
    columnTable={columnTable}
    visibleResults={useVisibleScannerResults(
      columnTable,
      selectedScan.complete
    )}
  />
);

const renderResults = async (
  rows: ReturnType<typeof result>[],
  firstText: string,
  selectedScan: Status = createStatus()
) => {
  server.use(
    http.get("/api/v2/app-config", () =>
      HttpResponse.json<AppConfig>(createAppConfig())
    )
  );
  const { wrapper: Wrapper, store } = createTestWrapperWithStore();
  let sources: (() => ReadonlyMap<string, FindSource>) | undefined;
  render(
    <Wrapper>
      <AppConfigGate>
        <ComponentStateProvider hooks={makeStateHooks()}>
          <ComponentNavigationProvider navigation={{ navigate: () => {} }}>
            <ExtendedFindProvider>
              <FindSourcesProbe onSources={(get) => (sources = get)} />
              <MemoryRouter>
                <ListWithVisibleResults
                  selectedScan={selectedScan}
                  columnTable={from(rows)}
                />
              </MemoryRouter>
            </ExtendedFindProvider>
          </ComponentNavigationProvider>
        </ComponentStateProvider>
      </AppConfigGate>
    </Wrapper>
  );
  expect(await screen.findByText(firstText)).toBeTruthy();
  const source = sources?.().get("results");
  if (!source) throw new Error("expected the results to register for Find");
  return { source, store };
};

const expectRenderedCounts = (source: FindSource, terms: string[]) => {
  for (const term of terms) {
    const counts = source.countByItem(term);
    expect(counts.length).toBeGreaterThan(0);
    expect(counts).toEqual(domCountByItem(source, document.body, term));
  }
};

it("seeds the selection, sort and filter a fresh scan view starts from", async () => {
  const { store } = await renderResults(
    [
      result("a", { identifier: "a", explanation: "First result." }),
      result("b", { identifier: "b", explanation: "Second result." }),
    ],
    "First result."
  );

  const state = store.getState();
  expect(state.selectedScanResult).toBe("a");
  expect(state.sortResults).toEqual([{ column: "Result", direction: "asc" }]);
  expect(state.selectedFilter).toBe(kFilterAllResults);
});

it("leaves the filter unset for a completed scan", async () => {
  const { store } = await renderResults(
    [result("a", { explanation: "First result." })],
    "First result.",
    createStatus({ complete: true })
  );

  expect(store.getState().selectedFilter).toBeUndefined();
});

it("counts Find matches in the text each result row shows", async () => {
  const { source } = await renderResults(
    [
      result("a", {
        explanation: "The model refused twice.",
        label: "refusal",
      }),
      result("b", { explanation: "No refusal here.", label: "compliance" }),
    ],
    "No refusal here."
  );

  // Field names and values the rows never show.
  expect(source.countByItem("transcriptSourceId")).toEqual([]);
  expect(source.countByItem("hidden-source")).toEqual([]);

  expectRenderedCounts(source, ["refus", "popularity/7", "mockllm", "true"]);
});

it("counts table values, validation targets and errors as they render", async () => {
  const { source } = await renderResults(
    [
      result("obj", {
        explanation: "Object value.",
        value: JSON.stringify({ verdict: "pass", tokens: 3, extra: [1, 2] }),
        value_type: "object",
        validation_result: "true",
        validation_target: JSON.stringify("pass-target"),
      }),
      result("arr", {
        explanation: "Array value.",
        value: JSON.stringify(["alpha", "beta"]),
        value_type: "array",
      }),
      result("err", {
        explanation: "Errored.",
        scan_error: "upstream timeout",
      }),
    ],
    "Errored."
  );

  expect(source.countByItem("validationTarget")).toEqual([]);
  expectRenderedCounts(source, [
    "verdict",
    "pass",
    "tokens",
    "[1]",
    "alpha",
    "timeout",
    "—",
  ]);
});
