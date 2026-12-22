// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  testAssistantMessage,
  testChatCompletionChoice,
  testModelCall,
  testModelEvent,
  testModelOutput,
  testUserMessage,
} from "@tsmono/inspect-common/testing";
import type { ModelEvent } from "@tsmono/inspect-common/types";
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
import { EventNode } from "./types";

const renderModel = (event: ModelEvent) =>
  render(
    <ComponentStateProvider hooks={makeReactiveStateHooks()}>
      <ComponentNavigationProvider navigation={{ navigate: () => {} }}>
        <ContentTrustProvider value="trusted">
          <ModelEventView
            eventNode={new EventNode<ModelEvent>("model-1", event, 0)}
            showToolCalls={true}
            context={{ inlineExpansionUX: true }}
          />
        </ContentTrustProvider>
      </ComponentNavigationProvider>
    </ComponentStateProvider>
  );

const renderInfoTab = (event: ModelEvent) => {
  const result = renderModel(event);
  fireEvent.click(screen.getByRole("tab", { name: "Info" }));
  return result;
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

  it.each([true, false])(
    "keeps the reply and API available on a long input (all recent %s)",
    (allRecent) => {
      const input: ModelEvent["input"] = Array.from({ length: 20_000 }, () =>
        testUserMessage({ content: "history" })
      );
      if (!allRecent) input[input.length - 2] = testAssistantMessage();
      input[input.length - 1] = testUserMessage({ content: "latest question" });
      const request = {
        model: "existing-request",
        prompts: ["one", "two", "one"],
      };
      const count = `${input.length.toLocaleString()} input messages`;
      renderModel(
        testModelEvent({
          input,
          output: testModelOutput({
            choices: [
              testChatCompletionChoice({
                message: testAssistantMessage({ content: "Original reply" }),
              }),
            ],
          }),
          call: testModelCall({ request }),
        })
      );
      screen.getByText("Original reply");
      expect(screen.queryAllByText("latest question")).toHaveLength(
        allRecent ? 0 : 1
      );
      expect(screen.queryByRole("status")?.textContent).toEqual(
        allRecent ? expect.stringContaining(count) : undefined
      );
      expect(
        screen.queryByRole("button", { name: "Show all messages" })
      ).toBeNull();

      fireEvent.click(screen.getByRole("tab", { name: "Messages" }));
      expect(screen.getByRole("status").textContent).toContain(count);
      screen.getByText("Original reply");
      fireEvent.click(screen.getByRole("tab", { name: "API" }));
      expect(JSON.parse(screen.getByRole("code").textContent)).toEqual(request);
    }
  );

  it("expands earlier messages inline for a short input", () => {
    renderModel(
      testModelEvent({
        input: [
          testUserMessage({ content: "earlier question" }),
          testAssistantMessage(),
          testUserMessage({ content: "latest question" }),
        ],
      })
    );
    screen.getByText("latest question");
    expect(screen.queryByText("earlier question")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all messages" }));
    screen.getByText("earlier question");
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
