import { describe, expect, it } from "vitest";

import { testUserMessage } from "@tsmono/inspect-common/testing";

import { createTranscript } from "../test/objectFactories";

import { expandInputEvents } from "./expandInputEvents";

describe("expandInputEvents", () => {
  it("resolves attachment refs carried in input_data", () => {
    const id = "image-01.png";
    const input = createTranscript({
      transcript_id: "t1",
      messages: [testUserMessage({ id: "m1", content: `attachment://${id}` })],
    });

    const result = expandInputEvents(input, "transcript", {
      messages: [],
      calls: [],
      attachments: { [id]: "hello" },
    });

    expect(result).toEqual({
      ...input,
      messages: [testUserMessage({ id: "m1", content: "hello" })],
    });
  });

  // Wire data of an older vintage than the generated types admit: a pre-2025
  // writer omits working_start, and scout renders these through the shared
  // transcript components, which read it unguarded.
  const legacyStepEvent = { event: "step", action: "begin", name: "solve" };
  const legacyTranscript = {
    transcript_id: "t1",
    messages: [],
    events: [legacyStepEvent],
    timelines: [],
    metadata: {},
  };
  const legacyModelEvent = { event: "model", timestamp: "t", model: "m" };

  it("keeps four million logical input messages in compact ranges", () => {
    const messages = Array.from({ length: 2000 }, (_, i) =>
      testUserMessage({ id: String(i) })
    );
    const input_refs = Array.from({ length: 2000 }, () => [0, 2000]);
    const result = expandInputEvents(
      [{ ...legacyModelEvent, input: [], input_refs }],
      "events",
      { messages, calls: [] }
    );

    const first = Array.isArray(result) ? result[0] : undefined;
    if (!first || !("event" in first) || first.event !== "model") {
      throw new Error("expected a model event");
    }
    expect(first.input).toHaveLength(0);
    expect(first.input_refs).toEqual(input_refs);
  });

  it("normalizes legacy events missing type-required fields (#555)", () => {
    const result = expandInputEvents(legacyTranscript, "transcript", {
      messages: [],
      calls: [],
    });

    expect(result).toMatchObject({
      events: [{ event: "step", working_start: 0, timestamp: "" }],
    });
  });

  it("normalizes legacy transcript events when input_data is absent", () => {
    // Old scans predate the input_data column entirely — the server sends
    // null — and their events are exactly the ones needing fills.
    const result = expandInputEvents(legacyTranscript, "transcript", null);

    expect(result).toMatchObject({
      events: [{ event: "step", working_start: 0, timestamp: "" }],
    });
  });

  it("fills messages/timelines/metadata a legacy transcript omits", () => {
    const result = expandInputEvents(
      { transcript_id: "t1", events: [legacyStepEvent] },
      "transcript",
      null
    );

    expect(result).toEqual({
      transcript_id: "t1",
      events: [{ ...legacyStepEvent, working_start: 0, timestamp: "" }],
      messages: [],
      timelines: [],
      metadata: {},
    });
  });

  it("normalizes bare event-list inputs when input_data is absent", () => {
    const result = expandInputEvents([legacyModelEvent], "events", null);

    expect(result).toMatchObject([
      { event: "model", working_start: 0, config: {}, tools: [] },
    ]);
  });

  // inspect_ai 0.3.123–0.3.125 wrote tool-use values as JSON values.
  it("normalizes message inputs", () => {
    const legacy = {
      role: "assistant",
      content: [
        {
          type: "tool_use",
          tool_type: "web_search",
          id: "srvtoolu_1",
          name: "web_search",
          arguments: { query: "q" },
          result: [],
        },
      ],
    };
    const converted = {
      ...legacy,
      content: [
        { ...legacy.content[0], arguments: '{"query":"q"}', result: "[]" },
      ],
    };

    expect(expandInputEvents([legacy], "messages", null)).toEqual([converted]);
    expect(expandInputEvents(legacy, "message", null)).toEqual(converted);
  });

  it("normalizes single-event inputs", () => {
    const result = expandInputEvents(legacyModelEvent, "event", null);

    expect(result).toMatchObject({
      event: "model",
      working_start: 0,
      config: {},
      tools: [],
    });
  });

  it("normalizes bare event-list inputs too", () => {
    const result = expandInputEvents([legacyModelEvent], "events", {
      messages: [],
      calls: [],
    });

    expect(result).toMatchObject([
      { event: "model", working_start: 0, config: {}, tools: [] },
    ]);
  });
});
