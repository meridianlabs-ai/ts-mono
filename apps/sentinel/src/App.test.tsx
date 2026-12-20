// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { App } from "./App";

it("shows the header", () => {
  render(<App />);
  const header = screen.getByRole("banner");
  expect(header.textContent).toContain("Sentinel");
  expect(header.textContent).toContain("Health");
});
