// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  testModelEvent,
  testScore,
  testScoreEvent,
  testUserMessage,
} from "@tsmono/inspect-common/testing";
import { ComponentStateProvider } from "@tsmono/react/state";
import { makeStateHooks } from "@tsmono/react/testing";

import {
  createScanResultSummary,
  createTranscript,
} from "../../test/objectFactories";
import { createTestWrapper } from "../../test/test-utils";

import { toMarkdownRefs } from "./refs";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("toMarkdownRefs", () => {
  it.each([
    ["transcript", false],
    ["events", false],
    ["events", true],
  ] as const)(
    "previews the cited score in %s input (oversized sibling %s)",
    async (input_type, oversized) => {
      // The preview's virtual list needs a viewport and scrollTo in jsdom.
      Element.prototype.scrollTo = function () {};
      vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(600);
      const messages = Array.from({ length: 100 }, () => testUserMessage());
      const read = vi.fn(() => testUserMessage({ content: "Pooled evidence" }));
      Object.defineProperty(messages, 0, { get: read });
      const events = [
        testScoreEvent({
          uuid: "score1",
          score: testScore({ explanation: "Cited score detail" }),
        }),
        testModelEvent({
          uuid: "model1",
          input_refs: Array.from(
            { length: oversized ? 2000 : 1 },
            (): [number, number] => [0, oversized ? 100 : 1]
          ),
        }),
      ];
      const [score, model] = toMarkdownRefs(
        createScanResultSummary({
          eventReferences: [
            { type: "event", id: "score1", cite: "[E1]" },
            { type: "event", id: "model1", cite: "[E2]" },
          ],
        }),
        () => undefined,
        {
          input_type,
          input:
            input_type === "events"
              ? events
              : createTranscript({ events, messages: [testUserMessage()] }),
          eventsData: { messages, calls: [] },
        },
        "scan"
      );
      expect(read).not.toHaveBeenCalled();
      render(
        <ComponentStateProvider hooks={makeStateHooks()}>
          {score?.citePreview?.()}
          {oversized && model?.citePreview?.()}
        </ComponentStateProvider>,
        { wrapper: createTestWrapper() }
      );
      await screen.findByText("Cited score detail");
      if (input_type === "events" && !oversized)
        screen.getByText("Pooled evidence");
      else expect(read).not.toHaveBeenCalled();
      if (oversized) screen.getByText("This event cannot be previewed.");
    }
  );

  it.each(["constructor", "valueOf", "__proto__"])(
    "gives a %s reference no preview",
    (id) => {
      const summary = createScanResultSummary({
        messageReferences: [{ type: "message", id, cite: "[M1]" }],
        eventReferences: [{ type: "event", id, cite: "[E1]" }],
      });

      expect(
        toMarkdownRefs(summary, () => undefined, undefined, "scan_id=a")
      ).toEqual([]);
    }
  );
});
