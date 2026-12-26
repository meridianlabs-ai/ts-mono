// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { http, HttpResponse, JsonBodyType } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiServer } from "../../api/api-server";
import { App } from "../../App";
import {
  AGENT_SESSION,
  agentSession,
  CONFIGURATION,
  evalSession,
  NOW,
  SESSIONS,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver, stubLayout } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { SessionInfo, SessionsResponse } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

type Answer = SessionsResponse | "down" | { malformed: JsonBodyType };

// Answers each request for the sessions with the next entry, repeating the last.
const answer = (...answers: Answer[]) => {
  let asked = 0;
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/session", () => HttpResponse.json(AGENT_SESSION)),
    http.get("*/api/sessions", () => {
      const next = answers[Math.min(asked++, answers.length - 1)];
      if (next === "down" || next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json(next.malformed);
      return HttpResponse.json<SessionsResponse>(next);
    })
  );
};

const holding = (
  sessions: SessionInfo[],
  total = sessions.length
): SessionsResponse => ({ ...SESSIONS, total, sessions });

const renderPage = async () => {
  const router = createMemoryRouter(routes, { initialEntries: ["/sessions"] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
  return router;
};

const card = () => screen.getByRole("region", { name: "Sessions" });
const footer = () => screen.getByRole("contentinfo");
const table = () => within(card()).getByRole("grid");
const rows = () => within(table()).getAllByRole("row").slice(1);
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole("gridcell")
    .map((cell) => cell.textContent);
const names = () => rows().map((row) => cells(row)[0]);
const stateHeader = () => {
  const state = within(table())
    .getAllByRole("columnheader")
    .find((cell) => cell.textContent.trim() === "State");
  if (!state) throw new Error("no State column");
  return state;
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  vi.stubGlobal("ResizeObserver", ImmediateResizeObserver);
  stubLayout();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the Sessions page", () => {
  it("is the page its tab marks as current", async () => {
    answer(SESSIONS);
    await renderPage();

    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(nav.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Overview",
      "Sessions",
      "Calls",
      "Tasks",
      "Configuration",
    ]);
    expect(
      nav.getByRole("link", { name: "Sessions" }).getAttribute("aria-current")
    ).toBe("page");
  });

  it("lists each session in the server's order, with what the server sent of it", async () => {
    answer(SESSIONS);
    await renderPage();

    expect(
      within(table())
        .getAllByRole("columnheader")
        .map((th) => th.textContent)
    ).toEqual([
      "Name",
      "State",
      "Type",
      "Eval",
      "Samples",
      "Calls",
      "Rejects",
      "Terminates",
      "Errors",
      "In progress",
      "Started",
      "Last call",
    ]);
    expect(rows().map(cells)).toEqual([
      [
        "weather_report",
        "active",
        "eval",
        "7Hq2vN4mK",
        "40",
        "18",
        "1",
        "0",
        "0",
        "6",
        "Jun 1 15:30:00",
        "Jun 1 15:45:07",
      ],
      [
        "opening:997d1260",
        "idle",
        "agent",
        "—none",
        "—none",
        "57",
        "9",
        "1",
        "2",
        "0",
        "Jun 1 15:00:00",
        "Jun 1 15:44:30",
      ],
      [
        "session:4be19c02",
        "active",
        "agent",
        "—none",
        "—none",
        "142",
        "3",
        "0",
        "0",
        "1",
        "May 30 12:30:00",
        "May 30 13:30:00",
      ],
    ]);
  });

  it("lists an eval that has made no call yet, and one running a task from a file", async () => {
    answer(
      holding([
        evalSession({
          calls: 0,
          rejected: 0,
          samples_seen: 0,
          last_call: null,
        }),
        evalSession({ number: 9, samples: null, in_progress: 0 }),
      ])
    );
    await renderPage();

    expect(cells(rows()[0]!).slice(5)).toEqual([
      "0",
      "0",
      "0",
      "0",
      "6",
      "Jun 1 15:30:00",
      "—none",
    ]);
    expect(cells(rows()[1]!)[4]).toBe("—none");
    // its calls waiting for a reply are counted, as an agent's are
    expect(cells(rows()[1]!)[9]).toBe("0");
  });

  it("says so where the server left out an eval's task or its id", async () => {
    answer(holding([evalSession({ task: null, eval_id: null })]));
    await renderPage();

    expect(cells(rows()[0]!).slice(0, 4)).toEqual([
      "task not shown",
      "active",
      "eval",
      "id not shown",
    ]);
  });

  it("has no choice of which sessions to show; the State column's filter shows the active ones, which are those with something in progress", async () => {
    answer(SESSIONS);
    await renderPage();
    expect(within(footer()).queryByRole("group")).toBeNull();
    expect(names()).toHaveLength(3);

    fireEvent.click(
      within(stateHeader()).getByRole("button", { name: "Filter State" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Show all options" }));
    expect(
      within(screen.getByRole("listbox"))
        .getAllByRole("option")
        .map((option) => option.textContent)
    ).toEqual(["active", "idle"]);
    fireEvent.change(screen.getByLabelText("Filter value"), {
      target: { value: "active" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    expect(names()).toEqual(["weather_report", "session:4be19c02"]);
    expect(within(footer()).getByText("Showing 2 of 3 sessions")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(names()).toHaveLength(3);
  });

  it("opens a session's own page from its row, at an address that holds only its number", async () => {
    answer(SESSIONS);
    const router = await renderPage();

    expect(rows().map((row) => row.getAttribute("href"))).toEqual([
      "#/sessions/3",
      "#/sessions/2",
      "#/sessions/1",
    ]);

    fireEvent.click(rows()[1]!);
    await settle();

    expect(router.state.location.pathname).toBe("/sessions/2");
  });

  it("opens nothing on the click that ends a selection of a row's text", async () => {
    answer(SESSIONS);
    const router = await renderPage();
    const row = rows()[1]!;
    const id = within(row).getAllByRole("gridcell")[0]!;

    // as a drag across the name leaves it
    window.getSelection()?.selectAllChildren(id);
    fireEvent.click(row);
    await settle();
    expect(router.state.location.pathname).toBe("/sessions");

    window.getSelection()?.removeAllRanges();
    fireEvent.click(row);
    await settle();
    expect(router.state.location.pathname).toBe("/sessions/2");
  });

  it("keeps each session's row in place as the server answers again", async () => {
    answer(
      SESSIONS,
      holding(
        SESSIONS.sessions.map((session) =>
          session.number === 1 ? { ...session, calls: 143 } : session
        )
      )
    );
    await renderPage();

    await advance(POLL_MS);

    expect(names()).toEqual([
      "weather_report",
      "opening:997d1260",
      "session:4be19c02",
    ]);
    expect(cells(rows()[2]!)[5]).toBe("143");
  });

  it("says how many it lists of how many there have been", async () => {
    answer(holding([evalSession(), agentSession()], 1_234));
    await renderPage();

    expect(
      within(footer()).getByText("Latest 2 of 1,234 sessions")
    ).toBeTruthy();
  });

  it("says there is no session yet where there is none to list, with no grid", async () => {
    answer(holding([]));
    await renderPage();

    expect(
      within(card()).getByText(
        "No sessions yet. A session appears when an eval registers a task, or when the first call of an agent or of an eval running a task from the tasks folder finishes."
      )
    ).toBeTruthy();
    expect(within(card()).queryByRole("grid")).toBeNull();
  });

  it("refuses an answer that is not the shape it expects", async () => {
    answer({ malformed: { ...SESSIONS, sessions: [{ number: 1 }] } });
    await renderPage();
    await advance(POLL_MS);

    expect(
      within(card()).getByText("Couldn't load the sessions.")
    ).toBeTruthy();
  });
});
