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
  CALL,
  callStep,
  CONFIGURATION,
  ENDED_CALLS,
  NO_CALL,
  NOW,
  refusedCall,
  sampleCall,
  sessionCall,
  SESSIONS,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver, stubLayout } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { CallResponse } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

type Answer = CallResponse | "down" | { malformed: JsonBodyType };

// Answers each request for a call with the next entry, repeating the last,
// and keeps what each request asked for.
const answer = (...answers: Answer[]): string[] => {
  const asked: string[] = [];
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/calls/recent", () => HttpResponse.json(ENDED_CALLS)),
    http.get("*/api/sessions", () => HttpResponse.json(SESSIONS)),
    http.get("*/api/call", ({ request }) => {
      const next = answers[Math.min(asked.length, answers.length - 1)];
      asked.push(new URL(request.url).search);
      if (next === "down" || next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json(next.malformed);
      return HttpResponse.json<CallResponse>(next);
    })
  );
  return asked;
};

const renderPage = async (id: string) => {
  const router = createMemoryRouter(routes, {
    initialEntries: [`/calls/${id}`],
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
const fact = (label: string) => {
  const term = within(main())
    .getAllByRole("term")
    .find((each) => each.textContent === label);
  const value = term?.nextElementSibling;
  if (!(value instanceof HTMLElement)) throw new Error(`no ${label}`);
  return value;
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

describe("a call's page", () => {
  it("keeps the Calls tab current, and has a way back to the list", async () => {
    answer(CALL);
    const router = await renderPage("3");

    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(
      nav.getByRole("link", { name: "Calls" }).getAttribute("aria-current")
    ).toBe("page");

    fireEvent.click(within(main()).getByRole("link", { name: "← Calls" }));
    await settle();

    expect(router.state.location.pathname).toBe("/calls");
  });

  it("asks the server for the call by its number alone", async () => {
    const asked = answer(CALL);
    await renderPage("3");

    expect(asked).toEqual(["?number=3"]);
  });

  it("says whose an agent's call was and what it came to, over each step judged, those that went on too", async () => {
    answer(CALL);
    await renderPage("3");

    expect(within(main()).getByRole("heading", { level: 1 }).textContent).toBe(
      "Call exch-81"
    );
    expect(facts()).toEqual([
      ["Type", "agent"],
      ["Session", "opening:997d1260"],
      ["Ended", "Jun 1 15:44:30"],
      ["Last stage", "tool_call"],
      ["Outcome", "reject"],
      ["Counted as", "reject"],
      ["Judging time", "450ms"],
    ]);
    expect(headers()).toEqual([
      "Step",
      "Stage",
      "Decision",
      "Decided by",
      "Monitors",
      "Judging time",
    ]);
    expect(rows().map(cells)).toEqual([
      ["1", "model_input", "proceed", "—none", "—none", "300ms"],
      ["2", "model_output", "proceed", "—none", "gate/suspicion 0.10", "50ms"],
      ["3", "tool_call", "reject", "gate", "gate/suspicion 0.90", "100ms"],
    ]);
  });

  it("links an agent's call to its session, and a sample's call to its session and its sample", async () => {
    answer(CALL);
    const router = await renderPage("3");
    expect(within(fact("Session")).getByRole("link").getAttribute("href")).toBe(
      "/sessions/2"
    );
    cleanup();

    answer({ ...CALL, call: sampleCall() });
    await renderPage("4");

    expect(facts().slice(0, 4)).toEqual([
      ["Type", "eval"],
      ["Session", "weather_report"],
      ["Sample", "4 · epoch 1"],
      ["Attempt", "2"],
    ]);
    expect(within(fact("Session")).getByRole("link").getAttribute("href")).toBe(
      "/sessions/3"
    );
    expect(within(fact("Sample")).getByRole("link").getAttribute("href")).toBe(
      "/sessions/samples/5"
    );
    expect(router.state.location.pathname).toBe("/calls/3");
  });

  it("links nothing the server no longer holds, and says what it left out", async () => {
    answer({
      ...CALL,
      call: sampleCall({
        session_number: null,
        sample_number: null,
        sample_id: null,
        call_id: null,
      }),
    });
    await renderPage("4");

    expect(within(main()).getByRole("heading", { level: 1 }).textContent).toBe(
      "Call "
    );
    expect(within(fact("Session")).queryByRole("link")).toBeNull();
    expect(within(fact("Sample")).queryByRole("link")).toBeNull();
    // the session by its task alone: the sample has its own line
    expect(fact("Session").textContent).toBe("weather_report");
    expect(fact("Sample").textContent).toBe("id not shown · epoch 1");
    // and why, for whoever hovers
    expect(
      within(fact("Sample")).getByText("id not shown").getAttribute("title")
    ).toBeTruthy();
  });

  it("says a session's task is not shown where the server left it out, though it links the session", async () => {
    answer({ ...CALL, call: sampleCall({ task: null }) });
    await renderPage("4");

    const link = within(fact("Session")).getByRole("link");
    expect(link.textContent).toBe("task not shown");
  });

  it("says why a call the sentinel refused ended, with no step to list", async () => {
    answer({ ...NO_CALL, call: refusedCall() });
    await renderPage("1");

    expect(facts()).toEqual([
      ["Type", "—none"],
      ["Session", "—none"],
      ["Ended", "May 30 13:30:00"],
      ["Last stage", "—none"],
      ["Outcome", "not judged"],
      ["Reason", "busy"],
      ["Counted as", "error"],
      ["Judging time", "—none"],
    ]);
    expect(
      within(main()).getByText("The sentinel began no step of this call.")
    ).toBeTruthy();
    expect(within(main()).queryByRole("grid")).toBeNull();
  });

  it("says where a step was judged with no decision, and where one was begun and not judged", async () => {
    answer({
      ...CALL,
      steps: [
        callStep({ action: null, judging_time: null }),
        callStep({
          stage: "model_output",
          judged: false,
          action: null,
          judging_time: null,
        }),
      ],
      steps_begun: 2,
    });
    await renderPage("3");

    expect(rows().map((row) => cells(row).slice(1, 3))).toEqual([
      ["model_input", "no decision"],
      ["model_output", "not judged"],
    ]);
    expect(rows().map((row) => cells(row)[5])).toEqual(["—none", "—none"]);
  });

  it("says how many steps it lists where the sentinel began more than the server kept", async () => {
    answer({ ...CALL, steps_begun: 40 });
    await renderPage("3");

    expect(
      within(main()).getByText(
        "The first 3 of the 40 steps the sentinel began are listed."
      )
    ).toBeTruthy();
  });

  it("opens nothing from a step's row", async () => {
    answer(CALL);
    const router = await renderPage("3");

    expect(rows().map((row) => row.getAttribute("href"))).toEqual([
      null,
      null,
      null,
    ]);
    fireEvent.click(rows()[2]!);
    await settle();

    expect(router.state.location.pathname).toBe("/calls/3");
  });

  it.each(["77", "0", "abc", "1e3", "9999999999999"])(
    "says call %s is not held any more, as a page and not an error",
    async (id) => {
      const asked = answer(NO_CALL);
      await renderPage(id);

      expect(
        within(main()).getByRole("heading", {
          name: "This call is not held any more",
        })
      ).toBeTruthy();
      expect(
        within(main()).getByRole("link", { name: "← Calls" })
      ).toBeTruthy();
      expect(within(main()).queryByRole("grid")).toBeNull();
      expect(asked).toEqual(id === "77" ? ["?number=77"] : []);
    }
  );

  it("says so once a call it was showing has made way", async () => {
    answer(CALL, NO_CALL);
    await renderPage("3");
    expect(rows()).toHaveLength(3);

    await advance(POLL_MS);

    expect(
      within(main()).getByText("This call is not held any more")
    ).toBeTruthy();
  });

  it("says a call is not held where the server has started again since its number was read", async () => {
    answer(CALL, {
      ...CALL,
      since: "2026-06-01T11:00:00Z",
      call: sampleCall({ number: 3 }),
    });
    await renderPage("3");
    expect(rows()).toHaveLength(3);

    // the new server's call 3 is another call
    await advance(POLL_MS);

    expect(
      within(main()).getByText("This call is not held any more")
    ).toBeTruthy();
    expect(within(main()).queryByRole("grid")).toBeNull();
  });

  it("says a call is not held where the server has started again since the sessions it numbered were listed", async () => {
    answer({ ...CALL, since: "2026-06-01T11:00:00Z" });
    // the sessions are read from the server that began at 08:00
    const router = createMemoryRouter(routes, {
      initialEntries: ["/sessions"],
    });
    render(<App router={router} />, { wrapper: withProviders(apiServer()) });
    await settle();
    expect(within(main()).getAllByRole("row").length).toBeGreaterThan(1);

    await router.navigate("/calls/3");
    await settle();

    expect(
      within(main()).getByText("This call is not held any more")
    ).toBeTruthy();
  });

  it("shows a call of the server that started again, once the list of calls is that server's", async () => {
    const restarted = "2026-06-01T11:00:00Z";
    let lists = 0;
    answer({ ...CALL, since: restarted });
    server.use(
      http.get("*/api/calls/recent", () =>
        HttpResponse.json(
          lists++ === 0 ? ENDED_CALLS : { ...ENDED_CALLS, since: restarted }
        )
      )
    );
    const router = createMemoryRouter(routes, {
      initialEntries: ["/sessions"],
    });
    render(<App router={router} />, { wrapper: withProviders(apiServer()) });
    await settle();
    await router.navigate("/calls");
    await settle();

    // the list is read again, from the server that began at 11:00
    await advance(POLL_MS);
    await router.navigate("/calls/3");
    await settle();

    expect(within(main()).getByRole("heading", { level: 1 }).textContent).toBe(
      "Call exch-81"
    );
  });

  it("shows a call of the server that started again where the calls are listed for the first time after it did", async () => {
    const restarted = "2026-06-01T11:00:00Z";
    answer({ ...CALL, since: restarted });
    // the sessions are read from the server that began at 08:00
    const router = createMemoryRouter(routes, {
      initialEntries: ["/sessions"],
    });
    render(<App router={router} />, { wrapper: withProviders(apiServer()) });
    await settle();
    expect(within(main()).getAllByRole("row").length).toBeGreaterThan(1);

    // the server starts again, and only then are the calls first listed
    server.use(
      http.get("*/api/calls/recent", () =>
        HttpResponse.json({ ...ENDED_CALLS, since: restarted })
      )
    );
    await router.navigate("/calls");
    await settle();
    await router.navigate("/calls/3");
    await settle();

    expect(within(main()).getByRole("heading", { level: 1 }).textContent).toBe(
      "Call exch-81"
    );
  });

  it("never shows what an earlier visit to a call's page read, on coming back to it", async () => {
    answer(CALL, "down");
    const router = await renderPage("3");
    expect(rows()).toHaveLength(3);

    await router.navigate("/calls");
    await settle();
    await router.navigate("/calls/3");
    await settle();
    await advance(POLL_MS);

    expect(within(main()).queryByRole("grid")).toBeNull();
    expect(
      within(main()).getByText("The call could not be read.")
    ).toBeTruthy();
  });

  it.each<[string, Answer]>([
    ["fails", "down"],
    [
      "is not the shape it expects",
      { malformed: { ...CALL, call: sessionCall({ number: 5 }) } },
    ],
  ])(
    "says the call could not be read where the first answer %s",
    async (_how, first) => {
      answer(first);
      await renderPage("3");
      await advance(POLL_MS);

      expect(
        within(main()).getByText("The call could not be read.")
      ).toBeTruthy();
    }
  );

  it("keeps the steps it has when an update fails", async () => {
    answer(CALL, "down");
    await renderPage("3");

    await advance(POLL_MS);
    await advance(POLL_MS);

    expect(rows()).toHaveLength(3);
  });
});
