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
const table = () => within(card()).getByRole("grid");
const rows = () => within(table()).getAllByRole("row").slice(1);
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole("gridcell")
    .map((cell) => cell.textContent);
const names = () => rows().map((row) => cells(row)[0]);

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
      "Decisions",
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
      "Type",
      "Eval",
      "Samples",
      "Calls",
      "Rejects",
      "Terminates",
      "Errors",
      "In progress",
      "Started",
      "Last active",
    ]);
    expect(rows().map(cells)).toEqual([
      [
        "weather_report",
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

    expect(cells(rows()[0]!).slice(4)).toEqual([
      "0",
      "0",
      "0",
      "0",
      "6",
      "Jun 1 15:30:00",
      "—none",
    ]);
    expect(cells(rows()[1]!)[3]).toBe("—none");
    // its calls waiting for a reply are counted, as an agent's are
    expect(cells(rows()[1]!)[8]).toBe("0");
  });

  it("says so where the server left out an eval's task or its id", async () => {
    answer(holding([evalSession({ task: null, eval_id: null })]));
    await renderPage();

    expect(cells(rows()[0]!).slice(0, 3)).toEqual([
      "task not shown",
      "eval",
      "id not shown",
    ]);
  });

  it("shows every session until asked for the active ones, which are those with something in progress", async () => {
    answer(SESSIONS);
    await renderPage();
    const shown = within(card()).getByRole("group", { name: "Sessions shown" });
    expect(names()).toHaveLength(3);

    fireEvent.click(within(shown).getByRole("button", { name: "Active" }));

    expect(names()).toEqual(["weather_report", "session:4be19c02"]);
    expect(within(card()).getByText("Showing 2 of 3 sessions.")).toBeTruthy();

    fireEvent.click(within(shown).getByRole("button", { name: "All" }));

    expect(names()).toHaveLength(3);
  });

  it("says none is active where nothing is in progress", async () => {
    answer(holding([agentSession()]));
    await renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Active" }));

    expect(
      within(table()).getAllByText("No session has anything in progress now.")
    ).not.toHaveLength(0);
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
    expect(cells(rows()[2]!)[4]).toBe("143");
  });

  it("says how many it lists of how many there have been", async () => {
    answer(holding([evalSession(), agentSession()], 1_234));
    await renderPage();

    expect(
      within(card()).getByText(
        "The latest 2 of 1,234 sessions. When the list is full, a session that has finished is dropped first, the one idle longest."
      )
    ).toBeTruthy();
  });

  it("says there is no session yet where there is none to list, with no grid", async () => {
    answer(holding([]));
    await renderPage();

    expect(
      within(card()).getByText(
        "No eval has registered a task and no call has ended since the server started, so there is no session to list yet."
      )
    ).toBeTruthy();
    expect(within(card()).queryByRole("grid")).toBeNull();
  });

  it("refuses an answer that is not the shape it expects", async () => {
    answer({ malformed: { ...SESSIONS, sessions: [{ number: 1 }] } });
    await renderPage();
    await advance(POLL_MS);

    expect(
      within(card()).getByText("The sessions could not be read.")
    ).toBeTruthy();
  });
});
