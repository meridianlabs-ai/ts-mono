// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  testModelCall,
  testModelEvent,
  testModelOutput,
  testToolMessage,
  testUserMessage,
} from "@tsmono/inspect-common/testing";
import type { EventsData, ModelEvent } from "@tsmono/inspect-common/types";
import {
  ComponentNavigationProvider,
  ContentTrustProvider,
} from "@tsmono/react/components";
import { ComponentStateProvider } from "@tsmono/react/state";
import {
  makeReactiveStateHooks,
  ResizeObserverStub,
} from "@tsmono/react/testing";

import { ModelEventView } from "./ModelEventView";
import { withEventPools } from "./modelInput";
import { EventNode } from "./types";

const renderModel = (event: ModelEvent, pools?: EventsData) => {
  const [bound] = withEventPools([event], pools);
  if (bound?.event !== "model") throw new Error("expected a model event");
  return render(
    <ComponentStateProvider hooks={makeReactiveStateHooks()}>
      <ComponentNavigationProvider navigation={{ navigate: () => {} }}>
        <ContentTrustProvider value="trusted">
          <ModelEventView
            eventNode={new EventNode<ModelEvent>("model-1", bound, 0)}
            showToolCalls={true}
          />
        </ContentTrustProvider>
      </ComponentNavigationProvider>
    </ComponentStateProvider>
  );
};

const renderInfoTab = (event: ModelEvent) => {
  renderModel(event);
  fireEvent.click(screen.getByRole("tab", { name: "Info" }));
};

const providerRows = () =>
  screen
    .getAllByRole("button", { name: /^Copy / })
    .map((button) => button.parentElement?.textContent.trim());

describe("ModelEventView", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows disjoint input and request ranges in order, under the recorded call key", () => {
    const { container } = renderModel(
      testModelEvent({
        input_refs: [
          [2, 3],
          [0, 1],
        ],
        call: testModelCall({
          request: { model: "preserved" },
          call_key: "contents",
          call_refs: [
            [2, 3],
            [0, 1],
          ],
        }),
      }),
      {
        messages: ["first", "skipped", "last"].map((content) =>
          testUserMessage({ content })
        ),
        calls: ["request-a", "skipped", "request-c"],
      }
    );
    expect(container.textContent).toMatch(/last.*first/s);
    fireEvent.click(screen.getByRole("tab", { name: "Messages" }));
    expect(container.textContent).toMatch(/last.*first/s);
    expect(container.textContent).not.toContain("skipped");
    fireEvent.click(screen.getByRole("tab", { name: "API" }));
    expect(container.textContent).toMatch(
      /preserved.*contents.*request-c.*request-a/s
    );
    expect(container.textContent).not.toContain("skipped");
  });

  it("pages long inputs and requests without mounting the entire history", () => {
    const data = Array.from({ length: 2000 }, (_, i) => `entry-${i}!`);
    const ranges = Array.from({ length: 2000 }, (): [number, number] => [
      0,
      data.length,
    ]);
    const { container } = renderModel(
      testModelEvent({
        input_refs: ranges,
        call: testModelCall({ call_refs: ranges }),
      }),
      {
        messages: data.map((content, index) =>
          index === 50
            ? testToolMessage({ content })
            : testUserMessage({ content })
        ),
        calls: data,
      }
    );
    expect(container.textContent).toContain("entry-1999!");
    expect(container.textContent).not.toContain("entry-0!");
    for (const name of ["Messages", "API"]) {
      fireEvent.click(screen.getByRole("tab", { name }));
      expect(container.textContent).toContain("entry-0!");
      expect(container.textContent).not.toContain("entry-1999!");
      expect(container.textContent).toContain("of 4000000");
      fireEvent.click(screen.getByRole("button", { name: "Next page" }));
      expect(container.textContent).not.toContain("entry-0!");
      expect(container.textContent).toContain("entry-50!");
      fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
      expect(container.textContent).toContain("entry-0!");
    }
    expect(container.textContent).toContain('"messages"');
  });

  it("omits the section for events logged without provider ids", () => {
    renderInfoTab(testModelEvent({ config: { temperature: 0.5 } }));
    expect(screen.getByText("Configuration")).toBeDefined();
    expect(screen.queryByText("Provider IDs")).toBeNull();
  });

  it("shows a response id on its own", () => {
    renderInfoTab(
      testModelEvent({
        output: testModelOutput({ response_id: "msg_011Cfhy6C3DBn6t" }),
      })
    );
    expect(screen.getByText("Provider IDs")).toBeDefined();
    expect(providerRows()).toEqual(["responsemsg_011Cfhy6C3DBn6t"]);
    expect(screen.getByRole("button", { name: "Copy response" })).toBeDefined();
  });

  it("lists every request id in recorded order, including failed attempts", () => {
    renderInfoTab(
      testModelEvent({
        output: testModelOutput({ response_id: "chatcmpl-abc" }),
        request_ids: [
          { header: "x-request-id", id: "req_first", status: 429 },
          { header: "x-request-id", id: "req_second", status: 200 },
        ],
      })
    );
    expect(providerRows()).toEqual([
      "responsechatcmpl-abc",
      "x-request-idreq_first429",
      "x-request-idreq_second200",
    ]);
    expect(
      screen.getAllByRole("button", { name: "Copy x-request-id" })
    ).toHaveLength(2);
  });
});
