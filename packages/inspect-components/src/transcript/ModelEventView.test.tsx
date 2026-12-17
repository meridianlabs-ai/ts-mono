// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  testAssistantMessage,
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
import { expectDefined } from "@tsmono/util";

import { ModelEventView } from "./ModelEventView";
import { withEventPools } from "./modelInput";
import { EventNode } from "./types";

const renderModel = (
  event: ModelEvent,
  pools?: EventsData,
  inlineExpansionUX = false
) => {
  const [bound] = withEventPools([event], pools);
  if (bound?.event !== "model") throw new Error("expected a model event");
  return render(
    <ComponentStateProvider hooks={makeReactiveStateHooks()}>
      <ComponentNavigationProvider navigation={{ navigate: () => {} }}>
        <ContentTrustProvider value="trusted">
          <ModelEventView
            eventNode={new EventNode<ModelEvent>("model-1", bound, 0)}
            showToolCalls={true}
            context={{ inlineExpansionUX }}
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

  it("keeps inline expansion and both full tabs for ordinary pooled inputs", () => {
    const messages = Array.from({ length: 51 }, (_, i) =>
      testUserMessage({ id: String(i), content: `question-${i}!` })
    );
    const history = [
      testUserMessage({ id: "start", content: "earlier turn" }),
      testAssistantMessage(),
      ...messages,
    ];
    const { container } = renderModel(
      testModelEvent({
        input_refs: [[0, history.length]],
        call: testModelCall({ call_refs: [[0, 500]] }),
      }),
      {
        messages: history,
        calls: Array.from({ length: 500 }, (_, i) => `call-${i}!`),
      },
      true
    );
    expect(container.textContent).toContain("question-0!");
    expect(container.textContent).not.toContain("earlier turn");
    fireEvent.click(screen.getByRole("button", { name: "Show all messages" }));
    expect(container.textContent).toContain("earlier turn");
    fireEvent.click(screen.getByRole("tab", { name: "Messages" }));
    expect(container.textContent).toContain("question-50!");
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "API" }));
    expect(container.textContent).toContain("call-499!");
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
  });

  it("copies the entire request from a later page, preserving the key and range order", async () => {
    const calls = Array.from({ length: 500 }, (_, i) => ({
      text: `entry-${i}!`,
    }));
    const writeText = vi
      .fn<(text: string) => Promise<void>>()
      .mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { container } = renderModel(
      testModelEvent({
        call: testModelCall({
          request: { model: "preserved" },
          call_key: "contents",
          call_refs: [
            [499, 500],
            [0, 500],
          ],
        }),
      }),
      { messages: [], calls }
    );
    fireEvent.click(screen.getByRole("tab", { name: "API" }));
    const pager = expectDefined(
      screen.getAllByRole("group", { name: /Request items/ })[0],
      "top pager"
    );
    pager.scrollIntoView = vi.fn();
    fireEvent.click(within(pager).getByRole("button", { name: "Next page" }));
    expect(container.textContent).toContain("51–100 of 501");
    expect(container.textContent).not.toContain("entry-499!");
    fireEvent.click(screen.getByRole("button", { name: "Copy to clipboard" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const [text] = expectDefined(writeText.mock.calls[0], "clipboard write");
    expect(JSON.parse(text)).toEqual({
      model: "preserved",
      contents: [calls[499], ...calls],
    });
  });

  it("refuses a large UTF-8 request without copying its page or disabling response copy", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    renderModel(
      testModelEvent({
        call: testModelCall({
          call_refs: [
            [0, 50],
            ...Array.from({ length: 451 }, (): [number, number] => [50, 51]),
          ],
          response: { ok: true },
        }),
      }),
      {
        messages: [],
        calls: [
          ...Array.from({ length: 50 }, () => "small"),
          "é".repeat(20 * 1024),
        ],
      }
    );
    fireEvent.click(screen.getByRole("tab", { name: "API" }));
    const [requestCopy] = screen.getAllByRole("button", {
      name: "Copy to clipboard",
    });
    fireEvent.click(expectDefined(requestCopy, "request copy button"));
    expect(screen.getByRole("status").textContent).toContain(
      "too large to copy"
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy to clipboard" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        JSON.stringify({ ok: true }, null, 2)
      )
    );
    expect(writeText).toHaveBeenCalledOnce();
  });

  it("pages long inputs and requests from either end and returns to the top", async () => {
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
      const pagers = screen.getAllByRole("group", { name: /1–50 of 4000000/ });
      expect(pagers).toHaveLength(2);
      const top = expectDefined(pagers[0], "top pager");
      const bottom = expectDefined(pagers[1], "bottom pager");
      const scroll = vi.fn();
      top.scrollIntoView = scroll;
      const next = { name: "Next page" };
      const bottomNext = within(bottom).getByRole("button", next);
      bottomNext.focus();
      fireEvent.click(bottomNext);
      expect(container.textContent).not.toContain("entry-0!");
      expect(container.textContent).toContain("entry-50!");
      const ranges = screen.getAllByText(/51–100 of 4000000/);
      expect(ranges).toHaveLength(2);
      expect(
        ranges.filter((el) => el.getAttribute("aria-live") === "polite")
      ).toHaveLength(1);
      await waitFor(() =>
        expect(scroll).toHaveBeenCalledWith({ block: "start" })
      );
      expect(document.activeElement).toBe(
        within(top).getByRole("button", next)
      );
      const topPrevious = within(top).getByRole("button", {
        name: "Previous page",
      });
      topPrevious.focus();
      fireEvent.click(topPrevious);
      expect(container.textContent).toContain("entry-0!");
      await waitFor(() => expect(scroll).toHaveBeenCalledTimes(2));
      expect(document.activeElement).toBe(
        within(top).getByRole("button", next)
      );
    }
    expect(container.textContent).toMatch(
      /Request items.*entry-0!.*Request items.*Response/s
    );
    expect(container.textContent).toContain('"messages"');
    expect(container.textContent).toContain("too large to copy");
    expect(
      screen.queryByRole("button", { name: "Copy to clipboard" })
    ).toBeNull();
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
