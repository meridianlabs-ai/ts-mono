// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiServer } from "../../api/api-server";
import { App } from "../../App";
import {
  calls as callsAnswer,
  CONFIGURATION,
  DECISIONS,
  ENDPOINTS,
  IN_FLIGHT,
  MODEL_ROLES,
  MONITORS,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { StatusResponse } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

import styles from "./Shell.module.css";

type Answer = StatusResponse | "down" | "hang" | "500" | "malformed";

const STARTED = Date.parse(STATUS.started);
const NOTICE = "TLS certificate expires in 23 days, on Jan 9 2027";

// Answers each request with the next entry, repeating the last. "down" fails
// as the network does, "500" and "malformed" answer wrongly, and "hang" never
// answers, to hold a request in flight.
const answer = (...answers: Answer[]) => {
  let calls = 0;
  server.use(
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/in-flight", () => HttpResponse.json(IN_FLIGHT)),
    http.get("*/api/calls", () => HttpResponse.json(callsAnswer())),
    http.get("*/api/decisions", () => HttpResponse.json(DECISIONS)),
    http.get("*/api/monitors", () => HttpResponse.json(MONITORS)),
    http.get("*/api/model-roles", () => HttpResponse.json(MODEL_ROLES)),
    http.get("*/api/endpoints", () => HttpResponse.json(ENDPOINTS)),
    http.get("*/api/status", () => {
      const next = answers[Math.min(calls++, answers.length - 1)];
      if (next === "hang") return new Promise<never>(() => undefined);
      if (next === "500") return new HttpResponse(null, { status: 500 });
      if (next === "malformed") {
        return new HttpResponse("{not json", {
          headers: { "Content-Type": "application/json" },
        });
      }
      return next === "down" || next === undefined
        ? HttpResponse.error()
        : HttpResponse.json<StatusResponse>(next);
    })
  );
  return () => calls;
};

const nextPoll = () => advance(POLL_MS);

const renderApp = async (path = "/") => {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
  return router;
};

const overview = () => screen.getByRole("region", { name: "Calls in flight" });
const header = () => screen.getByRole("banner");
const footer = () => screen.getByRole("contentinfo");
const refresh = () =>
  within(within(footer()).getByRole("group", { name: "Refresh" }));
const unreachable = () => within(footer()).queryByText("Server unreachable");
const updateFailed = () => within(footer()).queryByText("Update failed");

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ImmediateResizeObserver);
  vi.useFakeTimers();
  vi.setSystemTime(STARTED + ((3 * 24 + 4) * 60 + 5) * 60_000);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("header", () => {
  it("shows Serving, the uptime, the host and the listen address", async () => {
    answer(STATUS);
    await renderApp();
    expect(within(header()).getByText("Serving")).toBeTruthy();
    expect(within(header()).getByText("Up 3d 4h")).toBeTruthy();
    expect(
      within(header()).getByText("sentinel-1 · 127.0.0.1:8900")
    ).toBeTruthy();
  });

  it("shows Out of service when the server is not serving", async () => {
    answer({ ...STATUS, serving: false });
    await renderApp();
    expect(within(header()).getByText("Out of service")).toBeTruthy();
    expect(within(header()).queryByText("Serving")).toBeNull();
  });

  it("shows no uptime when the start time does not parse", async () => {
    answer({ ...STATUS, started: "not a time" });
    await renderApp();
    expect(within(header()).getByText("Serving")).toBeTruthy();
    expect(within(header()).queryByText(/^Up /)).toBeNull();
  });

  it("opens on Overview and moves between the tabs", async () => {
    answer(STATUS);
    const router = await renderApp("/");
    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(overview()).toBeTruthy();
    expect(nav.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Overview",
      "Sessions",
      "Calls",
      "Decisions",
      "Configuration",
    ]);
    expect(
      nav.getByRole("link", { name: "Overview" }).getAttribute("aria-current")
    ).toBe("page");

    fireEvent.click(nav.getByRole("link", { name: "Configuration" }));
    await settle();
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/configuration");
    expect(
      nav.getByRole("link", { name: "Overview" }).getAttribute("aria-current")
    ).toBeNull();
  });

  it.each(["/nope/at/all", "/samples", "/tasks"])(
    "sends %s, which is no page, to Overview",
    async (path) => {
      answer(STATUS);
      const router = await renderApp(path);
      expect(overview()).toBeTruthy();
      expect(router.state.location.pathname).toBe("/overview");
    }
  );

  it("sends an unknown path under a tab to Overview", async () => {
    answer(STATUS);
    const router = await renderApp("/sessions/3/more");
    expect(overview()).toBeTruthy();
    expect(router.state.location.pathname).toBe("/overview");
  });
});

