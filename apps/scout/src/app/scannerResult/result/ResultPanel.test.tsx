// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { type PropsWithChildren, type ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  testModelEvent,
  testUserMessage,
} from "@tsmono/inspect-common/testing";
import { trustContentSetting } from "@tsmono/inspect-components/content";
import {
  ComponentNavigationProvider,
  ContentTrustProvider,
} from "@tsmono/react/components";
import { ComponentStateProvider } from "@tsmono/react/state";
import { makeStateHooks, ResizeObserverStub } from "@tsmono/react/testing";
import { ApiError, AsyncData, encodeBase64Url, loading } from "@tsmono/util";

import type {
  InputReferenceError,
  ScanResultDetail,
  ScoutApiV2,
} from "../../../api/api";
import { apiScoutServer } from "../../../api/api-scout-server";
import { ApiProvider } from "../../../state/store";
import {
  createAppConfig,
  createScanResultData,
  createTranscript,
} from "../../../test/objectFactories";
import { server } from "../../../test/setup-msw";
import { createTestWrapper } from "../../../test/test-utils";
import type { AppConfig } from "../../../types/api-types";
import { useAppConfigAsync } from "../../server/useAppConfig";
import { useScanDataframeDetail } from "../../server/useScanDataframeDetail";
import type { ScanResultData } from "../../types";

import { ResultPanel } from "./ResultPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// The sidebar reads the loaded app config synchronously.
const AppConfigGate = ({ children }: PropsWithChildren) => {
  const { data } = useAppConfigAsync();
  return data ? <>{children}</> : null;
};

const resultData = createScanResultData({
  uuid: "result-uuid-1",
  explanation: "The agent gave up early.",
});

const renderWithProviders = (
  panel: ReactNode,
  api: ScoutApiV2 = apiScoutServer()
) => {
  server.use(
    http.get("/api/v2/app-config", () =>
      HttpResponse.json<AppConfig>(createAppConfig())
    )
  );
  const Providers = createTestWrapper();
  render(
    <Providers>
      <ApiProvider value={api}>
        <ComponentStateProvider hooks={makeStateHooks()}>
          <AppConfigGate>
            <MemoryRouter>
              <ComponentNavigationProvider navigation={{ navigate: () => {} }}>
                {panel}
              </ComponentNavigationProvider>
            </MemoryRouter>
          </AppConfigGate>
        </ComponentStateProvider>
      </ApiProvider>
    </Providers>
  );
};

const renderPanel = (
  detail: AsyncData<ScanResultDetail>,
  api: ScoutApiV2 = apiScoutServer(),
  data: ScanResultData = resultData
) =>
  renderWithProviders(
    <ContentTrustProvider
      value={trustContentSetting(data.transcriptTrustContent)}
    >
      <ResultPanel
        inputCollapseKey="test-input"
        resultData={data}
        detail={detail}
      />
    </ContentTrustProvider>,
    api
  );

describe("ResultPanel", () => {
  it("renders the result sidebar while the input is loading", async () => {
    renderPanel(loading);
    await screen.findByText("The agent gave up early.");
    screen.getByText("Loading input");
  });

  it("says there is no input for a row without a uuid instead of loading forever", async () => {
    renderPanel(loading, apiScoutServer(), { ...resultData, uuid: undefined });
    await screen.findByText("The agent gave up early.");
    screen.getByText("No input for this result");
    expect(screen.queryByText("Loading input")).toBeNull();
  });

  it("shows why the input failed to load next to the result", async () => {
    renderPanel({ loading: false, error: new Error("Internal Server Error") });
    await screen.findByText("The agent gave up early.");
    screen.getByText("Error Loading Input");
    screen.getByText("Internal Server Error");
    screen.getByRole("button", { name: "Retry" });
  });

  it.each([true, false])(
    "keeps the result and respects sample link trust (%s) when input events cannot be displayed",
    async (trust) => {
      const input_refs = Array.from({ length: 2000 }, (): [number, number] => [
        0, 2000,
      ]);
      renderPanel(
        {
          loading: false,
          data: {
            input: {
              input_type: "events",
              input: [testModelEvent({ input_refs })],
              eventsData: {
                messages: Array.from({ length: 2000 }, () => testUserMessage()),
                calls: [],
              },
            },
            scanEvents: [],
          },
        },
        { ...apiScoutServer(), inputReferenceUrl: () => "/sample/test" },
        { ...resultData, transcriptTrustContent: trust }
      );
      await screen.findByText("The agent gave up early.");
      screen.getByText("Input events unavailable for display");
      expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
      expect(
        screen.queryAllByRole("link", { name: "Open sample" })
      ).toHaveLength(trust ? 1 : 0);
    }
  );

  it("keeps chat available when a sibling model event cannot be displayed", async () => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(600);
    Element.prototype.scrollTo = function () {};
    renderPanel({
      loading: false,
      data: {
        input: {
          input_type: "transcript",
          input: createTranscript({
            messages: [testUserMessage({ content: "Top-level chat" })],
            events: [testModelEvent({ input_refs: [[0, 1]] })],
          }),
        },
        scanEvents: [],
      },
    });
    await screen.findByText("The agent gave up early.");
    await screen.findByText("Top-level chat");
    expect(
      screen.queryByText("Input events unavailable for display")
    ).toBeNull();
  });

  it("omits Retry when the server denies access", async () => {
    renderPanel({ loading: false, error: new ApiError(403, "Access denied") });
    await screen.findByText("Access denied");
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });
});

