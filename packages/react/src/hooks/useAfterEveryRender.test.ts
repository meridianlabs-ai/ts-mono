// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useAfterEveryRender } from "./useAfterEveryRender";

describe("useAfterEveryRender", () => {
  it("calls the callback after the first render and after each one that follows", () => {
    const callback = vi.fn();
    const { rerender } = renderHook(() => useAfterEveryRender(callback));
    expect(callback).toHaveBeenCalledTimes(1);

    rerender();
    rerender();
    expect(callback).toHaveBeenCalledTimes(3);
  });

  it("ignores what the callback returns", () => {
    const seen = new Set<number>();
    const { rerender, unmount } = renderHook(() =>
      useAfterEveryRender(() => seen.add(seen.size))
    );

    rerender();
    unmount();
    expect(seen.size).toBe(2);
  });

  it("calls the callback of the render that just committed", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(({ fn }) => useAfterEveryRender(fn), {
      initialProps: { fn: first },
    });

    rerender({ fn: second });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
