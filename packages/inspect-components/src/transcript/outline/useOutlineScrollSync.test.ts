// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import type { RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { testModelEvent, testToolEvent } from "@tsmono/inspect-common/testing";

import { eventNode } from "../testHelpers";
import type { EventNode } from "../types";

import {
  findNearestOutlineAbove,
  useOutlineScrollSync,
} from "./useOutlineScrollSync";

// Capture useScrollTrack's callback so tests can simulate scroll reports.
let scrollTrackCallback: ((id: string) => void) | null = null;
const ignoreUntilScroll = vi.fn<() => void>();
vi.mock("@tsmono/react/hooks", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@tsmono/react/hooks")>();
  return {
    ...mod,
    useScrollTrack: (_ids: string[], callback: (id: string) => void) => {
      scrollTrackCallback = callback;
      return { ignoreUntilScroll };
    },
  };
});

// =============================================================================
// Fixtures
// =============================================================================

function makeNodes(): {
  allNodesList: EventNode[];
  outlineNodeList: EventNode[];
} {
  const n1 = eventNode(testModelEvent());
  const n2 = eventNode(testToolEvent());
  const n3 = eventNode(testModelEvent());
  const n4 = eventNode(testToolEvent());
  return { allNodesList: [n1, n2, n3, n4], outlineNodeList: [n1, n3] };
}

// =============================================================================
// findNearestOutlineAbove
// =============================================================================

describe("findNearestOutlineAbove", () => {
  const { allNodesList, outlineNodeList } = makeNodes();
  const outlineIds = new Set(outlineNodeList.map((n) => n.id));
  const [n1, n2, n3, n4] = allNodesList;

  it("returns the target itself when it is an outline row", () => {
    expect(findNearestOutlineAbove(n3!.id, allNodesList, outlineIds)).toBe(n3);
  });

  it("walks backward to the nearest outline row", () => {
    expect(findNearestOutlineAbove(n2!.id, allNodesList, outlineIds)).toBe(n1);
    expect(findNearestOutlineAbove(n4!.id, allNodesList, outlineIds)).toBe(n3);
  });

  it("returns null for an unknown target", () => {
    expect(
      findNearestOutlineAbove("nope", allNodesList, outlineIds)
    ).toBeNull();
  });

  it("returns null when no outline row precedes the target", () => {
    expect(
      findNearestOutlineAbove(n1!.id, allNodesList, new Set([n3!.id]))
    ).toBeNull();
  });
});

// =============================================================================
// useOutlineScrollSync
// =============================================================================

