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
const facts = () =>
  within(main())
    .getAllByRole("term")
    .map((term) => [term.textContent, term.nextElementSibling?.textContent]);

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
  it("keeps the Sessions tab current, and has a way back to the list", async () => {
    answer(EVAL_SESSION);
    const router = await renderPage("3");

    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(
      nav.getByRole("link", { name: "Sessions" }).getAttribute("aria-current")
    ).toBe("page");

    fireEvent.click(within(main()).getByRole("link", { name: "← Sessions" }));
    await settle();

    expect(router.state.location.pathname).toBe("/sessions");
  });

  it("asks the server for the session by its number alone", async () => {
    const asked = answer(EVAL_SESSION);
    await renderPage("3");

    expect(asked).toEqual(["?number=3"]);
  });

  it("says what an eval's session is and what its calls came to, over its samples", async () => {
    answer(EVAL_SESSION);
    await renderPage("3");

    expect(within(main()).getByRole("heading", { level: 1 }).textContent).toBe(
      "weather_report"
    );
    expect(facts()).toEqual([
      ["Type", "eval"],
      ["Eval", "7Hq2vN4mK"],
      ["Sample runs", "2 of 40"],
      ["Calls", "18"],
      ["Rejects", "1"],
      ["Terminates", "0"],
      ["Errors", "0"],
      ["In progress", "6"],
      ["Started", "Jun 1 15:30:00"],
      ["Last active", "Jun 1 15:45:07"],
    ]);
    expect(headers()).toEqual([
      "Sample",
      "Epoch",
      "Attempt",
      "Calls",
      "Rejects",
      "Terminates",
      "Errors",
      "Judging time",
      "Started",
      "Last call",
      "State",
    ]);
    expect(rows().map(cells)).toEqual([
      [
        "4",
        "1",
        "1",
        "12",
        "1",
        "0",
        "0",
        "1m 31s",
        "Jun 1 15:35:00",
        "Jun 1 15:45:07",
        "open",
      ],
      [
        "3",
        "1",
        "1",
        "6",
        "0",
        "0",
        "0",
        "12s",
        "Jun 1 15:31:00",
        "Jun 1 15:34:00",
        "finished",
      ],
    ]);
  });

  it("says what an agent's session is, over its calls in the Calls page's columns", async () => {
    answer(AGENT_SESSION);
    await renderPage("2");

    expect(within(main()).getByRole("heading", { level: 1 }).textContent).toBe(
      "opening:997d1260"
    );
    expect(facts()).toEqual([
      ["Type", "agent"],
      ["Calls", "57"],
      ["Rejects", "9"],
      ["Terminates", "1"],
      ["Errors", "2"],
      ["In progress", "0"],
      ["Started", "Jun 1 15:00:00"],
      ["Last active", "Jun 1 15:44:30"],
    ]);
    expect(headers()).toEqual([
      "Ended",
      "Type",
      "Session",
      "Attempt",
      "Stage",
      "Outcome",
      "Reason",
      "Counted as",
      "Judging time",
      "Call",
    ]);
    expect(rows().map((row) => cells(row)[9])).toEqual(["exch-81", "exch-79"]);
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

  it("says how many of the session's rows the server still holds", async () => {
    answer(AGENT_SESSION);
    await renderPage("2");

    expect(
      within(main()).getByText(
        "The server still holds 2 of this session's 57 calls. It keeps the latest calls of all sessions together."
      )
    ).toBeTruthy();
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
        "No call of this eval has ended yet, so there is no sample to list."
      )
    ).toBeTruthy();
    // a dash to look at, and a word to hear
    expect(facts()).toContainEqual(["Last active", "—none"]);
  });

  it.each([
    ["alone where the server gives no total", { sample_runs: null }, "2"],
    ["of every epoch's", { sample_runs: 120 }, "2 of 120"],
    [
      "as the most there can be where a run may be counted twice",
      { recounted: true },
      "2 or fewer",
    ],
    ["alone where it is past the total", { sample_runs: 1 }, "2"],
  ])(
    "says how many sample runs had a call end, %s",
    async (_, fields, said) => {
      answer({ ...EVAL_SESSION, session: evalSession(fields) });
      await renderPage("3");

      expect(facts()).toContainEqual(["Sample runs", said]);
    }
  );

  it("gives no total of samples it can't count exactly, in the note under the list", async () => {
    answer({
      ...EVAL_SESSION,
      session: evalSession({ samples_seen: 9, recounted: true }),
    });
    await renderPage("3");

    expect(
      within(main()).getByText(
        "The server no longer holds all of this session's samples: 2 are listed. It keeps the latest samples of all sessions together."
      )
    ).toBeTruthy();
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
      within(main()).getByText("This session is not held any more")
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
      within(main()).getByText("This session is not held any more")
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
      within(main()).queryByText("This session is not held any more")
    ).toBeNull();
    expect(within(main()).getByRole("grid")).toBeTruthy();
  });

  it.each(["77", "0", "abc", "1e3", "9999999999999"])(
    "says session %s is not held any more, as a page and not an error",
    async (id) => {
      const asked = answer(NO_SESSION);
      await renderPage(id);

      expect(
        within(main()).getByRole("heading", {
          name: "This session is not held any more",
        })
      ).toBeTruthy();
      expect(
        within(main()).getByRole("link", { name: "← Sessions" })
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
      within(main()).getByText("This session is not held any more")
    ).toBeTruthy();
  });

  it("says the session could not be read where the first answer fails or is not the shape it expects", async () => {
    answer({
      malformed: { ...AGENT_SESSION, session: agentSession({ number: 5 }) },
    });
    await renderPage("2");
    await advance(POLL_MS);

    expect(
      within(main()).getByText("The session could not be read.")
    ).toBeTruthy();
  });

  it("keeps the rows it has, said to be from before, when an update fails", async () => {
    answer(AGENT_SESSION, "down");
    await renderPage("2");

    await advance(POLL_MS);
    await advance(POLL_MS);

    expect(rows()).toHaveLength(2);
  });
});
