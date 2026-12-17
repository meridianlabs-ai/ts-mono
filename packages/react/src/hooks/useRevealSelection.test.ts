// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useRevealSelection } from "./useRevealSelection";

const setup = (key: string | null, rows: string[]) => {
  const reveal = vi.fn<(index: number) => void>();
  const keyOf = vi.fn((row: string) => row);
  const view = renderHook(
    ({ k, r }: { k: string | null; r: string[] }) =>
      useRevealSelection(k, r, keyOf, reveal),
    { initialProps: { k: key, r: rows } }
  );
  return { reveal, keyOf, rerender: view.rerender };
};

describe("useRevealSelection", () => {
  it("reveals the selected row", () => {
    const { reveal } = setup("c", ["a", "b", "c"]);
    expect(reveal).toHaveBeenCalledWith(2);
  });

  it("reveals once per selection, not when rows shift under it", () => {
    const { reveal, rerender } = setup("c", ["a", "b", "c"]);
    rerender({ k: "c", r: ["c", "a", "b"] });
    expect(reveal).toHaveBeenCalledTimes(1);

    rerender({ k: "b", r: ["c", "a", "b"] });
    expect(reveal).toHaveBeenLastCalledWith(2);
    expect(reveal).toHaveBeenCalledTimes(2);
  });

  it("waits for a selected row that isn't in the list yet", () => {
    const { reveal, rerender } = setup("c", ["a", "b"]);
    expect(reveal).not.toHaveBeenCalled();

    rerender({ k: "c", r: ["a", "b", "c"] });
    expect(reveal).toHaveBeenCalledWith(2);
  });

  it("reveals the same key again after the selection was cleared", () => {
    const rows = ["a", "b"];
    const { reveal, rerender } = setup("b", rows);
    rerender({ k: null, r: rows });
    rerender({ k: "b", r: rows });
    expect(reveal).toHaveBeenCalledTimes(2);
  });

  it("reveals a row again after a selection that never loaded", () => {
    const rows = ["a", "b"];
    const { reveal, rerender } = setup("b", rows);
    rerender({ k: "z", r: rows });
    rerender({ k: "b", r: rows });
    expect(reveal).toHaveBeenCalledTimes(2);
  });

  it("looks a missing row up again only when the rows change", () => {
    const rows = ["a", "b"];
    const { keyOf, rerender } = setup("z", rows);
    keyOf.mockClear();
    rerender({ k: "z", r: rows });
    expect(keyOf).not.toHaveBeenCalled();

    rerender({ k: "z", r: ["a", "b", "c"] });
    expect(keyOf).toHaveBeenCalled();
  });

  it("reveals again after StrictMode's simulated remount", () => {
    // The remount cancels a list's in-flight scroll, so the reveal must rerun.
    const reveal = vi.fn<(index: number) => void>();
    renderHook(() => useRevealSelection("b", ["a", "b"], (r) => r, reveal), {
      reactStrictMode: true,
    });
    expect(reveal).toHaveBeenCalledTimes(2);
  });

  it("doesn't look the row up again once the selection is revealed", () => {
    const { keyOf, rerender } = setup("b", ["a", "b"]);
    keyOf.mockClear();
    rerender({ k: "b", r: ["b", "a"] });
    expect(keyOf).not.toHaveBeenCalled();
  });
});
