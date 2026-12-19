import { expect, it } from "vitest";

import { normalizeEvents } from "@tsmono/inspect-common/normalize";
import {
  expectEvent,
  testModelCall,
  testModelEvent,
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
  "counts each %s slice exactly and preserves the complete expansion",
  (_, event) => {
    const events = [testStepEvent(), event];
    const before = structuredClone({ events, pools });
    const expected = expandEvents(events, pools);
    const model = expectEvent(expected[1], "model");
    const contents = model.call?.request.contents;
    const count =
      model.input.length + (Array.isArray(contents) ? contents.length : 0);
    const limits = {
      perEvent: count,
      total: count,
      work: 10_000,
      totalWork: 10_000,
    };

    expect(eventsForDisplay(events, pools, limits)).toEqual(expected);
    expect(
      eventsForDisplay(events, pools, { ...limits, perEvent: count - 1 })
    ).toBeUndefined();
    expect(
      eventsForDisplay(events, pools, { ...limits, total: count - 1 })
    ).toBeUndefined();
    expect({ events, pools }).toEqual(before);
  }
);

it("rejects four million entries before reading any selected pool item", () => {
  const messages = Array.from({ length: 2000 }, () => testUserMessage());
  Object.defineProperty(messages, 0, {
    get() {
      throw new Error("pool read");
    },
  });
  const events = [
    testModelEvent({ input_refs: [[0, 1]] }),
    testModelEvent({
      input_refs: Array.from({ length: 2000 }, () => [0, 2000]),
    }),
  ];
  expect(eventsForDisplay(events, { messages, calls: [] })).toBeUndefined();
});

it("applies separate position and content limits to each call", () => {
  const data = { messages: [], calls: ["x".repeat(3000)] };
  const one = testModelEvent({ call: testModelCall({ call_refs: [[0, 1]] }) });
  const both = testModelEvent({
    call: testModelCall({
      call_refs: [
        [0, 1],
        [0, 1],
      ],
    }),
  });
  const limits = { perEvent: 2, total: 2, work: 5000, totalWork: 20_000 };
  expect(eventsForDisplay([one, one], data, limits)).toHaveLength(2);
  expect(eventsForDisplay([one, one, one], data, limits)).toBeUndefined();
  expect(eventsForDisplay([both], data, limits)).toBeUndefined();
});

it("charges shared fields for every call displayed in the view", () => {
  const item: Record<string, number> = {};
  for (let i = 0; i < 100; i++) item[`value${i}`] = i;
  const data = { messages: [], calls: [item] };
  const event = testModelEvent({
    call: testModelCall({ call_refs: [[0, 1]] }),
  });
  const limits = { perEvent: 1, total: 3, work: 5000, totalWork: 9000 };
  expect(eventsForDisplay([event, event], data, limits)).toHaveLength(2);
  expect(eventsForDisplay([event, event, event], data, limits)).toBeUndefined();
});

it.each(["envelope", "pool"])(
  "bounds repeated attachments in the %s after normalization",
  (location) => {
    const repeated = Array<string>(150).fill("attachment://large");
    const pooled = location === "pool";
    const input = normalizeScannerInput({
      input_type: "event",
      input: testModelEvent({
        call: pooled
          ? testModelCall({ call_refs: [[0, 1]] })
          : testModelCall({ request: { repeated } }),
      }),
      input_data: {
        messages: [],
        calls: pooled ? [{ repeated }] : [],
        attachments: { large: "x".repeat(4 * 1024 * 1024) },
      },
    });
    const model = expectEvent(input.input, "model");
    expect(eventsForDisplay([model], input.eventsData)?.length).toBeUndefined();
  }
);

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
  expect(
    eventsForDisplay(events, undefined, {
      perEvent: 0,
      total: 0,
      work: 0,
      totalWork: 0,
    })
  ).toBe(events);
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

it("bounds object keys and deeply nested values", () => {
  const longKey = testModelEvent({ metadata: { ["x".repeat(10_000)]: 1 } });
  const nested = testModelEvent({ metadata: {} });
  for (let i = 0; i < 256; i++) nested.metadata = { child: nested.metadata };
  expect(
    eventsForDisplay([longKey], pools, {
      perEvent: 0,
      total: 0,
      work: 5000,
      totalWork: 10_000,
    })
  ).toBeUndefined();
  expect(eventsForDisplay([nested], pools)).toBeUndefined();
});