describe("page layout", () => {
  const stubLists = () =>
    server.use(
      http.get("*/api/calls/recent", () => HttpResponse.error()),
      http.get("*/api/sessions", () => HttpResponse.error()),
      http.get("*/api/session", () => HttpResponse.error()),
      http.get("*/api/decisions/recent", () => HttpResponse.error())
    );

  it.each(["/sessions", "/sessions/3", "/calls", "/decisions"])(
    "lets the list on %s reach the edges of the window",
    async (path) => {
      answer(STATUS);
      stubLists();
      await renderApp(path);
      expect(screen.getByRole("main").classList.contains(styles.fill)).toBe(
        true
      );
    }
  );

  it.each(["/overview", "/configuration"])(
    "keeps the margins around %s",
    async (path) => {
      answer(STATUS);
      await renderApp(path);
      expect(screen.getByRole("main").classList.contains(styles.fill)).toBe(
        false
      );
    }
  );
});

describe("arriving at a page", () => {
  const stubLists = () =>
    server.use(
      http.get("*/api/calls/recent", () => HttpResponse.error()),
      http.get("*/api/sessions", () => HttpResponse.error()),
      http.get("*/api/decisions/recent", () => HttpResponse.error())
    );

  it.each(["/", "/sessions"])(
    "leaves the focus alone on the first page shown, opened at %s",
    async (path) => {
      answer(STATUS);
      stubLists();
      await renderApp(path);

      expect(document.activeElement).toBe(document.body);
    }
  );

  it("moves the focus to the page, named for a screen reader, on going from one page to another", async () => {
    answer(STATUS);
    stubLists();
    const router = await renderApp("/sessions");

    await router.navigate("/calls");
    await settle();

    const main = screen.getByRole("main", { name: "Calls" });
    expect(document.activeElement).toBe(main);
  });
});

