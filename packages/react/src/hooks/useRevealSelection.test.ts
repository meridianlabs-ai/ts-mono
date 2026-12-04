// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useRevealSelection } from "./useRevealSelection";

const setup = (key: string | null, index: number) => {
  const reveal = vi.fn<(index: number) => void>();
  const lookups = vi.fn<(i: number) => number>((i) => i);
  const view = renderHook(
    ({ k, i }: { k: string | null; i: number }) =>
      useRevealSelection(k, () => lookups(i), reveal),
    { initialProps: { k: key, i: index } }
  );
  return { reveal, lookups, rerender: view.rerender };
};

describe("useRevealSelection", () => {
  it("reveals the selected row", () => {
    const { reveal } = setup("a", 3);
    expect(reveal).toHaveBeenCalledWith(3);
  });

  it("reveals once per selection, not when rows shift under it", () => {
    const { reveal, rerender } = setup("a", 3);
    rerender({ k: "a", i: 7 });
    expect(reveal).toHaveBeenCalledTimes(1);

    rerender({ k: "b", i: 7 });
    expect(reveal).toHaveBeenLastCalledWith(7);
    expect(reveal).toHaveBeenCalledTimes(2);
  });

  it("waits for a selected row that isn't in the list yet", () => {
    const { reveal, rerender } = setup("a", -1);
    expect(reveal).not.toHaveBeenCalled();

    rerender({ k: "a", i: 5 });
    expect(reveal).toHaveBeenCalledWith(5);
  });

  it("reveals the same key again after the selection was cleared", () => {
    const { reveal, rerender } = setup("a", 2);
    rerender({ k: null, i: -1 });
    rerender({ k: "a", i: 2 });
    expect(reveal).toHaveBeenCalledTimes(2);
  });

  it("doesn't look the row up again once the selection is revealed", () => {
    const { lookups, rerender } = setup("a", 2);
    lookups.mockClear();
    rerender({ k: "a", i: 2 });
    rerender({ k: "a", i: 9 });
    expect(lookups).not.toHaveBeenCalled();
  });
});
