/**
 * Cast-free fixtures for log_data tests: fully-typed minimal values of the
 * generated log types, and a real ChunkedSample over in-memory chunks (no
 * `as unknown as` — fixtures break loudly when the types move).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, ReactNode } from "react";
import { vi } from "vitest";

import {
  testAssistantMessage,
  testChatCompletionChoice,
  testEvalSample,
  testModelEvent,
  testModelOutput,
  testUserMessage,
} from "@tsmono/inspect-common/testing";
import { ChatMessage, EvalSample, Event } from "@tsmono/inspect-common/types";

import { SampleHandle } from "../app/types";

import {
  ChunkByteStore,
  SequenceReader,
  SkeletonIndex,
  type ChunkedEvent,
  type ChunkedSample,
  type SampleSkeleton,
  type SkeletonSpan,
} from "./chunked";
import { type EngineDatabase, type ListingChange } from "./fetchEngine";
import { type EvalSampleData } from "./sampleData";

const encoder = new TextEncoder();

export const testHandle: SampleHandle = {
  logFile: "log.eval",
  id: "s1",
  epoch: 1,
};

/** Sample data for a settled (fetched, non-streaming) monolith sample. */
export const settledData = (messages: ChatMessage[]): EvalSampleData => ({
  sample: testEvalSampleWithMessages(messages),
  status: "ok",
  error: undefined,
  running: [],
  eventsCleared: false,
  backfilling: false,
});

/** A renderHook wrapper providing a QueryClient. */
export const makeWrapper = (client: QueryClient = new QueryClient()) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client }, children);
  };

export const testMessages = (count: number): ChatMessage[] =>
  Array.from({ length: count }, (_, i) =>
    testUserMessage({ id: `m-${i}`, content: `message ${i}` })
  );

export const testEvalSampleWithMessages = (
  messages: ChatMessage[]
): EvalSample =>
  testEvalSample({
    id: "s1",
    input: "input",
    target: "",
    messages,
    output: testModelOutput({ model: "test" }),
  });

export {
  testClientAPI,
  testLogDetails,
  testLogHeader,
  testLogPreview,
  testSampleSummary,
} from "../client/api/testClientApi";

/**
 * Wait out a listing refetcher (`logListingsSettled`,
 * `sampleListingsSettled`) whose pauses run on fake time, so a test doesn't
 * sit through them. IndexedDB (fake-indexeddb) runs on real `setImmediate`.
 */
export const settleOnFakeTime = async (
  settled: () => Promise<void>
): Promise<void> => {
  const state = { settled: false };
  const finish = () => {
    state.settled = true;
  };
  const done = settled().then(finish, finish);
  while (!state.settled) {
    await vi.advanceTimersByTimeAsync(100);
    await new Promise((resolve) => setImmediate(resolve));
  }
  await done;
};

/** A listing sync's change, empty but for the parts given. */
export const listingChange = (
  change: Partial<ListingChange> = {}
): ListingChange => ({ listing: [], deleted: [], invalidated: [], ...change });

const notStubbed = (method: string) => () =>
  Promise.reject(new Error(`testEngineDatabase: ${method} is not stubbed`));

/**
 * An in-memory engine database with the given reads overridden. Un-overridden
 * reads reject, so a test never silently falls through to IndexedDB.
 */
export const testEngineDatabase = (
  overrides: Partial<EngineDatabase> = {}
): EngineDatabase => ({
  readLogs: notStubbed("readLogs"),
  readLogRow: notStubbed("readLogRow"),
  getCacheStats: notStubbed("getCacheStats"),
  ...overrides,
});

/** A model event whose input/output messages carry the given ids. */
export const testModelEventWithIds = (
  inputId: string,
  outputId: string
): Event =>
  testModelEvent({
    model: "test",
    timestamp: "2026-01-01T00:00:00+00:00",
    input: [testUserMessage({ id: inputId, content: "hello", source: null })],
    output: testModelOutput({
      model: "test",
      choices: [
        testChatCompletionChoice({
          message: testAssistantMessage({
            id: outputId,
            content: "response",
            source: "generate",
          }),
        }),
      ],
    }),
  });

/** A real single-chunk reader over an in-memory item array. */
export const sequenceReaderOver = <T>(items: T[]): SequenceReader<T> =>
  new SequenceReader(
    new ChunkByteStore({
      readFile: () => Promise.resolve(encoder.encode(JSON.stringify(items))),
    }),
    (start) => `chunk/${start}.json`,
    [0],
    items.length
  );

/** A reader whose every read rejects — hydration/read failure paths. */
export const failingSequenceReader = <T>(error: Error): SequenceReader<T> =>
  new SequenceReader(
    new ChunkByteStore({ readFile: () => Promise.reject(error) }),
    (start) => `chunk/${start}.json`,
    [0],
    undefined
  );

/** A span holding only its begin and end markers at `[begin, begin + 1]`. */
export const testSkeletonSpan = (
  overrides: Partial<SkeletonSpan> = {}
): SkeletonSpan => {
  const begin = overrides.begin ?? 0;
  return {
    id: "s",
    name: overrides.id ?? "s",
    begin,
    extent: [begin, begin + 1],
    t: ["2024-01-01T00:00:00+00:00", "2024-01-01T00:00:00+00:00"],
    working: [0, 0],
    events: 2,
    models: 0,
    gap_models: [0],
    children: {},
    ...overrides,
  };
};

export const testSkeleton = (
  spans: SkeletonSpan[] = [],
  counts: SampleSkeleton["counts"] = { events: 0, models: 0 }
): SampleSkeleton => ({
  version: 1,
  counts,
  spans,
  notables: [],
  overflow: {},
});

const emptySkeleton = testSkeleton();

/**
 * A ChunkedSample whose conversation reads from `messages`; everything
 * else is real-but-empty. `messageRefs` defaults to one range covering
 * the reader's known count.
 */
export const testChunkedSample = (
  messages: SequenceReader<ChatMessage>,
  messageRefs?: [number, number][]
): ChunkedSample => ({
  shell: {
    id: "s1",
    epoch: 1,
    message_refs: messageRefs ?? [[0, messages.knownCount]],
  },
  skeleton: emptySkeleton,
  skel: new SkeletonIndex(emptySkeleton),
  stats: [],
  events: sequenceReaderOver<ChunkedEvent>([]),
  messages,
  calls: sequenceReaderOver<unknown>([]),
  attachments: sequenceReaderOver<string>([]),
  uuidToOrdinal: () => Promise.resolve(undefined),
});
