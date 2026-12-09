// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  createRef,
  useCallback,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  testApprovalEvent,
  testModelEvent,
  testSentinelEvent,
  testSpanBeginEvent,
  testSpanEndEvent,
  testToolCall,
  testToolEvent,
} from "@tsmono/inspect-common/testing";
import { ComponentStateProvider } from "@tsmono/react/state";
import {
  makeReactiveStateStore,
  makeStateHooks,
  stubAnimationFrames,
} from "@tsmono/react/testing";
import type { VirtualListHandle } from "@tsmono/react/virtual";

import {
  TranscriptViewNodes,
  type TranscriptViewNodesHandle,
} from "./TranscriptViewNodes";
import { treeifyEvents } from "./transform/treeify";
import type { EventPanelCallbacks } from "./types";
import { EventNode } from "./types";

// The event-panel callbacks TranscriptViewNodes hands to each row (the stubbed
// VirtualList ignores them), captured so the wrapper tests can invoke the armed
// focus-URL builder directly.
let capturedEventCallbacks: EventPanelCallbacks | undefined;
const scrolledIndices: number[] = [];
// Replaces the stub list's scroll for a test that needs to hold it open.
let listScrollToIndex: VirtualListHandle["scrollToIndex"] | undefined;

// Stub the virtual list at its imperative boundary: the behaviors under test
// (current-turn stamping, goToTurn wiring) live entirely in
// TranscriptViewNodes. The stub renders each row as a bare div (so DOM id
// queries work) and completes every scrollToIndex immediately.
vi.mock("./TranscriptVirtualList", () => ({
  TranscriptVirtualList: ({
    listHandle,
    eventNodes,
    eventCallbacks,
  }: {
    listHandle: RefObject<VirtualListHandle | null>;
    eventNodes: EventNode[];
    eventCallbacks?: EventPanelCallbacks;
  }) => {
    listHandle.current = {
      scrollToIndex: (options) => {
        scrolledIndices.push(options.index);
        if (listScrollToIndex) return listScrollToIndex(options);
        options.onDone?.();
        return () => {};
      },
      scrollTo: () => {},
      getState: () => {},
      jumpToStart: () => {},
      jumpToEnd: () => {},
    };
    capturedEventCallbacks = eventCallbacks;
    return (
      <div>
        {eventNodes.map((n) => (
          <div key={n.id} id={n.id} />
        ))}
      </div>
    );
  },
}));

const StateWrapper = ({ children }: { children: ReactNode }) => (
  <ComponentStateProvider hooks={makeStateHooks()}>
    {children}
  </ComponentStateProvider>
);

afterEach(() => {
  cleanup();
  scrolledIndices.length = 0;
  listScrollToIndex = undefined;
});

let frames: ReturnType<typeof stubAnimationFrames>;

beforeEach(() => {
  // jsdom: keyboard nav gates on container visibility.
  Element.prototype.checkVisibility = function () {
    return true;
  };
  frames = stubAnimationFrames(vi.stubGlobal);
});

// Each frame runs in its own act so React commits between frames, as it
// does in a browser.
const flushFrames = () => {
  for (let frame = 0; frames.pendingFrames() > 0; frame++) {
    if (frame === 200) throw new Error("Animation frames never went idle");
    act(() => frames.runFrame());
  }
};

const ts = "2026-01-01T00:00:00Z";
const model = (id: string, depth = 0): EventNode =>
  new EventNode(id, testModelEvent({ uuid: id, timestamp: ts }), depth);
const agentSpan = (id: string, children: EventNode[]): EventNode => {
  const n = new EventNode(
    id,
    testSpanBeginEvent({ type: "agent", name: "sub", uuid: id, timestamp: ts }),
    0
  );
  n.children = children;
  return n;
};

const pressJ = () => {
  fireEvent.keyDown(window, { key: "j" });
};
const pressK = () => {
  fireEvent.keyDown(window, { key: "k" });
};

