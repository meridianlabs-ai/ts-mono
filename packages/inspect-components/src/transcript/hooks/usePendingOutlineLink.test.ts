// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { usePendingOutlineLink } from "./usePendingOutlineLink";

function renderLink(initial: { link?: string; hidden?: boolean }) {
  return renderHook(
    ({ link, hidden }: { link?: string; hidden?: boolean }) =>
      usePendingOutlineLink(link, hidden ?? false),
    { initialProps: initial }
  );
}

describe("usePendingOutlineLink", () => {
  it("offers a link until the outline selects it, then not on remount", () => {
    const { result, rerender } = renderLink({ link: "a" });
    expect(result.current.pendingLinkId).toBe("a");

    act(() => result.current.onLinkSelected("a"));
    rerender({ link: "a" });
    expect(result.current.pendingLinkId).toBeUndefined();
  });

  it("offers the same link again after the URL drops it", () => {
    const { result, rerender } = renderLink({ link: "a" });
    act(() => result.current.onLinkSelected("a"));

    rerender({});
    rerender({ link: "a" });
    expect(result.current.pendingLinkId).toBe("a");
  });

  it("offers a link again after one that matched no row", () => {
    const { result, rerender } = renderLink({ link: "a" });
    act(() => result.current.onLinkSelected("a"));

    rerender({ link: "missing" });
    rerender({ link: "a" });
    expect(result.current.pendingLinkId).toBe("a");
  });

  it("drops a link that arrives while the user has hidden the outline", () => {
    const { result, rerender } = renderLink({ hidden: true });

    rerender({ link: "a", hidden: true });
    rerender({ link: "a", hidden: false });
    expect(result.current.pendingLinkId).toBeUndefined();
  });
});
