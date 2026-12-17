// @vitest-environment jsdom
// jsdom: the hook mounts window key listeners via
// useTranscriptKeyboardNavigation.
import { renderHook } from "@testing-library/react";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  testApprovalEvent,
  testModelEvent,
  testSentinelEvent,
  testSpanBeginEvent,
  testToolCall,
  testToolEvent,
} from "@tsmono/inspect-common/testing";

import { EventNode } from "../types";

import { useFocusTurnNavigation } from "./useFocusTurnNavigation";

const model = (id: string): EventNode => new EventNode(id, testModelEvent(), 0);

const turns = (n: number): EventNode[] =>
  Array.from({ length: n }, (_, i) => model(`m${i + 1}`));

describe("useFocusTurnNavigation — follow latest (running samples)", () => {
  const mount = (
    nodes: EventNode[],
    eventId: string,
    opts: { running?: boolean; following?: boolean }
  ) => {
    const setParam = vi.fn();
    const view = renderHook(
      ({ nodes, opts }) =>
        useFocusTurnNavigation(
          nodes,
          eventId,
          "Summary",
          setParam,
          null,
          undefined,
          opts
        ),
      { initialProps: { nodes, opts } }
    );
    return { setParam, ...view };
  };

  it("j at the last turn of a RUNNING sample arms follow", () => {
    const { setParam, result } = mount(turns(3), "m3", { running: true });
    act(() => result.current.onNext());
    expect(setParam).toHaveBeenCalledWith({ follow: "1" });
  });

  it("j at the last turn of a settled sample stays a no-op", () => {
    const { setParam, result } = mount(turns(3), "m3", { running: false });
    act(() => result.current.onNext());
    expect(setParam).not.toHaveBeenCalled();
  });

  it("auto-advances to newly arrived turns while following", () => {
    const { setParam, rerender } = mount(turns(3), "m3", {
      running: true,
      following: true,
    });
    rerender({ nodes: turns(4), opts: { running: true, following: true } });
    expect(setParam).toHaveBeenCalledWith({ event: "m4" });
  });

  it("does not auto-advance when not following", () => {
    const { setParam, rerender } = mount(turns(3), "m3", { running: true });
    rerender({ nodes: turns(4), opts: { running: true } });
    expect(setParam).not.toHaveBeenCalledWith({ event: "m4" });
  });

  it("k and go-to-turn disarm follow", () => {
    const { setParam, result } = mount(turns(3), "m3", {
      running: true,
      following: true,
    });
    act(() => result.current.onPrev());
    // Disarm and advance are ONE write — consecutive router writes don't
    // compose, a split pair would resurrect follow=1.
    expect(setParam).toHaveBeenCalledWith({ event: "m2", follow: null });
    setParam.mockClear();
    act(() => result.current.goToTurn(1));
    expect(setParam).toHaveBeenCalledWith({ event: "m1", follow: null });
  });

  it("k disarms even on a single-turn sample (no earlier turn to land on)", () => {
    const { setParam, result } = mount(turns(1), "m1", {
      running: true,
      following: true,
    });
    act(() => result.current.onPrev());
    expect(setParam).toHaveBeenCalledWith({ follow: null });
  });

  it("k right after j still disarms, even before `following` round-trips through the URL", () => {
    // On a single-turn lane, j at the (only, last) turn arms follow. `k`
    // pressed immediately after — before the app re-renders with the new
    // `following=true` from the URL — must still disarm: stepTurn's
    // `following` closure is stale (still false) for this second call, so
    // the k-disarm branch (gated on `following`) doesn't fire, and it falls
    // through to a silent no-op instead, leaving follow armed against the
    // user's own next keypress.
    const { setParam, result } = mount(turns(1), "m1", {
      running: true,
      following: false,
    });
    act(() => {
      result.current.onNext();
      result.current.onPrev();
    });
    expect(setParam).toHaveBeenLastCalledWith({ follow: null });
  });

  it("parks on the FINAL turn when the sample settles while following", () => {
    // The last turn batch and running=false arrive in the same update — the
    // advance must not be gated on running, or follow stops one turn short
    // right at an error/success ending.
    const { setParam, rerender } = mount(turns(3), "m3", {
      running: true,
      following: true,
    });
    rerender({ nodes: turns(5), opts: { running: false, following: true } });
    expect(setParam).toHaveBeenCalledWith({ event: "m5" });
  });

  it("reports followingLatest only while running", () => {
    const running = mount(turns(3), "m3", { running: true, following: true });
    expect(running.result.current.followingLatest).toBe(true);
    const settled = mount(turns(3), "m3", { running: false, following: true });
    expect(settled.result.current.followingLatest).toBe(false);
  });
});

describe("useFocusTurnNavigation — a generate's sentinel steps", () => {
  const generate = (id: string): EventNode =>
    new EventNode(id, testModelEvent({ uuid: id }), 0);
  const inputStep = (id: string, generateId: string): EventNode =>
    new EventNode(
      id,
      testSentinelEvent({ stage: "model_input", step_id: generateId }),
      0
    );

  it("shows an input step recorded before its model call in that call's turn", () => {
    const nodes = [generate("m1"), inputStep("s-in", "m2"), generate("m2")];
    const first = renderHook(() =>
      useFocusTurnNavigation(nodes, "m1", "Summary", vi.fn(), null)
    );
    expect(first.result.current.slice.map((n) => n.id)).toEqual(["m1"]);
    const second = renderHook(() =>
      useFocusTurnNavigation(nodes, "m2", "Summary", vi.fn(), null)
    );
    expect(second.result.current.slice.map((n) => n.id)).toEqual(["m2"]);
    expect(second.result.current.checks.modelSentinels?.has("m2")).toBe(true);
  });

  it.each([
    ["after an earlier turn", [generate("m1")]],
    ["before the first turn", []],
  ])("focuses the turn that shows a step linked to by id, %s", (_, earlier) => {
    const nodes = [...earlier, inputStep("s-in", "m2"), generate("m2")];
    const { result } = renderHook(() =>
      useFocusTurnNavigation(nodes, "s-in", "Summary", vi.fn(), null)
    );
    expect(result.current.resolvedEventId).toBe("m2");
    expect(result.current.slice.map((n) => n.id)).toEqual(["m2"]);
  });
});

describe("useFocusTurnNavigation — tool checks", () => {
  it("pairs approvals and keeps a span-hosted sentinel step in the slice", () => {
    const span = new EventNode(
      "sen",
      testSpanBeginEvent({ id: "sen", type: "sentinel", name: "sentinel" }),
      0
    );
    // A before-call step whose call was cancelled before its ToolEvent was recorded.
    span.children = [
      new EventNode("report", testSentinelEvent({ step_id: "cancelled" }), 1),
    ];
    const nodes = [
      model("m1"),
      new EventNode(
        "a1",
        testApprovalEvent({
          call: testToolCall({ id: "c1" }),
          approver: "human",
          decision: "approve",
        }),
        0
      ),
      new EventNode("t1", testToolEvent({ id: "c1" }), 0),
      span,
      model("m2"),
    ];
    const { result } = renderHook(() =>
      useFocusTurnNavigation(nodes, "m1", "Summary", vi.fn(), null)
    );
    expect(result.current.slice.map((n) => n.id)).toEqual(["m1", "t1", "sen"]);
    expect(result.current.checks.toolApprovals?.get("t1")).toHaveLength(1);
    expect(result.current.checks.standaloneSentinels?.has("sen")).toBe(true);
  });
});
