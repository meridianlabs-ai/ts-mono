// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { App } from "./App";
import { fakeApi, withProviders } from "./test/providers";

it("shows the header", () => {
  render(<App />, { wrapper: withProviders(fakeApi()) });
  const header = screen.getByRole("banner");
  expect(header.textContent).toContain("Sentinel");
  expect(header.textContent).toContain("Health");
});
