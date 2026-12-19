import { expect, it } from "vitest";

import { normalizeEvents } from "@tsmono/inspect-common/normalize";
import {
  expectEvent,
  testModelCall,
  testModelEvent,
  testScoreEvent,
  testStepEvent,
  testUserMessage,
} from "@tsmono/inspect-common/testing";
import { expandEvents } from "@tsmono/inspect-common/utils";

import { normalizeScannerInput } from "../../api/expandInputEvents";

import { eventsForDisplay } from "./scannerEvents";

const pools = {
  messages: [
    testUserMessage({ content: "A" }),
    testUserMessage({ content: "B" }),
  ],
  calls: [{ text: "a" }, { text: "b" }, { text: "c" }],
};

const refs: [number, number][] = [
  [-1, 10],
  [-20, -1],
  [0, 2],
  [0, 2],
  [2, 1],
  [0, 0],
];
const call = testModelCall({
  request: { model: "m" },
  call_key: "contents",
  call_refs: refs,
});

it.each([
  ["message", testModelEvent({ input_refs: refs })],
  ["call", testModelEvent({ call })],
  ["combined", testModelEvent({ input_refs: refs, call })],
])(
  "preserves complete %s expansion with signed, repeated and empty ranges",
  (_, event) => {
    const events = [testStepEvent(), event];
    const before = structuredClone({ events, pools });
    expect(eventsForDisplay(events, pools)).toEqual(
      expandEvents(events, pools)
    );
    expect({ events, pools }).toEqual(before);
  }
);

it("opens a long conversation with pooled message and API histories", () => {
  const messages = Array.from({ length: 1999 }, (_, i) =>
    testUserMessage({ id: String(i), content: "x".repeat(1000) })
  );
  const calls = messages.map(({ content }) => ({ role: "user", content }));
  const events = Array.from({ length: 1000 }, (_, i) => {
    const ranges: [number, number][] = [[0, 2 * i + 1]];
    return testModelEvent({
      input_refs: ranges,
      call: testModelCall({ call_key: "contents", call_refs: ranges }),
    });
  });
  const shown = eventsForDisplay(events, { messages, calls });
  expect(shown).toHaveLength(1000);
  const last = expectEvent(shown?.at(-1), "model");
  expect(last.input).toEqual(messages);
  expect(last.call?.request.contents).toEqual(calls);
});

it("keeps an attachment in both histories and a sibling score", () => {
  const image = "data:image/png;base64," + "a".repeat(1_250_000);
  const reference = "attachment://screenshot";
  const score = testScoreEvent({ uuid: "score1" });
  const data = normalizeScannerInput({
    input_type: "events",
    input: [
      testModelEvent({
        input_refs: [[0, 1]],
        call: testModelCall({ call_key: "input", call_refs: [[0, 1]] }),
      }),
      score,
    ],
    input_data: {
      messages: [
        testUserMessage({
          content: [{ type: "image", image: reference, detail: "auto" }],
        }),
      ],
      calls: [{ image_url: reference }],
      attachments: { screenshot: image },
    },
  });
  const events = eventsForDisplay(normalizeEvents(data.input), data.eventsData);
  const model = expectEvent(events?.[0], "model");
  expect(model.input[0]?.content).toEqual([
    { type: "image", image, detail: "auto" },
  ]);
  expect(model.call?.request.input).toEqual([{ image_url: image }]);
  expect(events?.[1]?.uuid).toBe("score1");
});

it("passes through legacy inline events and empty histories without pools", () => {
  const events = [
    testModelEvent({ input: [testUserMessage()] }),
    testModelEvent({
      input_refs: [],
      call: testModelCall({
        call_refs: [
          [0, 0],
          [-1, 0],
          [2, 1],
        ],
      }),
    }),
  ];
  expect(eventsForDisplay(events)).toBe(events);
});

it("refuses nonempty references without their corresponding pool", () => {
  expect(
    eventsForDisplay([testModelEvent({ input_refs: [[0, -1]] })])
  ).toBeUndefined();
  expect(
    eventsForDisplay([testModelEvent({ call })], { ...pools, calls: [] })
  ).toBeUndefined();
});

it.each([
  { input_refs: "oops" },
  { input_refs: [null] },
  { input_refs: [[0]] },
  { call: { request: {}, call_refs: [["0", 1]] } },
  { call: { request: {}, call_refs: [[0, 1.5]] } },
  { call: { request: {}, call_refs: [[0, 1]], call_key: {} } },
])("refuses malformed wire references %j", (fields) => {
  const events = normalizeEvents([{ event: "model", ...fields }]);
  expect(eventsForDisplay(events, pools)).toBeUndefined();
});