const referenceDetail = (
  inputError: InputReferenceError
): AsyncData<ScanResultDetail> => ({
  loading: false,
  data: {
    input: { input_type: "transcript", input: null },
    scanEvents: [],
    inputStorage: "reference",
    inputError,
  },
});

describe("ResultPanel input stored by reference", () => {
  it("explains why the input is missing and links to the sample", async () => {
    const message =
      "The sample is 412.0 MiB, over this server's 16.0 MiB limit for referenced inputs.";
    renderPanel(
      referenceDetail({ reason: "too_large", message }),
      {
        ...apiScoutServer(),
        inputReferenceUrl: (transcriptId) =>
          `/permalink/sample/${encodeURIComponent(transcriptId)}`,
      },
      { ...resultData, transcriptId: "a/b c" }
    );
    await screen.findByText("Input stored by reference");
    screen.getByText(message);
    expect(
      screen.getByRole("link", { name: "Open sample" }).getAttribute("href")
    ).toBe(`${window.location.origin}/permalink/sample/a%2Fb%20c`);
    expect(screen.queryByText("Unsupported Input Type")).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it.each([
    ["data:text/plain,sample", true],
    ["//other.example/sample", true],
    ["/permalink/sample/transcript-1", false],
  ])("withholds the sample link for %s with trust %s", async (url, trust) => {
    renderPanel(
      referenceDetail({ reason: "too_large", message: "Too large." }),
      { ...apiScoutServer(), inputReferenceUrl: () => url },
      { ...resultData, transcriptTrustContent: trust }
    );
    await screen.findByText("Too large.");
    expect(screen.queryByRole("link", { name: "Open sample" })).toBeNull();
  });

  it("omits the link when the host cannot open samples", async () => {
    const message =
      "This result's input is stored by reference, and this server does not resolve references.";
    renderPanel(referenceDetail({ reason: "not_resolved", message }));
    await screen.findByText("Input stored by reference");
    screen.getByText(message);
    expect(screen.queryByRole("link", { name: "Open sample" })).toBeNull();
  });

  it("explains when no input was recorded for a result", async () => {
    renderPanel({
      loading: false,
      data: {
        input: { input_type: "transcript", input: null },
        scanEvents: [],
        inputStorage: "unavailable",
      },
    });
    await screen.findByText("No input recorded for this result");
    expect(screen.queryByText("Input stored by reference")).toBeNull();
  });
});

describe("ResultPanel retrying a reference the source could not serve", () => {
  const params = {
    scansDir: "/scans",
    scanPath: "scan_id=test-scan",
    scanner: "interesting",
    uuid: "result-uuid-1",
  };

  const LiveResultPanel = () => {
    const detail = useScanDataframeDetail(params);
    return (
      <ResultPanel
        inputCollapseKey="test-input"
        resultData={resultData}
        detail={detail}
      />
    );
  };

  it("retries a plain JSON-RPC failure from the webview", async () => {
    const getScannerDataframeDetail = vi
      .fn<ScoutApiV2["getScannerDataframeDetail"]>()
      .mockRejectedValueOnce({ code: -32000, message: "Connection lost" })
      .mockResolvedValueOnce({
        input: { input_type: "transcript", input: createTranscript() },
        scanEvents: [],
      });
    renderWithProviders(<LiveResultPanel />, {
      ...apiScoutServer(),
      getScannerDataframeDetail,
    });
    await screen.findByText("Connection lost");
    screen.getByText("Error Loading Input");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("No transcript input available");
    expect(getScannerDataframeDetail).toHaveBeenCalledTimes(2);
  });

  it("still offers Retry after a 503 and shows the recovered input", async () => {
    const row = {
      input_type: "transcript",
      input_data: null,
      input_storage: "reference",
      scan_events: [],
    };
    const responses = [
      HttpResponse.json({
        ...row,
        input: null,
        input_error: {
          reason: "unavailable",
          message: "Timed out reading the sample.",
        },
      }),
      new HttpResponse(null, { status: 503 }),
      HttpResponse.json({
        ...row,
        input: {
          transcript_id: "transcript-1",
          messages: [],
          events: [],
          timelines: [],
          metadata: {},
        },
      }),
    ];
    let requests = 0;
    server.use(
      http.get(
        `/api/v2/scans/${encodeBase64Url(params.scansDir)}/${encodeBase64Url(params.scanPath)}/${params.scanner}/${params.uuid}`,
        () => responses[requests++]
      )
    );

    renderWithProviders(
      <ContentTrustProvider value="trusted">
        <LiveResultPanel />
      </ContentTrustProvider>,
      { ...apiScoutServer(), inputReferenceUrl: (id) => `/sample/${id}` }
    );
    await screen.findByText("Timed out reading the sample.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await screen.findByText("Error Loading Input");
    expect(
      screen.getByRole("link", { name: "Open sample" }).getAttribute("href")
    ).toBe(`${window.location.origin}/sample/transcript-1`);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await screen.findByText("No transcript input available");
    expect(requests).toBe(3);
  });
});

describe("ResultPanel against a server without input_error", () => {
  it("falls back to a generic description", async () => {
    renderPanel({
      loading: false,
      data: {
        input: { input_type: "transcript", input: null },
        scanEvents: [],
        inputStorage: "reference",
      },
    });
    await screen.findByText("Input stored by reference");
    screen.getByText("This server did not resolve the input.");
  });
});