describe("useOutlineScrollSync", () => {
  let rafQueue = new Map<number, FrameRequestCallback>();
  let nextFrameId = 0;

  beforeEach(() => {
    rafQueue = new Map();
    scrollTrackCallback = null;
    ignoreUntilScroll.mockReset();
    vi.stubGlobal(
      "requestAnimationFrame",
      (callback: FrameRequestCallback): number => {
        nextFrameId++;
        rafQueue.set(nextFrameId, callback);
        return nextFrameId;
      }
    );
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      rafQueue.delete(id);
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  const flushFrames = (count: number) => {
    for (let i = 0; i < count; i++) {
      const callbacks = [...rafQueue.values()];
      rafQueue = new Map();
      for (const callback of callbacks) callback(performance.now());
    }
  };

  function renderSync() {
    const { allNodesList, outlineNodeList } = makeNodes();
    const setSelectedOutlineId = vi.fn<(id: string) => void>();
    const scrollEl = document.createElement("div");
    document.body.append(scrollEl);
    scrollEl.scrollTop = 100;
    const scrollRef: RefObject<HTMLDivElement> = { current: scrollEl };
    const view = renderHook(
      (props: {
        linkedEventId?: string;
        rowEventId?: (eventId: string) => string;
        loaded?: boolean;
      }) =>
        useOutlineScrollSync({
          allNodesList: props.loaded === false ? [] : allNodesList,
          outlineNodeList: props.loaded === false ? [] : outlineNodeList,
          scrollRef,
          setSelectedOutlineId,
          linkedEventId: props.linkedEventId,
          rowEventId: props.rowEventId,
        }),
      { initialProps: {} }
    );
    return {
      ...view,
      allNodesList,
      outlineNodeList,
      setSelectedOutlineId,
      scrollEl,
    };
  }

  it("reflects the scrolled node as the nearest outline selection", () => {
    const { allNodesList, setSelectedOutlineId } = renderSync();
    scrollTrackCallback!(allNodesList[3]!.id);
    expect(setSelectedOutlineId).toHaveBeenCalledWith(allNodesList[2]!.id);
  });

  it("selects the clicked outline row", () => {
    const { result, allNodesList, setSelectedOutlineId } = renderSync();
    result.current.onOutlineSelect(allNodesList[2]!.id);
    expect(setSelectedOutlineId).toHaveBeenCalledWith(allNodesList[2]!.id);
  });

  it("resumes tracking after the scroll position stabilizes", () => {
    const { result, allNodesList, setSelectedOutlineId } = renderSync();

    result.current.onOutlineSelect(allNodesList[2]!.id);
    expect(setSelectedOutlineId).toHaveBeenCalledWith(allNodesList[2]!.id);
    setSelectedOutlineId.mockClear();

    // Scroll reports are suppressed while the programmatic scroll settles.
    scrollTrackCallback!(allNodesList[1]!.id);
    expect(setSelectedOutlineId).not.toHaveBeenCalled();

    // First frame records the position; ten more stable frames end suppression.
    flushFrames(12);

    scrollTrackCallback!(allNodesList[1]!.id);
    expect(setSelectedOutlineId).toHaveBeenCalledWith(allNodesList[0]!.id);
  });

  it("selects a linked event and holds it while the link's scroll settles", () => {
    const { rerender, allNodesList, setSelectedOutlineId } = renderSync();

    rerender({ linkedEventId: allNodesList[2]!.id });
    expect(setSelectedOutlineId).toHaveBeenCalledWith(allNodesList[2]!.id);
    setSelectedOutlineId.mockClear();

    scrollTrackCallback!(allNodesList[3]!.id);
    expect(setSelectedOutlineId).not.toHaveBeenCalled();

    flushFrames(12);
    scrollTrackCallback!(allNodesList[1]!.id);
    expect(setSelectedOutlineId).toHaveBeenCalledWith(allNodesList[0]!.id);
  });

  it("doesn't shorten the hold when a row is selected twice", () => {
    const { result, allNodesList, setSelectedOutlineId } = renderSync();

    // A label click: the row's click, then its ?event link.
    result.current.onOutlineSelect(allNodesList[2]!.id);
    result.current.onOutlineSelect(allNodesList[2]!.id);
    setSelectedOutlineId.mockClear();

    flushFrames(8);
    scrollTrackCallback!(allNodesList[1]!.id);
    expect(setSelectedOutlineId).not.toHaveBeenCalled();
  });

  it("has tracking ignore the landing once suppression ends", () => {
    const { result, allNodesList } = renderSync();

    result.current.onOutlineSelect(allNodesList[0]!.id);
    flushFrames(5);
    expect(ignoreUntilScroll).not.toHaveBeenCalled();

    flushFrames(7);
    expect(ignoreUntilScroll).toHaveBeenCalledOnce();
  });

  it("ends suppression when the user scrolls the transcript", () => {
    const { result, allNodesList, setSelectedOutlineId, scrollEl } =
      renderSync();

    result.current.onOutlineSelect(allNodesList[2]!.id);
    setSelectedOutlineId.mockClear();

    scrollEl.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
    scrollTrackCallback!(allNodesList[1]!.id);
    expect(setSelectedOutlineId).toHaveBeenCalledWith(allNodesList[0]!.id);
  });

  it("selects the row a linked event renders inside", () => {
    const { rerender, allNodesList, setSelectedOutlineId } = renderSync();
    const [n1, n2, n3] = allNodesList;

    rerender({
      linkedEventId: n2!.id,
      rowEventId: (id: string) => (id === n2!.id ? n3!.id : id),
    });

    expect(setSelectedOutlineId).toHaveBeenCalledWith(n3!.id);
    expect(setSelectedOutlineId).not.toHaveBeenCalledWith(n1!.id);
  });

  it("applies tracking's latest row when the user takes over", () => {
    const { result, allNodesList, setSelectedOutlineId, scrollEl } =
      renderSync();

    result.current.onOutlineSelect(allNodesList[0]!.id);
    scrollTrackCallback!(allNodesList[3]!.id);
    setSelectedOutlineId.mockClear();

    scrollEl.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
    flushFrames(1);
    expect(setSelectedOutlineId).toHaveBeenCalledWith(allNodesList[2]!.id);
  });

  it("leaves a link whose rendering row has no outline row to tracking", () => {
    const { rerender, allNodesList, setSelectedOutlineId } = renderSync();

    rerender({ linkedEventId: allNodesList[1]!.id, rowEventId: () => "gone" });

    expect(setSelectedOutlineId).not.toHaveBeenCalled();
  });

  it("selects a link once its event loads", () => {
    const { rerender, allNodesList, setSelectedOutlineId } = renderSync();
    const linkedEventId = allNodesList[2]!.id;

    rerender({ linkedEventId, loaded: false });
    expect(setSelectedOutlineId).not.toHaveBeenCalled();

    rerender({ linkedEventId });
    expect(setSelectedOutlineId).toHaveBeenCalledWith(linkedEventId);
  });

  it("leaves a link that matches no row to scroll tracking", () => {
    const { rerender, allNodesList, setSelectedOutlineId } = renderSync();

    rerender({ linkedEventId: "missing" });
    expect(setSelectedOutlineId).not.toHaveBeenCalled();

    scrollTrackCallback!(allNodesList[1]!.id);
    expect(setSelectedOutlineId).toHaveBeenCalledWith(allNodesList[0]!.id);
  });

  it("stays suppressed while the scroll position is still changing", () => {
    const { result, allNodesList, setSelectedOutlineId } = renderSync();

    result.current.onOutlineSelect(allNodesList[2]!.id);
    setSelectedOutlineId.mockClear();

    // Fewer stable frames than the threshold: still suppressed.
    flushFrames(5);
    scrollTrackCallback!(allNodesList[1]!.id);
    expect(setSelectedOutlineId).not.toHaveBeenCalled();
  });
});
