// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ChatMessage } from "@tsmono/inspect-common/types";

import { type ChunkedSample } from "./chunked";
import { useChunkedEventOrdinal } from "./chunkedEventLink";
import {
  testHandle as handle,
  makeWrapper,
  sequenceReaderOver,
  testChunkedSample,
  testSkeleton,
  testSkeletonSpan,
} from "./testFixtures";

const sampleWithEvents = (
  uuidToOrdinal: ChunkedSample["uuidToOrdinal"]
): ChunkedSample => ({
  ...testChunkedSample(sequenceReaderOver<ChatMessage>([])),
  uuidToOrdinal,
});

const ordinals = new Map([["event-7", 7]]);
const chunked = sampleWithEvents((uuid) => Promise.resolve(ordinals.get(uuid)));

const renderLink = (
  sample: ChunkedSample | undefined,
  eventId: string | null
) =>
  renderHook(() => useChunkedEventOrdinal(handle, sample, eventId), {
    wrapper: makeWrapper(),
  });

describe("useChunkedEventOrdinal", () => {
  it("resolves a linked event to its ordinal", async () => {
    const { result } = renderLink(chunked, "event-7");
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.data).toBe(7));
  });

  it("resolves a linked span id to the span's begin ordinal", async () => {
    const withSpan: ChunkedSample = {
      ...chunked,
      skeleton: testSkeleton([testSkeletonSpan({ id: "span-3", begin: 3 })]),
    };
    const { result } = renderLink(withSpan, "span-3");
    await waitFor(() => expect(result.current.data).toBe(3));
  });

  it("reports an event the sample lacks as null", async () => {
    const { result } = renderLink(chunked, "no-such-event");
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
  });

  it("surfaces a failed uuid read as an error", async () => {
    const failing = sampleWithEvents(() =>
      Promise.reject(new Error("read failed"))
    );
    const { result } = renderLink(failing, "event-7");
    await waitFor(() =>
      expect(result.current.error?.message).toBe("read failed")
    );
  });

  it("has nothing to resolve without a link, a chunked sample or a handle", () => {
    const nothing = { data: undefined, loading: false };
    expect(renderLink(chunked, null).result.current).toEqual(nothing);
    expect(renderLink(undefined, "event-7").result.current).toEqual(nothing);
    expect(
      renderHook(() => useChunkedEventOrdinal(undefined, chunked, "event-7"), {
        wrapper: makeWrapper(),
      }).result.current
    ).toEqual(nothing);
  });
});