describe("TranscriptViewNodes current-turn stamping", () => {
  it("URL-driven navigation (marker click / lane hop parking ?event=) stamps the current turn for an immediate j", () => {
    // Four top-level model turns: m1..m4.
    const eventNodes = [model("m1"), model("m2"), model("m3"), model("m4")];
    const scrollRef = createRef<HTMLDivElement>();
    const onNavigatedToEvent = vi.fn();

    const view = (initialEventId: string | null) => (
      <div ref={scrollRef}>
        <TranscriptViewNodes
          id="test"
          eventNodes={eventNodes}
          defaultCollapsedIds={{}}
          scrollRef={scrollRef}
          initialEventId={initialEventId}
          onNavigatedToEvent={onNavigatedToEvent}
        />
      </div>
    );

    const { rerender } = render(view(null), { wrapper: StateWrapper });
    // A timeline-marker click / h/l lane hop navigates by URL: ?event=
    // changes and flows back in as initialEventId — no scrollToEvent call.
    rerender(view("m3"));

    // Rapid j before any scroll-tracker report: must step from m3's turn
    // (turn 3) to turn 4, not act from the stale pre-navigation state.
    pressJ();
    expect(onNavigatedToEvent).toHaveBeenLastCalledWith("m4");
  });

  it("scrollToEvent into a collapsed region restamps after expansion so an immediate j steps from the target's turn", () => {
    // m3 is hidden inside collapsed agent span s1; numbering is
    // collapse-independent (m1=1, m2=2, m3=3, m4=4).
    const eventNodes = [
      model("m1"),
      model("m2"),
      agentSpan("s1", [model("m3", 1)]),
      model("m4"),
    ];
    const scrollRef = createRef<HTMLDivElement>();
    const onNavigatedToEvent = vi.fn();
    const handleRef = createRef<TranscriptViewNodesHandle>();

    const Harness = () => {
      const [collapsed, setCollapsed] = useState<Record<string, boolean>>({
        s1: true,
      });
      const onExpandNodes = useCallback((ids: string[]) => {
        setCollapsed((prev) => {
          const next = { ...prev };
          for (const id of ids) next[id] = false;
          return next;
        });
      }, []);
      return (
        <div ref={scrollRef}>
          <TranscriptViewNodes
            id="test"
            ref={handleRef}
            eventNodes={eventNodes}
            defaultCollapsedIds={{}}
            scrollRef={scrollRef}
            initialEventId={null}
            collapsedTranscript={collapsed}
            onExpandNodes={onExpandNodes}
            onNavigatedToEvent={onNavigatedToEvent}
          />
        </div>
      );
    };

    render(<Harness />, { wrapper: StateWrapper });

    // Outline/search jump to the hidden m3: expands s1, then retries the
    // scroll once the flattened list includes it.
    act(() => {
      handleRef.current!.scrollToEvent("m3");
    });
    flushFrames();

    pressJ();
    expect(onNavigatedToEvent).toHaveBeenLastCalledWith("m4");
  });

  it("go-to-turn bar jump into a user-collapsed region expands it and lands on the requested turn", () => {
    // The bar advertises the collapse-INDEPENDENT range (turn 3 stays a legal
    // input while s1 is collapsed), so the jump must expand the region and
    // land on turn 3's own anchor — not silently fall back to the previous
    // visible turn.
    const eventNodes = [
      model("m1"),
      model("m2"),
      agentSpan("s1", [model("m3", 1)]),
      model("m4"),
    ];
    const scrollRef = createRef<HTMLDivElement>();
    const onNavigatedToEvent = vi.fn();

    const Harness = () => {
      const [collapsed, setCollapsed] = useState<Record<string, boolean>>({
        s1: true,
      });
      const onExpandNodes = useCallback((ids: string[]) => {
        setCollapsed((prev) => {
          const next = { ...prev };
          for (const id of ids) next[id] = false;
          return next;
        });
      }, []);
      return (
        <div ref={scrollRef}>
          <TranscriptViewNodes
            id="test"
            eventNodes={eventNodes}
            defaultCollapsedIds={{}}
            scrollRef={scrollRef}
            initialEventId={null}
            collapsedTranscript={collapsed}
            onExpandNodes={onExpandNodes}
            onNavigatedToEvent={onNavigatedToEvent}
          />
        </div>
      );
    };

    render(<Harness />, { wrapper: StateWrapper });

    fireEvent.keyDown(document, { key: "g", ctrlKey: true });
    const input = screen.getByRole<HTMLInputElement>("textbox");
    fireEvent.change(input, { target: { value: "3" } });
    fireEvent.keyDown(input, { key: "Enter" });
    flushFrames();

    // URL and jump ring mark the REQUESTED turn's anchor...
    expect(onNavigatedToEvent).toHaveBeenLastCalledWith("m3");
    expect(capturedEventCallbacks?.isJumpTarget?.("m3")).toBe(true);
    // ...and the region was actually expanded so the anchor row exists.
    expect(document.getElementById("m3")).not.toBeNull();

    // An immediate j steps from the landed turn (restamp regression guard;
    // this line alone would pass by coincidence — anchors [m1,m2,m4] step
    // m2→m4 — so it must accompany the assertions above).
    pressJ();
    expect(onNavigatedToEvent).toHaveBeenLastCalledWith("m4");
  });
});

