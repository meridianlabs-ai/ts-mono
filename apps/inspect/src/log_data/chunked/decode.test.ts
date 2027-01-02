import { describe, expect, it } from "vitest";

import { testSpanBeginEvent } from "@tsmono/inspect-common/testing";

import { testSkeleton, testSkeletonSpan } from "../testFixtures";

import { ChunkByteStore, SequenceReader } from "./chunkStore";
import { decodeRange } from "./decode";
import { SkeletonIndex } from "./skeletonIndex";
import type { ChunkedEvent } from "./types";

// Bypasses the opener, which rejects this skeleton before decode sees it.
describe("decode progress", () => {
  it.each([true, false])(
    "rejects an inverted extent when collapsed=%s",
    async (collapsed) => {
      const event = testSpanBeginEvent({ id: "s" });
      const events = new SequenceReader<ChunkedEvent>(
        new ChunkByteStore({
          readFile: () =>
            Promise.resolve(new TextEncoder().encode(JSON.stringify([event]))),
        }),
        () => "events/0.json",
        [0],
        1
      );
      const skeleton = testSkeleton(
        [
          testSkeletonSpan({
            extent: [0, -1],
            events: 1,
            children: collapsed ? { tool: 1 } : {},
          }),
        ],
        { events: 1, models: 0 }
      );
      await expect(
        decodeRange(
          {
            events,
            stats: [],
            skel: new SkeletonIndex(skeleton),
            isCollapsed: () => collapsed,
            visible: () => true,
          },
          0,
          1,
          false
        )
      ).rejects.toThrow("transcript decode did not advance");
    }
  );
});
