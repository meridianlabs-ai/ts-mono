// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  testMessageEvent,
  testSystemMessage,
  testToolMessage,
  testUserMessage,
} from "@tsmono/inspect-common/testing";
import type { ChatMessage, MessageEvent } from "@tsmono/inspect-common/types";
import { ComponentNavigationProvider } from "@tsmono/react/components";
import { ComponentStateProvider } from "@tsmono/react/state";
import { makeStateHooks, ResizeObserverStub } from "@tsmono/react/testing";

import { MessageEventView } from "./MessageEventView";
import { EventNode } from "./types";

const renderView = (message: ChatMessage) =>
  render(
    <ComponentStateProvider hooks={makeStateHooks()}>
      <ComponentNavigationProvider navigation={{ navigate: () => {} }}>
        <MessageEventView
          eventNode={
            new EventNode<MessageEvent>(
              "message-1",
              testMessageEvent({ message, uuid: "message-1" }),
              0
            )
          }
        />
      </ComponentNavigationProvider>
    </ComponentStateProvider>
  );

describe("MessageEventView", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("titles the row with the message's role and shows its text", () => {
    renderView(testUserMessage({ content: "Any update?" }));
    expect(screen.getByText(/Message: user/)).toBeDefined();
    expect(screen.getByText("Any update?")).toBeDefined();
  });

  it("renders a system message the same way", () => {
    renderView(
      testSystemMessage({ content: "Error: the stream was interrupted" })
    );
    expect(screen.getByText(/Message: system/)).toBeDefined();
    expect(screen.getByText("Error: the stream was interrupted")).toBeDefined();
  });

  it("shows a tool message's text", () => {
    renderView(testToolMessage({ content: "tool result" }));
    expect(screen.getByText(/Message: tool/)).toBeDefined();
    expect(screen.getByText("tool result")).toBeDefined();
  });
});