describe("TranscriptViewNodes first-j-from-load (turn 1 is the topmost row)", () => {
  // Mock rects + scrollTop so useScrollTrack's mount-time report actually fires
  // (jsdom otherwise reports zero-height rects and never calls onTopEvent).
  const mockLayout = (
    layoutRef: { current: Record<string, { top: number; bottom: number }> },
    nowRef: { current: number }
  ) => {
    const containerRect = { top: 0, bottom: 1000 };
    const dateSpy = vi
      .spyOn(Date, "now")
      .mockImplementation(() => nowRef.current);
    const rectSpy = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: Element) {
        const r = this.id ? layoutRef.current[this.id] : containerRect;
        const { top, bottom } = r ?? { top: 0, bottom: 1000 };
        return {
          top,
          bottom,
          left: 0,
          right: 100,
          width: 100,
          height: bottom - top,
          x: 0,
          y: top,
          toJSON: () => ({}),
        };
      });
    return () => {
      dateSpy.mockRestore();
      rectSpy.mockRestore();
    };
  };

  it("ignores the mount-time top report so first j lands turn 1, then resumes after a user scroll", () => {
    const eventNodes = [model("m1"), model("m2"), model("m3"), model("m4")];
    const scrollRef = createRef<HTMLDivElement>();
    const onNavigatedToEvent = vi.fn();

    // Fresh load: turn 1 (m1) IS the topmost tracked row — no pre-turn preamble,
    // so no row maps to "above turn 1". The mount report would read index 0.
    const layoutRef: {
      current: Record<string, { top: number; bottom: number }>;
    } = {
      current: {
        m1: { top: 10, bottom: 210 },
        m2: { top: 210, bottom: 410 },
        m3: { top: 410, bottom: 610 },
        m4: { top: 610, bottom: 810 },
      },
    };
    const nowRef = { current: 1_000_000 };
    const restore = mockLayout(layoutRef, nowRef);
    try {
      render(
        <div ref={scrollRef}>
          <TranscriptViewNodes
            id="test"
            eventNodes={eventNodes}
            defaultCollapsedIds={{}}
            scrollRef={scrollRef}
            initialEventId={null}
            onNavigatedToEvent={onNavigatedToEvent}
          />
        </div>,
        { wrapper: StateWrapper }
      );

      // The mount-time report fired for m1 at scrollTop 0. Gated out, the -1
      // seed survives and the first j lands turn 1 (m1), not turn 2.
      pressJ();
      expect(onNavigatedToEvent).toHaveBeenLastCalledWith("m1");

      // The user scrolls: m3 rises to the top and scrollTop leaves 0. The
      // tracker must resume, so the next j steps from turn 3 to turn 4.
      layoutRef.current = {
        m1: { top: -390, bottom: -190 },
        m2: { top: -190, bottom: 10 },
        m3: { top: 10, bottom: 210 },
        m4: { top: 210, bottom: 410 },
      };
      Object.defineProperty(scrollRef.current!, "scrollTop", {
        value: 500,
        configurable: true,
      });
      nowRef.current += 200; // clear useScrollTrack's throttle window
      act(() => {
        scrollRef.current!.dispatchEvent(new Event("scroll"));
      });
      flushFrames();

      pressJ();
      expect(onNavigatedToEvent).toHaveBeenLastCalledWith("m4");
    } finally {
      restore();
    }
  });
});

