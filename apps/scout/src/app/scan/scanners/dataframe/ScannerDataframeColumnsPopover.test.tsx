// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";

import { createTestWrapperWithStore } from "../../../../test/test-utils";
import { defaultColumns } from "../types";

import { ScannerDataframeColumnsPopover } from "./ScannerDataframeColumnsPopover";

describe("ScannerDataframeColumnsPopover", () => {
  afterEach(() => {
    cleanup();
    document.body.replaceChildren();
  });

  it("focuses the preset name input when saving starts", async () => {
    const { wrapper: Wrapper, store } = createTestWrapperWithStore();
    store.getState().setDataframeShowFilterColumns(true);
    store.getState().setDataframeFilterColumns(["uuid"]);
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);

    render(
      <MemoryRouter>
        <Wrapper>
          <ScannerDataframeColumnsPopover positionEl={anchor} />
        </Wrapper>
      </MemoryRouter>
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Save current..." })
    );

    expect(document.activeElement).toBe(
      screen.getByPlaceholderText("Preset name")
    );
  });

  it("keeps None apart from Default in the link", async () => {
    const { wrapper: Wrapper, store } = createTestWrapperWithStore();
    store.getState().setDataframeShowFilterColumns(true);
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);
    const router = createMemoryRouter(
      [
        {
          path: "*",
          element: (
            <Wrapper>
              <ScannerDataframeColumnsPopover positionEl={anchor} />
            </Wrapper>
          ),
        },
      ],
      { initialEntries: ["/?cols=uuid"] }
    );
    render(<RouterProvider router={router} />);
    const cols = () =>
      new URLSearchParams(router.state.location.search).get("cols");

    expect(store.getState().dataframeFilterColumns).toEqual(["uuid"]);

    fireEvent.click(await screen.findByRole("button", { name: "None" }));
    expect(cols()).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Default" }));
    expect(cols()).toBeNull();

    await act(() => router.navigate("/?cols="));
    expect(store.getState().dataframeFilterColumns).toEqual([]);
  });

  it("drops a link's cols that spell out the default columns", () => {
    const { wrapper: Wrapper } = createTestWrapperWithStore();
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);
    const router = createMemoryRouter(
      [
        {
          path: "*",
          element: (
            <Wrapper>
              <ScannerDataframeColumnsPopover positionEl={anchor} />
            </Wrapper>
          ),
        },
      ],
      { initialEntries: [`/?cols=${[...defaultColumns].reverse().join(",")}`] }
    );
    render(<RouterProvider router={router} />);

    expect(
      new URLSearchParams(router.state.location.search).get("cols")
    ).toBeNull();
  });
});
