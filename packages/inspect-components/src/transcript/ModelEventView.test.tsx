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
  testToolCall,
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
  CapturingResizeObserver,
  makeReactiveStateHooks,
  ResizeObserverStub,
} from "@tsmono/react/testing";
import { expectDefined } from "@tsmono/util";

import { ModelEventView } from "./ModelEventView";
import { withEventPools } from "./modelInput";
import { groupRetryAttempts } from "./timeline/retryGrouping";
import { EventNode, type EventNodeContext } from "./types";

const renderModel = (
  event: ModelEvent,
  pools?: EventsData,
  context: EventNodeContext = {},
  hooks = makeReactiveStateHooks()
) => {
  const [bound] = withEventPools([event], pools);
  if (bound?.event !== "model") throw new Error("expected a model event");
  return render(
    <ComponentStateProvider hooks={hooks}>
      <ComponentNavigationProvider navigation={{ navigate: () => {} }}>
        <ContentTrustProvider value="trusted">
          <ModelEventView
            eventNode={new EventNode<ModelEvent>("model-1", bound, 0)}
            showToolCalls={true}
            context={context}
          />
        </ContentTrustProvider>
      </ComponentNavigationProvider>
    </ComponentStateProvider>
  );
};

const nextPage = () => {
  const top = expectDefined(
    screen.getAllByRole("group", { name: /1–50 of 501/ })[0],
    "top pager"
  );
  top.scrollIntoView = vi.fn();
  fireEvent.click(within(top).getByRole("button", { name: "Next page" }));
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
      { inlineExpansionUX: true }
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

  it("highlights each page and copies the entire request in range order", async () => {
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
    const highlighted = (text: string) =>
      screen.getByText(text, { selector: ".token.string" });
    await waitFor(() => highlighted('"entry-499!"'));
    nextPage();
    expect(container.textContent).toContain("51–100 of 501");
    await waitFor(() => highlighted('"entry-49!"'));
    expect(container.textContent).not.toContain("entry-499!");
    fireEvent.click(screen.getByRole("button", { name: "Copy to clipboard" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const [text] = expectDefined(writeText.mock.calls[0], "clipboard write");
    expect(JSON.parse(text)).toEqual({
      model: "preserved",
      contents: [calls[499], ...calls],
    });
    fireEvent.click(screen.getByRole("tab", { name: "Messages" }));
    fireEvent.click(screen.getByRole("tab", { name: "API" }));
    expect(container.textContent).toContain("51–100 of 501");
    expect(container.textContent).toContain("entry-49!");
  });

  it("remembers pages separately for each result, attempt and tab", () => {
    const hooks = makeReactiveStateHooks();
    const pools = {
      messages: Array.from({ length: 501 }, () => testUserMessage()),
      calls: Array.from({ length: 501 }, (_, i) => i),
    };
    const event = testModelEvent({
      uuid: "reused",
      input_refs: [[0, 501]],
      call: testModelCall({ call_refs: [[0, 501]] }),
    });
    const failed = { ...event, uuid: "prior", error: "timeout" };
    const { attempts } = groupRetryAttempts(
      withEventPools([failed, event], pools)
    );
    const open = (transcriptKey: string) =>
      renderModel(
        event,
        pools,
        { transcriptKey, retryAttempts: attempts },
        hooks
      );
    const tab = (name: string) =>
      fireEvent.click(screen.getByRole("tab", { name }));

    const first = open("result-a");
    tab("Messages");
    nextPage();
    tab("API");
    nextPage();
    tab("Messages");
    expect(first.container.textContent).toContain("Messages 51–100");
    fireEvent.click(screen.getByRole("button", { name: /1 prior retry/ }));
    fireEvent.click(screen.getByRole("button", { name: /Attempt 1/ }));
    expect(first.container.textContent).toContain("Messages 1–50");
    first.unmount();

    const second = open("result-b");
    screen.getByRole("button", { name: /1 prior retry/ });
    tab("Messages");
    expect(second.container.textContent).toContain("Messages 1–50");
    tab("API");
    expect(second.container.textContent).toContain("Request items 1–50");
    second.unmount();

    const restored = open("result-a");
    fireEvent.click(screen.getByRole("button", { name: /attempt 1/ }));
    fireEvent.click(screen.getByRole("button", { name: /Attempt 2/ }));
    tab("API");
    expect(restored.container.textContent).toContain("Request items 51–100");
    tab("Messages");
    expect(restored.container.textContent).toContain("Messages 51–100");
  });

  it("measures repeated request items once before the native copy", async () => {
    let reads = 0;
    const tokens = [110, 120, 130];
    const item = {
      get tokens() {
        reads++;
        return tokens;
      },
    };
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    renderModel(
      testModelEvent({
        call: testModelCall({
          call_refs: Array.from({ length: 501 }, () => [0, 1]),
          call_key: "__proto__",
          request: { model: "preserved" },
        }),
      }),
      { messages: [], calls: [item] }
    );
    fireEvent.click(screen.getByRole("tab", { name: "API" }));
    reads = 0;
    fireEvent.click(
      expectDefined(
        screen.getAllByRole("button", { name: "Copy to clipboard" })[0],
        "request copy"
      )
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText).toHaveBeenCalledWith(
      JSON.stringify({
        model: "preserved",
        ["__proto__"]: Array.from({ length: 501 }, () => ({ tokens })),
      })
    );
    expect(reads).toBeLessThanOrEqual(502);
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

  it("copies compact JSON when only the indentation makes the preview too large", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const item = Array<number>(4000).fill(0);
    renderModel(
      testModelEvent({
        call: testModelCall({
          call_key: "",
          call_refs: Array.from({ length: 500 }, () => [0, 1]),
        }),
      }),
      { messages: [], calls: [item] }
    );
    fireEvent.click(screen.getByRole("tab", { name: "API" }));
    expect(screen.getByRole("status").textContent).toContain(
      "too large to display"
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy to clipboard" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText).toHaveBeenCalledWith(
      JSON.stringify({ "": Array.from({ length: 500 }, () => item) })
    );
  });

  it("keeps the response and next page available when the first request page is too large", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { container } = renderModel(
      testModelEvent({
        call: testModelCall({
          call_refs: [
            ...Array.from({ length: 50 }, (): [number, number] => [0, 1]),
            [1, 452],
          ],
          response: { ok: true },
        }),
      }),
      {
        messages: [],
        calls: [
          { content: "é".repeat(180 * 1024) },
          ...Array.from({ length: 451 }, () => "small entry"),
        ],
      }
    );
    fireEvent.click(screen.getByRole("tab", { name: "API" }));
    expect(screen.getByRole("status").textContent).toContain(
      "too large to display"
    );
    const responseCopy = screen
      .getAllByRole("button", { name: "Copy to clipboard" })
      .at(-1);
    fireEvent.click(expectDefined(responseCopy, "response copy"));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        JSON.stringify({ ok: true }, null, 2)
      )
    );
    nextPage();
    expect(container.textContent).toContain("small entry");
    expect(container.textContent).not.toContain("too large to display");
  });

  it.for(["message", "tool input"])(
    "keeps an expanded %s local to its page",
    (kind, { onTestFinished }) => {
      const style = document.documentElement.style;
      const previous = style.fontSize;
      style.fontSize = "16px";
      onTestFinished(() => {
        style.fontSize = previous;
      });
      class MessageObserver extends CapturingResizeObserver {
        override observe(element?: Element) {
          if (element?.textContent.startsWith("Long message")) {
            Object.defineProperty(element, "scrollHeight", { value: 800 });
            this.resize(element, 800);
          }
        }
      }
      vi.stubGlobal("ResizeObserver", MessageObserver);
      const messages = Array.from({ length: 501 }, (_, i) => {
        const id = String(i);
        if (i % 50 !== 0) return testUserMessage({ id, content: "short" });
        const content = `Long message ${i}`;
        if (kind === "message") return testUserMessage({ id, content });
        return testAssistantMessage({
          id,
          content: "",
          tool_calls: [
            testToolCall({ id, function: "bash", arguments: { cmd: content } }),
          ],
        });
      });
      renderModel(testModelEvent({ input_refs: [[0, messages.length]] }), {
        messages,
        calls: [],
      });
      fireEvent.click(screen.getByRole("tab", { name: "Messages" }));
      fireEvent.click(screen.getByRole("button", { name: "more..." }));
      screen.getByRole("button", { name: "less..." });
      nextPage();
      expect(document.body.textContent).toContain("Long message 50");
      screen.getByRole("button", { name: "more..." });
    }
  );

  it("leaves collapsed arrays unread in repeated grouped tool results", () => {
    const chunks = Array<string>(16);
    Object.defineProperty(chunks, 0, {
      get() {
        throw new Error("read hidden chunk");
      },
    });
    const call = testToolCall({ id: "lookup", function: "lookup" });
    const messages = [
      testAssistantMessage({ content: "", tool_calls: [call] }),
      testToolMessage({
        tool_call_id: call.id,
        content: [{ type: "data", data: { chunks } }],
      }),
    ];
    renderModel(
      testModelEvent({
        input_refs: [
          [0, 2],
          [0, 2],
        ],
      }),
      { messages, calls: [] }
    );
    fireEvent.click(screen.getByRole("tab", { name: "Messages" }));
    expect(screen.getAllByText("Array(16)")).toHaveLength(2);
  });

  it("shows structured tool results both beside their calls and across pages", () => {
    const messages: EventsData["messages"] = Array.from({ length: 501 }, () =>
      testUserMessage()
    );
    for (const i of [1, 49]) {
      const call = testToolCall({ id: String(i) });
      messages[i] = testAssistantMessage({ tool_calls: [call] });
      messages[i + 1] = testToolMessage({
        tool_call_id: call.id,
        content: [
          { type: "data", data: { answer: `result-${i}` } },
          { type: "reasoning", reasoning: `reason-${i}`, redacted: false },
          {
            type: "reasoning",
            reasoning: "opaque",
            redacted: true,
            summary: `summary-${i}`,
          },
          {
            type: "document",
            filename: `doc-${i}.pdf`,
            mime_type: "application/pdf",
            document: "doc",
            citations: false,
          },
        ],
      });
    }
    const { container } = renderModel(
      testModelEvent({ input_refs: [[0, messages.length]] }),
      { messages, calls: [] }
    );
    fireEvent.click(screen.getByRole("tab", { name: "Messages" }));
    for (const i of [1, 49]) {
      if (i === 49) nextPage();
      for (const part of ["result", "reason", "summary", "doc"]) {
        expect(container.textContent).toContain(`${part}-${i}`);
      }
      expect(container.textContent).not.toContain("opaque");
    }
  });

  it("shows tool failures on the same page as the call and across a page break", () => {
    const messages: EventsData["messages"] = Array.from({ length: 501 }, () =>
      testUserMessage()
    );
    for (const i of [1, 49]) {
      const call = testToolCall({ id: String(i) });
      messages[i] = testAssistantMessage({ tool_calls: [call] });
      messages[i + 1] = testToolMessage({
        content: "",
        tool_call_id: call.id,
        error: { type: "timeout", message: `Timeout ${i}` },
      });
    }
    renderModel(testModelEvent({ input_refs: [[0, messages.length]] }), {
      messages,
      calls: [],
    });
    fireEvent.click(screen.getByRole("tab", { name: "Messages" }));
    screen.getByText("Timeout 1");
    nextPage();
    screen.getByText("Timeout 49");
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