describe("TranscriptViewNodes j-past-last arms follow (S4)", () => {
  const eventNodes = [model("m1"), model("m2"), model("m3"), model("m4")];

  const renderAt = (
    lastEventId: string,
    running: boolean,
    seedFollow?: boolean
  ) => {
    const { hooks, store } = makeReactiveStateStore();
    if (seedFollow !== undefined) store.set("test::follow", seedFollow);
    const scrollRef = createRef<HTMLDivElement>();
    const onNavigatedToEvent = vi.fn();
    render(
      <ComponentStateProvider hooks={hooks}>
        <div ref={scrollRef}>
          <TranscriptViewNodes
            id="test"
            eventNodes={eventNodes}
            defaultCollapsedIds={{}}
            scrollRef={scrollRef}
            running={running}
            // Seeds currentTurnIndexRef at this turn for an immediate j.
            initialEventId={lastEventId}
            onNavigatedToEvent={onNavigatedToEvent}
          />
        </div>
      </ComponentStateProvider>
    );
    return { store, onNavigatedToEvent };
  };

  it("j past the last turn of a running sample arms the follow store", () => {
    // Precondition mirrors "manual scroll disarmed follow": store is false.
    const { store, onNavigatedToEvent } = renderAt("m4", true, false);
    pressJ();
    expect(store.get("test::follow")).toBe(true);
    // No further navigation — it armed instead of clamping to the same turn.
    expect(onNavigatedToEvent).not.toHaveBeenCalled();
  });

  it("j before the last turn navigates and does NOT arm follow", () => {
    const { store, onNavigatedToEvent } = renderAt("m2", true, false);
    pressJ();
    expect(onNavigatedToEvent).toHaveBeenLastCalledWith("m3");
    expect(store.get("test::follow")).toBe(false);
  });

  it("j past the last turn of a NON-running sample does not arm follow", () => {
    const { store } = renderAt("m4", false);
    pressJ();
    expect(store.get("test::follow")).toBeUndefined();
  });

  it("k while live-following a running sample disarms follow (symmetric with j-arm)", () => {
    // Live-following at the tail (turn m4, follow armed): `k` steps back and
    // must disarm follow synchronously, else the next streamed event snaps the
    // view back to the tail.
    const { store, onNavigatedToEvent } = renderAt("m4", true, true);
    pressK();
    expect(store.get("test::follow")).toBe(false);
    // It still steps back a turn (from m4 to m3), not merely disarming.
    expect(onNavigatedToEvent).toHaveBeenLastCalledWith("m3");
  });

  it("k on a NON-running sample does not write the follow store", () => {
    const { store } = renderAt("m4", false);
    pressK();
    expect(store.get("test::follow")).toBeUndefined();
  });
});

describe("TranscriptViewNodes focus-entry follow arming (S3)", () => {
  const eventNodes = [model("m1"), model("m2")];

  const renderWrapper = (running: boolean, seedFollow?: boolean) => {
    const { hooks, store } = makeReactiveStateStore();
    if (seedFollow !== undefined) store.set("test::follow", seedFollow);
    const scrollRef = createRef<HTMLDivElement>();
    capturedEventCallbacks = undefined;
    render(
      <ComponentStateProvider hooks={hooks}>
        <div ref={scrollRef}>
          <TranscriptViewNodes
            id="test"
            eventNodes={eventNodes}
            defaultCollapsedIds={{}}
            scrollRef={scrollRef}
            running={running}
            getEventFocusUrl={(eventId) => `#/x?event=${eventId}`}
            onOpenEventFocus={() => {}}
          />
        </div>
      </ComponentStateProvider>
    );
    return { store };
  };

  it("carries follow=1 into focus when the transcript is explicitly following", () => {
    renderWrapper(true, true);
    const href = capturedEventCallbacks?.getEventFocusUrl?.("m1");
    expect(href).toContain("follow=1");
  });

  it("does NOT carry follow=1 when merely running but not following (reading at top)", () => {
    // The old fallback (`transcriptFollow ?? !!running`) wrongly armed here.
    renderWrapper(true, undefined);
    const href = capturedEventCallbacks?.getEventFocusUrl?.("m1");
    expect(href).not.toContain("follow=1");
  });

  it("does NOT carry follow=1 when follow is explicitly false", () => {
    renderWrapper(true, false);
    const href = capturedEventCallbacks?.getEventFocusUrl?.("m1");
    expect(href).not.toContain("follow=1");
  });
});

