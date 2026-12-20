// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { STATUS } from "../../test/fixtures";

import { StatusCard } from "./StatusCard";

it("shows a loading state before the first answer", () => {
  render(<StatusCard status={undefined} error={null} />);
  expect(screen.getByRole("progressbar")).toBeTruthy();
  expect(screen.queryByText("Serving")).toBeNull();
});

it("shows Serving, the host and the listen address", () => {
  render(<StatusCard status={STATUS} error={null} />);
  expect(screen.getByText("Serving")).toBeTruthy();
  expect(screen.getByText("sentinel-1")).toBeTruthy();
  expect(screen.getByText("127.0.0.1:8900")).toBeTruthy();
});

it("shows Out of service when the server is not serving", () => {
  render(<StatusCard status={{ ...STATUS, serving: false }} error={null} />);
  expect(screen.getByText("Out of service")).toBeTruthy();
  expect(screen.queryByText("Serving")).toBeNull();
});

it("keeps the last status and says the server could not be reached", () => {
  render(<StatusCard status={STATUS} error={new Error("x")} />);
  expect(screen.getByText("Serving")).toBeTruthy();
  expect(screen.getByText(/could not be reached/)).toBeTruthy();
});

it("shows the error alone when there is no status yet", () => {
  render(<StatusCard status={undefined} error={new Error("boom")} />);
  expect(screen.getByTestId("error-panel").textContent).toContain("boom");
  expect(screen.queryByText("Serving")).toBeNull();
});

it("does not show a stack trace in the error panel", () => {
  const error = new Error("boom");
  error.stack = "Error: boom\n    at secretFrame (internal.ts:1:1)";
  render(<StatusCard status={undefined} error={error} />);
  const text = screen.getByTestId("error-panel").textContent;
  expect(text).toContain("boom");
  expect(text).not.toContain("secretFrame");
});

it("keeps the card header while loading and on error", () => {
  const { unmount } = render(<StatusCard status={undefined} error={null} />);
  expect(screen.getByText("Status")).toBeTruthy();
  unmount();
  render(<StatusCard status={undefined} error={new Error("boom")} />);
  expect(screen.getByText("Status")).toBeTruthy();
});
