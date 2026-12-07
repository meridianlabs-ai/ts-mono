// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useOutlineCollapse } from "./useOutlineCollapse";

const defaults: Record<string, boolean> = { a: true, b: true };

describe("useOutlineCollapse", () => {
  it("applies the defaults under the user's choices", () => {
    const unchosen = renderHook(() => useOutlineCollapse(defaults, {}));
    expect(unchosen.result.current.collapsedIds).toBe(defaults);

    const chosen = renderHook(() =>
      useOutlineCollapse(defaults, { collapsed: { a: false } })
    );
    expect(chosen.result.current.collapsedIds).toEqual({ a: false, b: true });
  });

  it("reads each row's state before any choice is made", () => {
    const { result } = renderHook(() => useOutlineCollapse(defaults, {}));
    expect(result.current.getCollapsed("a")).toBe(true);
    expect(result.current.getCollapsed("missing")).toBe(false);
  });

  it("keeps the same map while its inputs don't change", () => {
    const collapsed = { a: false };
    const { result, rerender } = renderHook(() =>
      useOutlineCollapse(defaults, { collapsed })
    );
    const first = result.current.collapsedIds;
    rerender();
    expect(result.current.collapsedIds).toBe(first);
  });

  it("passes the single-row toggle through", () => {
    const onCollapse = vi.fn<(id: string, collapsed: boolean) => void>();
    const { result } = renderHook(() =>
      useOutlineCollapse(defaults, { collapsed: {}, onCollapse })
    );
    result.current.setCollapsed?.("a", true);
    expect(onCollapse).toHaveBeenCalledWith("a", true);
  });
});