describe("TranscriptViewNodes `f` focus targeting (following vs current turn)", () => {
  const eventNodes = [model("m1"), model("m2"), model("m3"), model("m4")];

  const pressF = () => fireEvent.keyDown(window, { key: "f" });

  const renderFocus = (
    running: boolean,
    seedFollow: boolean | undefined,
    initialEventId: string
  ) => {
    const { hooks, store } = makeReactiveStateStore();
    if (seedFollow !== undefined) store.set("test::follow", seedFollow);
    const scrollRef = createRef<HTMLDivElement>();
    const opened: string[] = [];
    render(
      <ComponentStateProvider hooks={hooks}>
        <div ref={scrollRef}>
          <TranscriptViewNodes
            id="test"
            eventNodes={eventNodes}
            defaultCollapsedIds={{}}
            scrollRef={scrollRef}
            running={running}
            // Seeds currentTurnIndexRef at the viewport-top turn.
            initialEventId={initialEventId}
            getEventFocusUrl={(eventId) => `#/x?event=${eventId}`}
            onOpenEventFocus={(href) => opened.push(href)}
          />
        </div>
      </ComponentStateProvider>
    );
    return { opened };
  };

  it("targets the LAST turn + follow=1 when already following a running transcript", () => {
    // Viewport is on turn 1 (m1) but follow is armed: `f` follows at the newest
    // turn (m4), not the viewport-top turn.
    const { opened } = renderFocus(true, true, "m1");
    pressF();
    expect(opened).toHaveLength(1);
    expect(opened[0]).toContain("event=m4");
    expect(opened[0]).toContain("follow=1");
  });

  it("targets the current (viewport-top) turn with no follow when not following", () => {
    const { opened } = renderFocus(true, undefined, "m2");
    pressF();
    expect(opened).toHaveLength(1);
    expect(opened[0]).toContain("event=m2");
    expect(opened[0]).not.toContain("follow=1");
  });
});

describe("TranscriptViewNodes sentinel rows", () => {
  it("folds tool-stage sentinel events into their tool and keeps one row per other step", () => {
    const sentinel = (id: string, stage: "tool_call" | "model_output") =>
      new EventNode(
        id,
        testSentinelEvent({ uuid: id, stage, step_id: "call_1" }),
        0
      );
    const eventNodes = [
      model("m1"),
      sentinel("s-call", "tool_call"),
      new EventNode("t1", testToolEvent({ id: "call_1", uuid: "t1" }), 0),
      sentinel("s-out-1", "model_output"),
      sentinel("s-out-2", "model_output"),
    ];
    const ref = createRef<TranscriptViewNodesHandle>();
    const scrollRef = createRef<HTMLDivElement>();
    render(
      <div ref={scrollRef}>
        <TranscriptViewNodes
          ref={ref}
          id="test"
          eventNodes={eventNodes}
          defaultCollapsedIds={{}}
          scrollRef={scrollRef}
        />
      </div>,
      { wrapper: StateWrapper }
    );

    expect(ref.current?.getFlattenedNodes().map((n) => n.id)).toEqual([
      "m1",
      "t1",
      "s-out-1",
    ]);
  });
});

