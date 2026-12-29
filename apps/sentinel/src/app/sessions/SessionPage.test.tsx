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
  ENDED_CALLS,
  EVAL_SESSION,
  evalSession,
  NO_SESSION,
  NOW,
  SESSIONS,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver, stubLayout } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { SessionResponse } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

type Answer = SessionResponse | "down" | { malformed: JsonBodyType };

// Answers each request for a session with the next entry, repeating the
// last, and keeps what each request asked for.
const answer = (...answers: Answer[]): string[] => {
  const asked: string[] = [];
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/sessions", () => HttpResponse.json(SESSIONS)),
    http.get("*/api/session", ({ request }) => {
      const next = answers[Math.min(asked.length, answers.length - 1)];
      asked.push(new URL(request.url).search);
      if (next === "down" || next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json(next.malformed);
      return HttpResponse.json<SessionResponse>(next);
    })
  );
  return asked;
};

const renderPage = async (id: string) => {
  const router = createMemoryRouter(routes, {
    initialEntries: [`/sessions/${id}`],
  });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
  return router;
};

const main = () => screen.getByRole("main");
const table = () => within(main()).getByRole("grid");
const headers = () =>
  within(table())
    .getAllByRole("columnheader")
    .map((th) => th.textContent);
const rows = () => within(table()).getAllByRole("row").slice(1);
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole("gridcell")
    .map((cell) => cell.textContent);
const figures = () =>
  within(main())
    .getAllByRole("term")
    .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
const name = () => within(main()).getByRole("heading", { level: 2 });
const about = () => name().nextElementSibling?.textContent;
const count = () => screen.getByRole("contentinfo").firstElementChild;
const trail = () => screen.getByRole("navigation", { name: "Where you are" });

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

