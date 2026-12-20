// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiServer } from "../../api/api-server";
import { App } from "../../App";
import { STATUS } from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { server } from "../../test/setup-msw";
import type { UiStatus } from "../../types/api-types";
import { routes } from "../routes";
import { STATUS_REFETCH_MS } from "../server/queries";

const STARTED = Date.parse(STATUS.started);

const answer = (...bodies: (UiStatus | "down")[]) => {
  let calls = 0;
  server.use(
    http.get("*/api/status", () => {
      const body = bodies[Math.min(calls++, bodies.length - 1)];
      return body === "down" || body === undefined
        ? HttpResponse.error()
        : HttpResponse.json<UiStatus>(body);
    })
  );
  return () => calls;
};

const renderApp = (path = "/") => {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  return router;
};

const header = () => screen.getByRole("banner");
const footer = () => screen.getByRole("contentinfo");

const nextPoll = () =>
  act(() => vi.advanceTimersByTimeAsync(STATUS_REFETCH_MS));

afterEach(() => {
  vi.useRealTimers();
});

describe("header", () => {
  it("shows Serving, the uptime, the host and the listen address", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(STARTED + ((3 * 24 + 4) * 60 + 5) * 60_000);
    answer(STATUS);
    renderApp();
    expect(await within(header()).findByText("Serving")).toBeTruthy();
    expect(within(header()).getByText("Up 3d 4h")).toBeTruthy();
    expect(
      within(header()).getByText("sentinel-1 · 127.0.0.1:8900")
    ).toBeTruthy();
  });

  it("shows Out of service when the server is not serving", async () => {
    answer({ ...STATUS, serving: false });
    renderApp();
    expect(await within(header()).findByText("Out of service")).toBeTruthy();
    expect(within(header()).queryByText("Serving")).toBeNull();
  });

  it("opens on Overview and moves between the tabs", async () => {
    answer(STATUS);
    const router = renderApp("/");
    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(await screen.findByText(/Overview page is not built/)).toBeTruthy();
    expect(
      nav.getByRole("link", { name: "Overview" }).getAttribute("aria-current")
    ).toBe("page");

    fireEvent.click(nav.getByRole("link", { name: "Configuration" }));
    expect(
      await screen.findByText(/Configuration page is not built/)
    ).toBeTruthy();
    expect(router.state.location.pathname).toBe("/configuration");
    expect(
      nav.getByRole("link", { name: "Overview" }).getAttribute("aria-current")
    ).toBeNull();
  });

  it("sends an unknown path to Overview", async () => {
    answer(STATUS);
    const router = renderApp("/nope/at/all");
    expect(await screen.findByText(/Overview page is not built/)).toBeTruthy();
    expect(router.state.location.pathname).toBe("/overview");
  });
});

describe("notice band", () => {
  const NOTICE = "TLS certificate expires in 23 days, on Jan 9 2027";

  it.each(["/overview", "/configuration"])(
    "shows the notice on %s",
    async (path) => {
      answer({ ...STATUS, notice: NOTICE });
      renderApp(path);
      expect(await screen.findByText(NOTICE)).toBeTruthy();
    }
  );

  it("shows no band when there is no notice", async () => {
    answer(STATUS);
    renderApp();
    await within(header()).findByText("Serving");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("stays dismissed until the notice changes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const changed = "TLS certificate expires in 22 days, on Jan 9 2027";
    answer(
      { ...STATUS, notice: NOTICE },
      { ...STATUS, notice: NOTICE },
      { ...STATUS, notice: changed }
    );
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(NOTICE)).toBeNull();

    await nextPoll();
    expect(screen.queryByText(NOTICE)).toBeNull();

    await nextPoll();
    expect(await screen.findByText(changed)).toBeTruthy();
  });
});

describe("footer", () => {
  it("counts up from the last update", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answer(STATUS);
    renderApp();
    await within(header()).findByText("Serving");
    fireEvent.click(within(footer()).getByRole("button", { name: "Paused" }));
    expect(within(footer()).getByText(/^Updated 0s ago$/)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    // The clock ticks once a second, so the age shown can lag by up to 1s.
    expect(within(footer()).getByText(/^Updated (9|10)s ago$/)).toBeTruthy();
  });

  it("stops fetching while Paused and starts again on Live", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = answer(STATUS);
    renderApp();
    await within(header()).findByText("Serving");
    await nextPoll();
    const live = calls();
    expect(live).toBeGreaterThan(1);

    fireEvent.click(within(footer()).getByRole("button", { name: "Paused" }));
    await nextPoll();
    await nextPoll();
    expect(calls()).toBe(live);

    fireEvent.click(within(footer()).getByRole("button", { name: "Live" }));
    await nextPoll();
    expect(calls()).toBeGreaterThan(live);
  });
});

describe("when the server can't be reached", () => {
  it("keeps the last status and says so, until a fetch succeeds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answer(STATUS, "down", STATUS);
    renderApp();
    await within(header()).findByText("Serving");
    expect(within(footer()).queryByText("Server unreachable")).toBeNull();

    await nextPoll();
    expect(
      await within(footer()).findByText("Server unreachable")
    ).toBeTruthy();
    expect(within(header()).getByText("Serving")).toBeTruthy();
    expect(within(footer()).getByText(/^Updated \d+s ago$/)).toBeTruthy();

    await nextPoll();
    await vi.waitFor(() =>
      expect(within(footer()).queryByText("Server unreachable")).toBeNull()
    );
  });

  it("shows no server details when it has never answered", async () => {
    answer("down");
    renderApp();
    expect(
      await within(footer()).findByText("Server unreachable")
    ).toBeTruthy();
    expect(within(header()).queryByText("Serving")).toBeNull();
    expect(within(header()).queryByText(/^Up /)).toBeNull();
    expect(within(footer()).queryByText(/Updated/)).toBeNull();
  });
});