describe("TranscriptViewNodes generate-stage sentinel rows", () => {
  const sentinel = (
    id: string,
    stage: "model_input" | "model_output",
    stepId: string
  ) =>
    new EventNode(
      id,
      testSentinelEvent({ uuid: id, stage, step_id: stepId }),
      0
    );
  const flattenedIds = (eventNodes: EventNode[]) => {
    const ref = createRef<TranscriptViewNodesHandle>();
    const scrollRef = createRef<HTMLDivElement>();
    render(
      <div ref={scrollRef}>
        <TranscriptViewNodes
          ref={ref}
          id="test"
          eventNodes={eventNodes}
          defaultCollapsedIds={{}}
          scrollRef={scrollRef}
        />
      </div>,
      { wrapper: StateWrapper }
    );
    return ref.current?.getFlattenedNodes().map((n) => n.id);
  };

  it("folds the steps recorded around a model call into it", () => {
    expect(
      flattenedIds([
        sentinel("s-in", "model_input", "m1"),
        model("m1"),
        sentinel("s-out", "model_output", "m1"),
        model("m2"),
      ])
    ).toEqual(["m1", "m2"]);
  });

  it("folds a remote sentinel's steps, recorded after the model call, into it", () => {
    expect(
      flattenedIds([
        model("m1"),
        sentinel("s-in", "model_input", "m1"),
        sentinel("s-out", "model_output", "m1"),
      ])
    ).toEqual(["m1"]);
  });

  it("keeps a row for a step whose generate recorded no model call", () => {
    expect(
      flattenedIds([model("m1"), sentinel("s-in", "model_input", "m2")])
    ).toEqual(["m1", "s-in"]);
  });
});

describe("TranscriptViewNodes sentinel spans", () => {
  it("hides a sentinel span and its monitor model calls behind the tool", () => {
    const span = new EventNode(
      "sen",
      testSpanBeginEvent({ id: "sen", type: "sentinel", name: "sentinel" }),
      0
    );
    span.children = [
      new EventNode(
        "monitor",
        testModelEvent({ uuid: "monitor", role: "monitor" }),
        1
      ),
      new EventNode(
        "s-call",
        testSentinelEvent({ uuid: "s-call", step_id: "call_1" }),
        1
      ),
    ];
    const eventNodes = [
      model("m1"),
      span,
      new EventNode("t1", testToolEvent({ id: "call_1", uuid: "t1" }), 0),
    ];
    const ref = createRef<TranscriptViewNodesHandle>();
    const scrollRef = createRef<HTMLDivElement>();
    render(
      <div ref={scrollRef}>
        <TranscriptViewNodes
          ref={ref}
          id="test"
          eventNodes={eventNodes}
          defaultCollapsedIds={{}}
          scrollRef={scrollRef}
        />
      </div>,
      { wrapper: StateWrapper }
    );

    expect(ref.current?.getFlattenedNodes().map((n) => n.id)).toEqual([
      "m1",
      "t1",
    ]);
  });
});

