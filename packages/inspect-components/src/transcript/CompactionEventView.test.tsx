// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { testCompactionEvent } from "@tsmono/inspect-common/testing";
import type { CompactionEvent } from "@tsmono/inspect-common/types";
import { ComponentNavigationProvider } from "@tsmono/react/components";
import { ComponentStateProvider } from "@tsmono/react/state";
import { makeStateHooks, ResizeObserverStub } from "@tsmono/react/testing";

import { CompactionEventView } from "./CompactionEventView";
import { EventNode } from "./types";

const renderView = (overrides: Partial<CompactionEvent>) =>
  render(
    <ComponentStateProvider hooks={makeStateHooks()}>
      <ComponentNavigationProvider navigation={{ navigate: () => {} }}>
        <CompactionEventView
          eventNode={
            new EventNode<CompactionEvent>(
              "compaction-1",
              testCompactionEvent({
                timestamp: new Date(0).toISOString(),
                uuid: "compaction-1",
                ...overrides,
              }),
              0
            )
          }
        />
      </ComponentNavigationProvider>
    </ComponentStateProvider>
  );

describe("CompactionEventView", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("titles a completed compaction", () => {
    renderView({ tokens_before: 10_000, tokens_after: 5_000 });
    expect(screen.getByText(/^Compaction/)).toBeDefined();
    expect(screen.queryByText(/Compaction failed/)).toBeNull();
  });

  it("titles a failed compaction and shows its error", () => {
    renderView({
      tokens_before: 10_000,
      metadata: { error: "provider failed" },
    });
    expect(screen.getByText(/Compaction failed/)).toBeDefined();
    expect(screen.getByText("provider failed")).toBeDefined();
  });
});
