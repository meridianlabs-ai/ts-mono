// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  CurrentSelectionProvider,
  useCurrentLogFile,
} from "../app/routing/currentSelection";
import { startTestApp, stopTestApp, TestApp } from "../test/testApp";

import { MessageBand } from "./MessageBand";
import styles from "./MessageBand.module.css";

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

const open = (path: string) => {
  const router = createMemoryRouter(
    [
      {
        path: "*",
        element: (
          <CurrentSelectionProvider>
            <LogView />
          </CurrentSelectionProvider>
        ),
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

const isDismissed = () =>
  screen.getByText("Too large").classList.contains(styles.hidden);

describe("MessageBand", () => {
  it("keeps a dismissal to the log it was dismissed in", async () => {
    const go = open("/logs/a.eval");
    expect(isDismissed()).toBe(false);

    fireEvent.click(screen.getByTitle("Close"));
    expect(isDismissed()).toBe(true);

    await go("/logs");
    expect(screen.queryByText("Too large")).toBeNull();

    await go("/logs/b.eval");
    expect(isDismissed()).toBe(false);

    await go("/logs/a.eval");
    expect(isDismissed()).toBe(true);
  });
});