describe("TranscriptViewNodes navigation to hidden events", () => {
  const renderEvents = (
    events: Parameters<typeof treeifyEvents>[0],
    initialEventId: string | null = null
  ) => {
    const ref = createRef<TranscriptViewNodesHandle>();
    const scrollRef = createRef<HTMLDivElement>();
    render(
      <div ref={scrollRef}>
        <TranscriptViewNodes
          ref={ref}
          id="test"
          eventNodes={treeifyEvents(events, 0)}
          defaultCollapsedIds={{}}
          initialEventId={initialEventId}
          scrollRef={scrollRef}
        />
      </div>,
      { wrapper: StateWrapper }
    );
    const rowIds = (indices: number[]) => {
      const rows = ref.current?.getFlattenedNodes() ?? [];
      return indices.map((i) => rows[i]?.id);
    };
    const scrollTargets = (eventId: string) => {
      scrolledIndices.length = 0;
      act(() => {
        ref.current?.scrollToEvent(eventId);
      });
      return rowIds(scrolledIndices);
    };
    return { ref, rowIds, scrollTargets };
  };

  // Scoping a monitor's own calls to its span is execution pairing, which
  // needs a sample that records `execution_id`: inspect records it only for a
  // run a bridge handed over under a new id, as this auto-approval elsewhere,
  // which pairs with no tool and stays hidden.
  const monitorRejectsItsOwnCall = [
    testApprovalEvent({
      uuid: "elsewhere",
      call: testToolCall({ id: "elsewhere" }),
      approver: "auto",
      execution_id: "elsewhere-run",
    }),
    testModelEvent({ uuid: "m-agent" }),
    testApprovalEvent({
      uuid: "a-agent",
      call: testToolCall({ id: "c1" }),
      approver: "human",
    }),
    testSpanBeginEvent({
      id: "monitor",
      uuid: "monitor-span",
      name: "sentinel",
      type: "sentinel",
    }),
    testModelEvent({ uuid: "m-monitor", span_id: "monitor", role: "monitor" }),
    testApprovalEvent({
      uuid: "a-monitor",
      span_id: "monitor",
      call: testToolCall({ id: "c1" }),
      decision: "reject",
      approver: "policy",
    }),
    testToolEvent({
      uuid: "t-monitor",
      span_id: "monitor",
      id: "c1",
      error: { type: "approval", message: "Rejected" },
    }),
    testSentinelEvent({
      uuid: "s-agent",
      span_id: "monitor",
      step_id: "c1",
      action: "proceed",
    }),
    testSpanEndEvent({ id: "monitor" }),
    testToolEvent({ uuid: "t-agent", id: "c1" }),
  ];

  it("lands a monitor's approval for its own hidden call on the agent's tool", () => {
    const { ref, scrollTargets } = renderEvents(monitorRejectsItsOwnCall);

    expect(ref.current?.getFlattenedNodes().map((n) => n.id)).toEqual([
      "m-agent",
      "t-agent",
    ]);
    expect(scrollTargets("a-monitor")).toEqual(["t-agent"]);
    expect(scrollTargets("t-monitor")).toEqual(["t-agent"]);
    expect(scrollTargets("a-agent")).toEqual(["t-agent"]);
  });

  it("deep-links a monitor's approval for its own hidden call to the agent's tool", () => {
    const { rowIds } = renderEvents(monitorRejectsItsOwnCall, "a-monitor");

    expect(rowIds(scrolledIndices)).toEqual(["t-agent"]);
  });

  it("lands a nested monitor's step on the outermost visible tool", () => {
    const { ref, scrollTargets } = renderEvents([
      testModelEvent({ uuid: "m-agent" }),
      testSpanBeginEvent({
        id: "outer",
        uuid: "outer-span",
        name: "sentinel",
        type: "sentinel",
      }),
      testModelEvent({ uuid: "m-monitor", span_id: "outer", role: "monitor" }),
      testSpanBeginEvent({
        id: "inner",
        uuid: "inner-span",
        name: "sentinel",
        type: "sentinel",
        parent_id: "outer",
        span_id: "outer",
      }),
      testModelEvent({ uuid: "m-inner", span_id: "inner", role: "monitor" }),
      testSentinelEvent({
        uuid: "s-monitor",
        span_id: "inner",
        step_id: "c2",
        action: "proceed",
      }),
      testSpanEndEvent({ id: "inner", span_id: "outer" }),
      testToolEvent({ uuid: "t-monitor", span_id: "outer", id: "c2" }),
      testSentinelEvent({
        uuid: "s-agent",
        span_id: "outer",
        step_id: "c1",
        action: "proceed",
      }),
      testSpanEndEvent({ id: "outer" }),
      testToolEvent({ uuid: "t-agent", id: "c1" }),
    ]);

    expect(ref.current?.getFlattenedNodes().map((n) => n.id)).toEqual([
      "m-agent",
      "t-agent",
    ]);
    expect(scrollTargets("m-inner")).toEqual(["t-agent"]);
    expect(scrollTargets("s-monitor")).toEqual(["t-agent"]);
  });
});

