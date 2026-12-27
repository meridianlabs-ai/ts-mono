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

import { apiServer, REQUEST_TIMEOUT_MS } from "../../api/api-server";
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
const chip = () => within(footer()).getByRole("status", { name: "Server" });
const trail = () =>
  screen.getByRole("navigation", { name: "Where you are" }).textContent;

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

describe("the server, in the footer", () => {
  it("shows Serving, the uptime, the host and the listen address", async () => {
    answer(STATUS);
    await renderApp();
    expect(chip().textContent).toBe("Serving");
    expect(within(footer()).getByText("Up 3d 4h")).toBeTruthy();
    expect(
      within(footer()).getByText("sentinel-1 · 127.0.0.1:8900")
    ).toBeTruthy();
    expect(within(header()).queryByText("Serving")).toBeNull();
  });

  it("shows Out of service when the server is not serving", async () => {
    answer({ ...STATUS, serving: false });
    await renderApp();
    expect(chip().textContent).toBe("Out of service");
  });

  it("shows no uptime when the start time does not parse", async () => {
    answer({ ...STATUS, started: "not a time" });
    await renderApp();
    expect(chip().textContent).toBe("Serving");
    expect(within(footer()).queryByText(/^Up /)).toBeNull();
  });

  it("has no Live or Paused control and no age of the data", async () => {
    answer(STATUS);
    await renderApp();
    expect(within(footer()).queryByRole("group")).toBeNull();
    expect(within(footer()).queryByText(/Updated/)).toBeNull();
  });

  it("says nothing of a grid on a page that has none", async () => {
    answer(STATUS);
    await renderApp("/overview");
    expect(footer().firstElementChild?.textContent).toBe("");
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
  ])("reads the server again on %s", async (_, fire) => {
    const calls = answer(STATUS);
    await renderApp();
    expect(calls()).toBe(1);

    act(fire);
    await settle();
    expect(calls()).toBe(2);
  });

  it("goes on reading the server while the browser says it is offline, as the server may be on this machine", async () => {
    const calls = answer(STATUS, "down");
    await renderApp();
    expect(chip().textContent).toBe("Serving");

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    try {
      await nextPoll();
      await nextPoll();
      await nextPoll();
      expect(calls()).toBeGreaterThan(3);
      expect(chip().textContent).not.toBe("Serving");
    } finally {
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});

describe("header", () => {
  it("says where the page is, as a trail from Sentinel, with no Health", async () => {
    answer(STATUS);
    await renderApp("/overview");
    expect(trail()).toBe("Sentinel›Overview");
    expect(within(header()).queryByText("Health")).toBeNull();
  });

  it("marks the current page once: the lit tab on a tab's own page, the trail's last part on a page under it", async () => {
    answer(STATUS);
    const router = await renderApp("/overview");
    const current = () =>
      [...header().querySelectorAll('[aria-current="page"]')].map(
        (marked) => marked.tagName
      );
    expect(current()).toEqual(["A"]);

    await act(() => router.navigate("/sessions/999"));
    await settle();
    expect(current()).toEqual(["SPAN"]);
  });

  it("leads back to Overview from Sentinel", async () => {
    answer(STATUS);
    const router = await renderApp("/configuration");
    fireEvent.click(within(header()).getByRole("link", { name: "Sentinel" }));
    await settle();
    expect(router.state.location.pathname).toBe("/overview");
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
      "Tasks",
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

  it.each(["/nope/at/all", "/samples", "/tasks/file/1/more"])(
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

  it("lets /configuration scroll its own sections", async () => {
    answer(STATUS);
    await renderApp("/configuration");
    expect(screen.getByRole("main").classList.contains(styles.fill)).toBe(true);
  });

  it.each(["/overview"])("keeps the margins around %s", async (path) => {
    answer(STATUS);
    await renderApp(path);
    expect(screen.getByRole("main").classList.contains(styles.fill)).toBe(
      false
    );
  });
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
    expect(chip().textContent).toBe("Serving");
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

describe("when the server can't be read", () => {
  it("keeps the uptime and address and turns the chip red, until a read succeeds", async () => {
    answer(STATUS, "down", STATUS);
    await renderApp();
    expect(chip().textContent).toBe("Serving");

    await nextPoll();
    expect(chip().textContent).toBe("Unreachable");
    expect(within(footer()).getByText("Up 3d 4h")).toBeTruthy();

    await nextPoll();
    expect(chip().textContent).toBe("Serving");
  });

  it("turns the chip red where the server takes a request and never answers it", async () => {
    answer(STATUS, "hang", STATUS);
    await renderApp();
    await nextPoll();
    expect(chip().textContent).toBe("Serving");

    await advance(REQUEST_TIMEOUT_MS);
    expect(chip().textContent).toBe("Unreachable");

    await nextPoll();
    expect(chip().textContent).toBe("Serving");
  });

  it("announces the change politely, from a live region there before it", async () => {
    answer(STATUS, "down");
    await renderApp();
    const region = chip();
    expect(region.getAttribute("aria-live")).not.toBe("assertive");
    expect(region.textContent).toBe("Serving");

    await nextPoll();
    expect(chip()).toBe(region);
    expect(region.textContent).toBe("Unreachable");
  });

  it("shows the red chip alone when the server has never answered", async () => {
    answer("down");
    await renderApp();
    expect(chip().textContent).toBe("Unreachable");
    expect(within(footer()).queryByText(/^Up /)).toBeNull();
    expect(within(footer()).queryByText(/127\.0\.0\.1/)).toBeNull();
  });

  it("shows no chip before the first answer", async () => {
    answer("hang");
    await renderApp();
    expect(chip().textContent).toBe("");
  });

  it.each<Answer>(["500", "malformed"])(
    "says Unreachable too when the status answers %s, as the one signal",
    async (wrong) => {
      answer(STATUS, wrong, STATUS);
      await renderApp();
      await nextPoll();
      expect(chip().textContent).toBe("Unreachable");

      await nextPoll();
      expect(chip().textContent).toBe("Serving");
    }
  );

  it("says Unreachable where the page's own read has failed twice in a row though the status answers", async () => {
    answer(STATUS);
    server.use(http.get("*/api/in-flight", () => HttpResponse.error()));
    await renderApp("/overview");
    expect(chip().textContent).toBe("Serving");

    await nextPoll();
    expect(chip().textContent).toBe("Unreachable");
  });

  it("stays green, and says nothing, where one read among several fails once", async () => {
    answer(STATUS);
    let reads = 0;
    server.use(
      http.get("*/api/in-flight", () =>
        reads++ === 1 ? HttpResponse.error() : HttpResponse.json(IN_FLIGHT)
      )
    );
    await renderApp("/overview");
    const region = chip();
    const said = vi.fn();
    const watch = new MutationObserver(said);
    watch.observe(region, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    await nextPoll();
    expect(reads).toBe(2);
    expect(chip().textContent).toBe("Serving");

    await nextPoll();
    expect(reads).toBe(3);
    expect(chip().textContent).toBe("Serving");
    watch.disconnect();
    expect(said).not.toHaveBeenCalled();
  });

  it("turns green again at the next read that succeeds", async () => {
    answer(STATUS);
    let reads = 0;
    server.use(
      http.get("*/api/in-flight", () =>
        reads++ < 2 ? HttpResponse.error() : HttpResponse.json(IN_FLIGHT)
      )
    );
    await renderApp("/overview");
    await nextPoll();
    expect(chip().textContent).toBe("Unreachable");

    await nextPoll();
    expect(chip().textContent).toBe("Serving");
  });

  it("says Unreachable where a read that isn't made again has failed, as the settings'", async () => {
    answer(STATUS);
    server.use(
      http.get(
        "*/api/configuration",
        () => new HttpResponse(null, { status: 403 })
      )
    );
    await renderApp("/configuration");
    expect(chip().textContent).toBe("Unreachable");
  });

  it("keeps saying so while the next poll is in flight", async () => {
    const calls = answer("down", "hang");
    await renderApp();
    expect(chip().textContent).toBe("Unreachable");

    await nextPoll();
    expect(calls()).toBe(2);
    expect(chip().textContent).toBe("Unreachable");
  });

  it("shows no band or banner anywhere on the page for it", async () => {
    answer({ ...STATUS, notice: null }, "down");
    await renderApp("/overview");
    await nextPoll();
    expect(chip().textContent).toBe("Unreachable");

    expect(screen.getByRole("status", { name: "Notice" }).textContent).toBe("");
    expect(screen.queryAllByRole("alert")).toEqual([]);
    const saying = screen.getAllByText(
      /unreachable|out of service|could not|can't be read/i
    );
    expect(saying).toHaveLength(1);
    expect(chip().contains(saying[0] ?? null)).toBe(true);
  });
});
