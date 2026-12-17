// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  CurrentSelectionProvider,
  useCurrentLogFile,
} from "../app/routing/currentSelection";
import { startTestApp, stopTestApp, TestApp } from "../test/testApp";

import { MessageBand } from "./MessageBand";

beforeEach(() => {
  startTestApp({ logDir: "file:///logs" });
});
afterEach(async () => {
  cleanup();
  await stopTestApp();
});

// The band lives in the log view, so it unmounts on the log list.
function LogView() {
  const logFile = useCurrentLogFile();
  return logFile ? (
    <MessageBand id="too-large" message="Too large" type="warning" />
  ) : null;
}

const open = (path: string, element: ReactNode = <LogView />) => {
  const router = createMemoryRouter(
    [
      {
        path: "*",
        element: <CurrentSelectionProvider>{element}</CurrentSelectionProvider>,
      },
    ],
    { initialEntries: [path] }
  );
  render(
    <TestApp>
      <RouterProvider router={router} />
    </TestApp>
  );
  const go = (to: string) => act(() => router.navigate(to));
  return go;
};

const isShown = () => screen.queryByText("Too large") !== null;

describe("MessageBand", () => {
  it("has no close button when it is not dismissible", () => {
    open(
      "/logs/a.eval",
      <MessageBand
        id="fixed"
        message="Fixed"
        type="error"
        dismissible={false}
      />
    );
    expect(screen.queryByText("Fixed")).not.toBeNull();
    expect(screen.queryByTitle("Close")).toBeNull();
  });

  it("offers the whole of a truncated message as a tooltip", () => {
    open(
      "/logs/a.eval",
      <MessageBand id="long" message="A long message" type="error" truncate />
    );
    expect(screen.getByText("A long message").title).toBe("A long message");
  });

  it("keeps a dismissal to the log it was dismissed in", async () => {
    const go = open("/logs/a.eval");
    expect(isShown()).toBe(true);

    fireEvent.click(screen.getByTitle("Close"));
    expect(isShown()).toBe(false);

    // The log list unmounts the band; log b mounts a new one.
    await go("/logs");
    await go("/logs/b.eval");
    expect(isShown()).toBe(true);

    await go("/logs/a.eval");
    expect(isShown()).toBe(false);
  });
});