describe("TranscriptViewNodes scrollToEvent settling", () => {
  // m3 sits inside agent span s1, collapsed unless `expands` lets the
  // expansion through.
  const renderNodes = (expands: boolean) => {
    const eventNodes = [
      model("m1"),
      model("m2"),
      agentSpan("s1", [model("m3", 1)]),
      model("m4"),
    ];
    const scrollRef = createRef<HTMLDivElement>();
    const handleRef = createRef<TranscriptViewNodesHandle>();
    const Harness = () => {
      const [collapsed, setCollapsed] = useState<Record<string, boolean>>({
        s1: true,
      });
      const onExpandNodes = (ids: string[]) => {
        if (!expands) return;
        setCollapsed((prev) => {
          const next = { ...prev };
          for (const id of ids) next[id] = false;
          return next;
        });
      };
      return (
        <div ref={scrollRef}>
          <TranscriptViewNodes
            id="test"
            ref={handleRef}
            eventNodes={eventNodes}
            defaultCollapsedIds={{}}
            scrollRef={scrollRef}
            initialEventId={null}
            collapsedTranscript={collapsed}
            onExpandNodes={onExpandNodes}
          />
        </div>
      );
    };
    render(<Harness />, { wrapper: StateWrapper });
    return handleRef.current!;
  };

  const callbacks = () => ({ onDone: vi.fn(), onAbandon: vi.fn() });

  // A list scroll that stays in flight until cancelled, which abandons it.
  const holdListScroll = () => {
    const cancel = vi.fn();
    listScrollToIndex = ({ onAbandon }) => {
      return () => {
        cancel();
        onAbandon?.();
      };
    };
    return cancel;
  };

  it("abandons a collapsed-event scroll cancelled before its retry runs", () => {
    const handle = renderNodes(true);
    const cb = callbacks();

    let cancel = () => {};
    act(() => {
      cancel = handle.scrollToEvent("m3", cb);
    });
    cancel();
    flushFrames();

    expect(cb.onAbandon).toHaveBeenCalledOnce();
    expect(cb.onDone).not.toHaveBeenCalled();
    expect(scrolledIndices).toEqual([]);
  });

  it("reports done when the collapsed event never appears", () => {
    const handle = renderNodes(false);
    const cb = callbacks();

    act(() => {
      handle.scrollToEvent("m3", cb);
    });
    flushFrames();

    expect(cb.onDone).toHaveBeenCalledOnce();
    expect(cb.onAbandon).not.toHaveBeenCalled();
  });

  it("reports done after a direct DOM scroll to an event outside the list", () => {
    const handle = renderNodes(true);
    const cb = callbacks();

    act(() => {
      handle.scrollToEvent("not-an-event", cb);
    });

    expect(cb.onDone).toHaveBeenCalledOnce();
    expect(cb.onAbandon).not.toHaveBeenCalled();
  });

  it("passes cancel through to the list's scroll", () => {
    const listCancel = holdListScroll();
    const handle = renderNodes(true);
    const cb = callbacks();

    let cancel = () => {};
    act(() => {
      cancel = handle.scrollToEvent("m2", cb);
    });
    cancel();

    expect(listCancel).toHaveBeenCalledOnce();
    expect(cb.onAbandon).toHaveBeenCalledOnce();
    expect(cb.onDone).not.toHaveBeenCalled();
  });

  it("passes cancel through to the list's scroll after the retry starts it", () => {
    const listCancel = holdListScroll();
    const handle = renderNodes(true);
    const cb = callbacks();

    let cancel = () => {};
    act(() => {
      cancel = handle.scrollToEvent("m3", cb);
    });
    flushFrames();
    expect(scrolledIndices).not.toEqual([]);
    cancel();

    expect(listCancel).toHaveBeenCalledOnce();
    expect(cb.onAbandon).toHaveBeenCalledOnce();
    expect(cb.onDone).not.toHaveBeenCalled();
  });
});

describe("TranscriptViewNodes collapse defaults", () => {
  it("applies a default to a node the user has no recorded choice for", () => {
    // "joined-later" arrived after the user's choice, e.g. via the filter.
    const eventNodes = [
      agentSpan("expanded", [model("m1", 1)]),
      agentSpan("joined-later", [model("m2", 1)]),
    ];
    const ref = createRef<TranscriptViewNodesHandle>();
    const scrollRef = createRef<HTMLDivElement>();
    render(
      <div ref={scrollRef}>
        <TranscriptViewNodes
          ref={ref}
          id="test"
          eventNodes={eventNodes}
          defaultCollapsedIds={{ expanded: true, "joined-later": true }}
          collapsedTranscript={{ expanded: false }}
          scrollRef={scrollRef}
        />
      </div>,
      { wrapper: StateWrapper }
    );

    expect(ref.current?.getFlattenedNodes().map((n) => n.id)).toEqual([
      "expanded",
      "m1",
      "joined-later",
    ]);
    expect(capturedEventCallbacks?.getCollapsed?.("joined-later")).toBe(true);
    expect(capturedEventCallbacks?.getCollapsed?.("expanded")).toBe(false);
  });
});