describe("a session's page", () => {
  it("keeps the Sessions tab current, and leads back to the list from the trail", async () => {
    answer(EVAL_SESSION);
    const router = await renderPage("3");

    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(
      nav.getByRole("link", { name: "Sessions" }).getAttribute("aria-current")
    ).toBe("true");
    expect(trail().textContent).toBe("Sentinel›Sessions›weather_report");
    expect(
      within(trail()).queryByRole("link", { name: "weather_report" })
    ).toBeNull();
    expect(within(main()).queryByRole("link", { name: /Sessions/ })).toBeNull();

    fireEvent.click(within(trail()).getByRole("link", { name: "Sessions" }));
    await settle();

    expect(router.state.location.pathname).toBe("/sessions");
    expect(trail().textContent).toBe("Sentinel›Sessions");
  });

  it("says Session in the trail until the server has answered, and where it holds none", async () => {
    answer(NO_SESSION);
    await renderPage("77");
    expect(trail().textContent).toBe("Sentinel›Sessions›Session");
  });

  it("asks the server for the session by its number alone", async () => {
    const asked = answer(EVAL_SESSION);
    await renderPage("3");

    expect(asked).toEqual(["?number=3"]);
  });

  it("says what an eval's session is and what its calls came to, over its samples", async () => {
    answer(EVAL_SESSION);
    await renderPage("3");

    expect(name().textContent).toBe("weather_report");
    expect(about()).toBe(
      "Eval session 7Hq2vN4mK · started Jun 1 15:30:00 · last call Jun 1 15:45:07"
    );
    expect(figures()).toEqual([
      ["Calls", "18"],
      ["Rejects", "1"],
      ["Terminates", "0"],
      ["Errors", "0"],
    ]);
    expect(count()?.textContent).toBe("2 of 40 sample runs");
    expect(headers()).toEqual([
      "Sample",
      "State",
      "Epoch",
      "Attempt",
      "Calls",
      "Rejects",
      "Terminates",
      "Errors",
      "Judging time",
      "Started",
      "Last call",
    ]);
    expect(rows().map(cells)).toEqual([
      [
        "4",
        "open",
        "1",
        "1",
        "12",
        "1",
        "0",
        "0",
        "1m 31s",
        "Jun 1 15:35:00",
        "Jun 1 15:45:07",
      ],
      [
        "3",
        "finished",
        "1",
        "1",
        "6",
        "0",
        "0",
        "0",
        "12s",
        "Jun 1 15:31:00",
        "Jun 1 15:34:00",
      ],
    ]);
  });

  it("says what an agent's session is, over its calls in the Calls page's columns", async () => {
    answer(AGENT_SESSION);
    await renderPage("2");

    expect(name().textContent).toBe("agent 997d1260");
    expect(about()).toBe(
      "Agent session · started Jun 1 15:00:00 · last call Jun 1 15:44:30"
    );
    expect(figures()).toEqual([
      ["Calls", "57"],
      ["Rejects", "9"],
      ["Terminates", "1"],
      ["Errors", "2"],
    ]);
    expect(headers()).toEqual([
      "Ended",
      "Type",
      "Session",
      "Outcome",
      "Stage",
      "Protocol",
      "Top score",
      "Reason",
      "Judging time",
      "Call",
    ]);
    expect(rows().map((row) => cells(row)[9])).toEqual(["exch-81", "exch-79"]);
  });

  it("keeps one session's sort when its page is opened again, and gives it to no other session", async () => {
    server.use(
      http.get("*/api/status", () => HttpResponse.json(STATUS)),
      http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
      http.get("*/api/sessions", () => HttpResponse.json(SESSIONS)),
      http.get("*/api/session", ({ request }) => {
        const number = Number(new URL(request.url).searchParams.get("number"));
        return HttpResponse.json<SessionResponse>({
          ...AGENT_SESSION,
          session: { ...AGENT_SESSION.session, number },
          calls: AGENT_SESSION.calls.map((call) => ({
            ...call,
            session_number: number,
          })),
        });
      })
    );
    const router = await renderPage("2");
    const ids = () => rows().map((row) => cells(row)[9]);
    const call = () =>
      within(table())
        .getAllByRole("columnheader")
        .find((cell) => cell.textContent.trim() === "Call");

    fireEvent.click(within(call()!).getByRole("button", { name: "Call" }));
    expect(ids()).toEqual(["exch-79", "exch-81"]);

    await router.navigate("/sessions/7");
    await settle();
    expect(ids()).toEqual(["exch-81", "exch-79"]);

    await router.navigate("/sessions/2");
    await settle();
    expect(ids()).toEqual(["exch-79", "exch-81"]);
  });

  it("opens a sample's own page from its row, which is a link", async () => {
    answer(EVAL_SESSION);
    const router = await renderPage("3");

    expect(rows().map((row) => row.getAttribute("href"))).toEqual([
      "#/sessions/samples/5",
      "#/sessions/samples/4",
    ]);

    fireEvent.click(rows()[1]!);
    await settle();

    expect(router.state.location.pathname).toBe("/sessions/samples/4");
  });

  it("opens a call's own page from its row, which is a link, and links no call to the page it is on", async () => {
    answer(AGENT_SESSION);
    const router = await renderPage("2");

    expect(rows().map((row) => row.getAttribute("href"))).toEqual([
      "#/calls/3",
      "#/calls/1",
    ]);
    expect(within(table()).queryByRole("link")).toBeNull();

    fireEvent.click(rows()[0]!);
    await settle();

    expect(router.state.location.pathname).toBe("/calls/3");
  });

  it("opens nothing on the click that ends a selection of a row's text", async () => {
    answer(AGENT_SESSION);
    const router = await renderPage("2");
    const row = rows()[0]!;

    // as a drag across the call's id leaves it
    window
      .getSelection()
      ?.selectAllChildren(within(row).getAllByRole("gridcell")[9]!);
    fireEvent.click(row);
    await settle();

    expect(router.state.location.pathname).toBe("/sessions/2");
  });

  it("says in the footer how many of the session's calls are listed, with why in a tip", async () => {
    answer(AGENT_SESSION);
    await renderPage("2");

    const said = within(screen.getByRole("contentinfo")).getByText(
      "2 of this session's 57 calls"
    );
    expect(said.title).toBe(
      "The server keeps the most recent calls across all sessions, and keeps the ones the sentinel rejected or stopped for longer. Others are in the record log, if the server writes one."
    );
    expect(count()?.textContent).toBe("2 of this session's 57 calls");
  });

  it("says nothing of what is in progress, or of how sessions are told apart", async () => {
    answer(EVAL_SESSION);
    await renderPage("3");

    expect(`${main().textContent} ${count()?.textContent}`).not.toMatch(
      /in progress|told apart|still holds/i
    );
  });

  it("says an eval has no sample to list before its first call ends", async () => {
    answer({
      ...EVAL_SESSION,
      session: evalSession({
        calls: 0,
        rejected: 0,
        samples_seen: 0,
        last_call: null,
      }),
      samples: [],
    });
    await renderPage("3");

    expect(
      within(main()).getByText(
        "None of this eval's calls have ended yet, so there are no samples to list."
      )
    ).toBeTruthy();
    expect(about()).toBe("Eval session 7Hq2vN4mK · started Jun 1 15:30:00");
    expect(count()?.textContent).toBe("");
  });

  it.each([
    [
      "plainly where the server gives no total",
      { sample_runs: null },
      "2 samples",
    ],
    ["of every epoch's", { sample_runs: 120 }, "2 of 120 sample runs"],
    [
      "as only how many it lists, where a run may be counted twice",
      { recounted: true },
      "2 samples listed",
    ],
    ["plainly where it is past the total", { sample_runs: 1 }, "2 samples"],
    [
      "as the latest of the session's where older ones have made way",
      { samples_seen: 9 },
      "Latest 2 of this session's 9 samples",
    ],
  ])("counts its samples in the footer, %s", async (_, fields, said) => {
    answer({ ...EVAL_SESSION, session: evalSession(fields) });
    await renderPage("3");

    expect(count()?.textContent).toBe(said);
  });

  it("says a session is not held where the server has started again since its number was read", async () => {
    const restarted = "2026-06-01T11:00:00Z";
    answer(AGENT_SESSION, {
      ...EVAL_SESSION,
      since: restarted,
      session: evalSession({ number: 2 }),
    });
    await renderPage("2");
    expect(rows()).toHaveLength(2);

    // the new server's session 2 is another session
    await advance(POLL_MS);

    expect(
      within(main()).getByText("This session is no longer available")
    ).toBeTruthy();
    expect(within(main()).queryByRole("grid")).toBeNull();
  });

  it("says a session is not held where its number was read from a list the server has since started again after", async () => {
    answer({ ...AGENT_SESSION, since: "2026-06-01T11:00:00Z" });
    // the list is read from the server that began at 08:00
    const router = await renderPage("");
    expect(within(main()).getAllByRole("row").length).toBeGreaterThan(1);

    await router.navigate("/sessions/2");
    await settle();

    expect(
      within(main()).getByText("This session is no longer available")
    ).toBeTruthy();
  });

  it("shows a session of the server that started again, once a list of that server's has been read, though it is the first time that list is read", async () => {
    const restarted = "2026-06-01T11:00:00Z";
    answer(AGENT_SESSION, {
      ...EVAL_SESSION,
      since: restarted,
      session: evalSession({ number: 2 }),
    });
    // a session's page read from the server that began at 08:00
    const router = await renderPage("2");
    expect(rows()).toHaveLength(2);
    const before = { name: name().textContent, headers: headers() };

    // the server starts again, and the calls are listed for the first time
    server.use(
      http.get("*/api/calls/recent", () =>
        HttpResponse.json({ ...ENDED_CALLS, since: restarted })
      )
    );
    await router.navigate("/calls");
    await settle();
    await router.navigate("/sessions/2");
    await settle();

    expect(
      within(main()).queryByText("This session is no longer available")
    ).toBeNull();
    // the new server's session 2 is an eval's, not the agent's shown before
    expect(name().textContent).toBe("weather_report");
    expect(name().textContent).not.toBe(before.name);
    expect(headers()).not.toEqual(before.headers);
  });

  it.each(["77", "0", "abc", "1e3", "9999999999999"])(
    "says session %s is no longer available, as a page and not an error",
    async (id) => {
      const asked = answer(NO_SESSION);
      await renderPage(id);

      expect(
        within(main()).getByRole("heading", {
          level: 2,
          name: "This session is no longer available",
        })
      ).toBeTruthy();
      expect(
        within(trail()).getByRole("link", { name: "Sessions" })
      ).toBeTruthy();
      expect(within(main()).queryByRole("grid")).toBeNull();
      expect(asked).toEqual(id === "77" ? ["?number=77"] : []);
    }
  );

  it("says so once a session it was showing has made way", async () => {
    answer(AGENT_SESSION, NO_SESSION);
    await renderPage("2");
    expect(rows()).toHaveLength(2);

    await advance(POLL_MS);

    expect(
      within(main()).getByText("This session is no longer available")
    ).toBeTruthy();
  });

  it("says the session could not be read where the first answer fails or is not the shape it expects", async () => {
    answer({
      malformed: { ...AGENT_SESSION, session: agentSession({ number: 5 }) },
    });
    await renderPage("2");
    await advance(POLL_MS);

    expect(within(main()).getByText("Couldn't load the session.")).toBeTruthy();
  });

  it("keeps the rows it has, and says they may be out of date, when an update fails", async () => {
    answer(AGENT_SESSION, "down");
    await renderPage("2");

    expect(within(main()).queryByText(/may be out of date/)).toBeNull();
    await advance(POLL_MS);
    await advance(POLL_MS);

    expect(rows()).toHaveLength(2);
    expect(
      within(main()).getByText(
        "These calls may be out of date: the last update failed."
      )
    ).toBeTruthy();
  });
});