describe("notice band", () => {
  it.each(["/overview", "/configuration"])(
    "shows the notice on %s",
    async (path) => {
      answer({ ...STATUS, notice: NOTICE });
      await renderApp(path);
      expect(screen.getByText(NOTICE)).toBeTruthy();
    }
  );

  it("shows no band when there is no notice", async () => {
    answer(STATUS);
    await renderApp();
    expect(within(header()).getByText("Serving")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Dismiss notice" })).toBeNull();
  });

  it("announces a notice that arrives with a later poll, from a live region there before it", async () => {
    answer(STATUS, { ...STATUS, notice: NOTICE });
    await renderApp();
    const region = screen.getByRole("status", { name: "Notice" });
    expect(region.textContent).toBe("");

    await nextPoll();
    expect(screen.getByRole("status", { name: "Notice" })).toBe(region);
    expect(within(region).getByText(NOTICE)).toBeTruthy();
  });

  it("stays dismissed until the notice changes", async () => {
    const changed = "TLS certificate expires in 22 days, on Jan 9 2027";
    answer(
      { ...STATUS, notice: NOTICE },
      { ...STATUS, notice: NOTICE },
      { ...STATUS, notice: changed }
    );
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notice" }));
    expect(screen.queryByText(NOTICE)).toBeNull();

    await nextPoll();
    expect(screen.queryByText(NOTICE)).toBeNull();

    await nextPoll();
    expect(screen.getByText(changed)).toBeTruthy();
  });
});

describe("footer", () => {
  it("counts up from the last update", async () => {
    answer(STATUS);
    await renderApp();
    expect(within(footer()).getByText("Updated 0s ago")).toBeTruthy();
    fireEvent.click(refresh().getByRole("button", { name: "Paused" }));
    await advance(10_000);
    expect(within(footer()).getByText("Updated 10s ago")).toBeTruthy();
  });

  it("stops fetching while Paused, keeping the last status on screen", async () => {
    const calls = answer(STATUS, { ...STATUS, serving: false });
    await renderApp();
    fireEvent.click(refresh().getByRole("button", { name: "Paused" }));
    await nextPoll();
    await nextPoll();
    expect(calls()).toBe(1);
    expect(within(header()).getByText("Serving")).toBeTruthy();
  });

  it("fetches at once on returning to Live", async () => {
    const calls = answer(STATUS, { ...STATUS, serving: false });
    await renderApp();
    fireEvent.click(refresh().getByRole("button", { name: "Paused" }));
    await nextPoll();
    fireEvent.click(refresh().getByRole("button", { name: "Live" }));
    await settle();
    expect(calls()).toBe(2);
    expect(within(header()).getByText("Out of service")).toBeTruthy();
  });

  it.each([
    ["focus", () => window.dispatchEvent(new Event("visibilitychange"))],
    [
      "reconnect",
      () => {
        window.dispatchEvent(new Event("offline"));
        window.dispatchEvent(new Event("online"));
      },
    ],
  ])("refetches on %s in Live but not in Paused", async (_, fire) => {
    const calls = answer(STATUS);
    await renderApp();
    expect(calls()).toBe(1);

    act(fire);
    await settle();
    expect(calls()).toBe(2);

    fireEvent.click(refresh().getByRole("button", { name: "Paused" }));
    act(fire);
    await settle();
    expect(calls()).toBe(2);
  });
});

describe("when the server can't be reached", () => {
  it("keeps the last status and says so, until a fetch succeeds", async () => {
    answer(STATUS, "down", STATUS);
    await renderApp();
    expect(unreachable()).toBeNull();

    await nextPoll();
    expect(unreachable()).toBeTruthy();
    expect(within(header()).getByText("Serving")).toBeTruthy();
    expect(within(footer()).getByText("Updated 5s ago")).toBeTruthy();

    await nextPoll();
    expect(unreachable()).toBeNull();
  });

  it("announces it politely, from a live region there before it", async () => {
    answer(STATUS, "down");
    await renderApp();
    const region = within(footer()).getByRole("status");
    expect(region.getAttribute("aria-live")).not.toBe("assertive");
    expect(region.textContent).toBe("");

    await nextPoll();
    expect(within(footer()).getByRole("status")).toBe(region);
    expect(region.textContent).toBe("Server unreachable");
  });

  it("shows no server details when it has never answered", async () => {
    answer("down");
    await renderApp();
    expect(unreachable()).toBeTruthy();
    expect(within(header()).queryByText("Serving")).toBeNull();
    expect(within(header()).queryByText(/^Up /)).toBeNull();
    expect(within(footer()).queryByText(/Updated/)).toBeNull();
  });

  it("gives no update time while the status has never answered, though the page's data has", async () => {
    answer("down");
    await renderApp("/overview");
    expect(within(overview()).getByText("Running")).toBeTruthy();
    expect(within(overview()).queryByRole("meter")).toBeTruthy();
    expect(unreachable()).toBeTruthy();
    await nextPoll();
    expect(unreachable()).toBeTruthy();
    expect(within(footer()).queryByText(/Updated/)).toBeNull();
  });

  it("gives the status's update time while the page's first answer is pending", async () => {
    answer(STATUS);
    server.use(
      http.get("*/api/in-flight", () => new Promise<never>(() => undefined))
    );
    await renderApp("/overview");
    expect(within(footer()).getByText("Updated 0s ago")).toBeTruthy();
  });

  it.each<Answer>(["500", "malformed"])(
    "says the update failed, not that it is unreachable, when the status answers %s",
    async (wrong) => {
      answer(STATUS, wrong, STATUS);
      await renderApp();
      await nextPoll();
      expect(updateFailed()).toBeTruthy();
      expect(unreachable()).toBeNull();
      expect(within(header()).getByText("Serving")).toBeTruthy();

      await nextPoll();
      expect(updateFailed()).toBeNull();
    }
  );

  it("says it is unreachable when, after a wrong answer and a recovery, the network fails", async () => {
    answer("500", STATUS, "down");
    await renderApp();
    expect(updateFailed()).toBeTruthy();

    await nextPoll();
    expect(updateFailed()).toBeNull();
    expect(unreachable()).toBeNull();

    await nextPoll();
    expect(unreachable()).toBeTruthy();
    expect(updateFailed()).toBeNull();
  });

  it("says the update failed when the status has only ever answered wrongly", async () => {
    answer("500");
    await renderApp();
    expect(updateFailed()).toBeTruthy();
    expect(unreachable()).toBeNull();
    expect(within(header()).queryByText("Serving")).toBeNull();
    expect(within(footer()).queryByText(/Updated/)).toBeNull();
  });

  it("keeps saying the update failed while the next poll is in flight", async () => {
    const calls = answer("500", "hang");
    await renderApp();
    expect(updateFailed()).toBeTruthy();

    await nextPoll();
    expect(calls()).toBe(2);
    expect(updateFailed()).toBeTruthy();
    expect(unreachable()).toBeNull();
  });

  it("keeps saying so while the next poll is in flight", async () => {
    const calls = answer("down", "hang");
    await renderApp();
    expect(unreachable()).toBeTruthy();

    await nextPoll();
    expect(calls()).toBe(2);
    expect(unreachable()).toBeTruthy();
  });
});
