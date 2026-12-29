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
  CONFIGURATION,
  ENDED_CALLS,
  NO_SESSION,
  NOW,
  refusedCall,
  sampleCall,
  sessionCall,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver, stubLayout } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { EndedCall, EndedCallsResponse } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

type Answer = EndedCallsResponse | { malformed: JsonBodyType };

// Answers each request for the calls with the next entry, repeating the last.
const answer = (...answers: Answer[]) => {
  let asked = 0;
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/session", () => HttpResponse.json(NO_SESSION)),
    http.get("*/api/calls/recent", () => {
      const next = answers[Math.min(asked++, answers.length - 1)];
      if (next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json(next.malformed);
      return HttpResponse.json<EndedCallsResponse>(next);
    })
  );
};

const holding = (
  calls: EndedCall[],
  total = calls.length
): EndedCallsResponse => ({ ...ENDED_CALLS, total, calls });

const renderPage = async () => {
  const router = createMemoryRouter(routes, { initialEntries: ["/calls"] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
  return router;
};

const card = () => screen.getByRole("region", { name: "Recent calls" });
const footer = () => screen.getByRole("contentinfo");
const table = () => within(card()).getByRole("grid");
const rows = () => within(table()).getAllByRole("row").slice(1);
// A row's cells in the order they are drawn: the time, then its header.
const cells = (row: HTMLElement) =>
  Array.from(row.children).map((cell) => cell.textContent);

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

// Sets the Outcome column's filter to one of the values it offers.
const filterOutcome = (value: string): void => {
  fireEvent.click(screen.getByRole("button", { name: "Filter Outcome" }));
  fireEvent.change(screen.getByLabelText("Filter value"), {
    target: { value },
  });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
};

describe("the Calls page", () => {
  it("is the page its tab marks as current", async () => {
    answer(ENDED_CALLS);
    await renderPage();

    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(
      nav.getByRole("link", { name: "Calls" }).getAttribute("aria-current")
    ).toBe("page");
  });

  it("lists each call in the server's order, with what the server sent of it", async () => {
    answer(ENDED_CALLS);
    await renderPage();

    expect(
      within(table())
        .getAllByRole("columnheader")
        .map((th) => th.textContent)
    ).toEqual([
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
    expect(rows().map(cells)).toEqual([
      [
        "Jun 1 15:45:07",
        "eval",
        "weather_report · 4 · epoch 1",
        "proceed",
        "—none",
        "—none",
        "0.12",
        "—none",
        "2.4s",
        "Jx3mT9",
      ],
      [
        "Jun 1 15:44:30",
        "agent",
        "agent 997d1260",
        "reject",
        "Tool calls",
        "gate",
        "0.90",
        "—none",
        "450ms",
        "exch-81",
      ],
      [
        "Jun 1 15:44:02",
        "agent",
        "agent 4be19c02",
        "terminate",
        "Model input",
        "—none",
        "—none",
        "—none",
        "—none",
        "exch-80",
      ],
      [
        "May 30 13:30:00",
        "—none",
        "—none",
        "refused",
        "—none",
        "—none",
        "—none",
        "server busy",
        "—none",
        "exch-12",
      ],
    ]);
  });

  it("draws the chart's mark before a call the chart marks, and none before another", async () => {
    answer(ENDED_CALLS);
    await renderPage();

    expect(
      rows().map(
        (row) =>
          row.querySelector("[data-mark]")?.getAttribute("data-mark") ?? null
      )
    ).toEqual([null, "reject", "terminate", "errors"]);
    expect(
      rows().map((row) =>
        [...row.querySelectorAll("svg > *")].map((shape) => shape.tagName)
      )
    ).toEqual([[], ["circle"], ["rect"], ["path"]]);
  });

  it("links a call's session to the session's page by its number, and a call with none to nothing", async () => {
    answer(
      holding([
        sampleCall(),
        sessionCall(),
        sessionCall({ number: 2, session_number: null }),
        refusedCall(),
      ])
    );
    const router = await renderPage();

    expect(
      rows().map(
        (row) => within(row).queryByRole("link")?.getAttribute("href") ?? null
      )
    ).toEqual(["/sessions/3", "/sessions/2", null, null]);
    // a dash for who made the call says why, and a name has no such hover
    expect(
      rows().map(
        (row) =>
          within(row).queryAllByTitle(
            "The server couldn't tell who made this call"
          ).length
      )
    ).toEqual([0, 0, 0, 2]);
    expect(rows().map((row) => row.getAttribute("href"))).toEqual([
      null,
      null,
      null,
      null,
    ]);

    fireEvent.click(within(rows()[1]!).getByRole("link"));
    await settle();

    expect(router.state.location.pathname).toBe("/sessions/2");
  });

  it("opens a call's own page from its row, by a click or by Enter", async () => {
    answer(ENDED_CALLS);
    const router = await renderPage();

    fireEvent.click(rows()[1]!);
    await settle();
    expect(router.state.location.pathname).toBe("/calls/3");

    await router.navigate("/calls");
    await settle();
    // the grid opens the row a click chose
    fireEvent.click(rows()[3]!, { metaKey: true });
    fireEvent.keyDown(table(), { key: "Enter" });
    await settle();

    expect(router.state.location.pathname).toBe("/calls/1");
  });

  it("opens nothing on the click that ends a selection of a row's text", async () => {
    answer(ENDED_CALLS);
    const router = await renderPage();
    const row = rows()[1]!;

    // as a drag across the call's id leaves it
    window.getSelection()?.selectAllChildren(row.lastElementChild!);
    fireEvent.click(row);
    await settle();

    expect(router.state.location.pathname).toBe("/calls");
  });

  it("leaves Enter on a call's session link to the browser, and doesn't open the row's call for it", async () => {
    answer(holding([sessionCall()]));
    const router = await renderPage();
    // the row is the one selected, as after a click on it or the arrow keys
    fireEvent.keyDown(table(), { key: "ArrowDown" });
    const link = within(rows()[0]!).getByRole("link");

    // The link is reached by Tab, and the grid doesn't cancel its Enter.
    expect(link.tabIndex).toBe(0);
    expect(fireEvent.keyDown(link, { key: "Enter" })).toBe(true);
    await settle();

    expect(router.state.location.pathname).toBe("/calls");
  });

  it("says so where the server left out a part of a sample's name or the call's id", async () => {
    answer(
      holding([sampleCall({ task: null, sample_id: null, call_id: null })])
    );
    await renderPage();

    const [row] = rows();
    expect(row && cells(row)).toEqual([
      "Jun 1 15:45:07",
      "eval",
      "task name hidden · id hidden · epoch 1",
      "proceed",
      "—none",
      "—none",
      "0.12",
      "—none",
      "2.4s",
      "—none",
    ]);
  });

  it("says how each call ended in one column, which its filter picks by", async () => {
    answer(
      holding([
        sampleCall({
          number: 5,
          mark: "reject",
          rejected_steps: 1,
          stopped_at: "tool_call",
          decided_by: "gate",
        }),
        sampleCall({
          number: 7,
          mark: "reject",
          rejected_steps: 2,
          stopped_at: "tool_call",
          decided_by: "gate",
        }),
        sessionCall(),
        refusedCall({ stage: "model_input" }),
        refusedCall({ number: 8, reason: "cut_off", mark: null }),
        sampleCall({ number: 6 }),
      ])
    );
    await renderPage();

    expect(rows().map((row) => cells(row).slice(3, 6))).toEqual([
      ["check rejected", "Tool calls", "gate"],
      ["2 checks rejected", "Tool calls", "gate"],
      ["reject", "Tool calls", "gate"],
      // for a refused call, the last step started
      ["refused", "Model input", "—none"],
      ["not judged", "—none", "—none"],
      ["proceed", "—none", "—none"],
    ]);

    // one or many, a call that continued past rejected steps is one choice
    filterOutcome("check rejected");
    expect(rows().map((row) => cells(row)[3])).toEqual([
      "check rejected",
      "2 checks rejected",
    ]);
    expect(within(footer()).getByText("Showing 2 of 6 calls")).toBeTruthy();
    expect(within(footer()).queryByRole("group", { name: "Show" })).toBeNull();
  });

  it("asks of the Outcome filter which it is, and never whether it is blank", async () => {
    answer(ENDED_CALLS);
    await renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Filter Outcome" }));

    expect(
      Array.from(
        screen.getByLabelText("Filter operator").querySelectorAll("option")
      ).map((option) => option.textContent)
    ).toEqual(["Equals", "Not equal", "In", "Not in"]);
  });

  it("sorts by outcome from a call that continued to one not judged", async () => {
    answer(
      holding([
        refusedCall({ number: 11, reason: "judging_timeout" }),
        refusedCall(),
        sessionCall({ outcome: "terminate", mark: "terminate" }),
        sampleCall(),
        sessionCall({ number: 9 }),
      ])
    );
    await renderPage();
    const outcome = within(table())
      .getAllByRole("columnheader")
      .find((cell) => cell.textContent.trim() === "Outcome");

    fireEvent.click(within(outcome!).getByRole("button", { name: "Outcome" }));

    expect(rows().map((row) => cells(row)[3])).toEqual([
      "proceed",
      "reject",
      "terminate",
      "refused",
      "error",
    ]);

    filterOutcome("refused");
    expect(rows().map((row) => cells(row)[3])).toEqual(["refused"]);
  });

  it("has its sort and filters as they were left on coming back from a call's page or another tab", async () => {
    answer(
      holding([
        refusedCall(),
        sessionCall({ outcome: "terminate", mark: "terminate" }),
        sampleCall(),
        sessionCall({ number: 9 }),
      ])
    );
    const router = await renderPage();
    const outcome = () =>
      within(table())
        .getAllByRole("columnheader")
        .find((cell) => cell.textContent.trim() === "Outcome");
    const outcomes = () => rows().map((row) => cells(row)[3]);
    const sorted = ["proceed", "reject", "terminate", "refused"];

    fireEvent.click(
      within(outcome()!).getByRole("button", { name: "Outcome" })
    );
    expect(outcomes()).toEqual(sorted);

    fireEvent.click(rows()[0]!);
    await settle();
    expect(router.state.location.pathname).toMatch(/^\/calls\/\d+$/);
    await router.navigate(-1);
    await settle();

    expect(router.state.location.pathname).toBe("/calls");
    expect(outcomes()).toEqual(sorted);
    expect(outcome()!.getAttribute("aria-sort")).toBe("ascending");

    filterOutcome("terminate");
    expect(outcomes()).toEqual(["terminate"]);

    await router.navigate("/sessions");
    await settle();
    await router.navigate("/calls");
    await settle();

    expect(outcomes()).toEqual(["terminate"]);
    expect(within(footer()).getByText("Showing 1 of 4 calls")).toBeTruthy();
    expect(outcome()!.getAttribute("aria-sort")).toBe("ascending");
  });

  it("says why a call was not judged in words, and that the server gave no reason where it gave none", async () => {
    answer(
      holding([
        refusedCall({ reason: "judging_timeout" }),
        refusedCall({ number: 8, reason: "other" }),
      ])
    );
    await renderPage();

    expect(rows().map((row) => [cells(row)[3], cells(row)[7]])).toEqual([
      ["error", "judging timed out"],
      ["refused", "no reason given"],
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Filter Reason" }));
    fireEvent.change(screen.getByLabelText("Filter value"), {
      target: { value: "judging timed out" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(within(footer()).getByText("Showing 1 of 2 calls")).toBeTruthy();
  });

  it("says how many it lists of how many have ended", async () => {
    answer(holding([sampleCall(), sessionCall()], 1_234));
    await renderPage();

    expect(within(footer()).getByText("Latest 2 of 1,234 calls")).toBeTruthy();
  });

  it("says how many older calls the sentinel stopped it lists after the latest", async () => {
    // the server holds its latest calls, and for longer those it stopped
    answer({
      ...holding(
        [
          sampleCall({ number: 9 }),
          sessionCall({ number: 8 }),
          sessionCall({ number: 3, outcome: "reject", mark: "reject" }),
        ],
        9
      ),
      capacity: 2,
      stopped_total: 1,
    });
    await renderPage();

    expect(
      within(footer()).getByText(
        "Latest 2 of 9 calls, and 1 older one the sentinel rejected or stopped"
      )
    ).toBeTruthy();
  });

  it("says no call has ended where there is none to list, with no grid", async () => {
    answer(holding([]));
    await renderPage();

    expect(
      within(card()).getByText("No calls have ended since the server started.")
    ).toBeTruthy();
    expect(within(card()).queryByRole("grid")).toBeNull();
  });

  it("refuses an answer that is not the shape it expects", async () => {
    answer({ malformed: { ...ENDED_CALLS, calls: [{ number: 1 }] } });
    await renderPage();
    await advance(POLL_MS);

    expect(
      within(card()).getByText("Couldn't load the recent calls.")
    ).toBeTruthy();
  });

  it("puts a call that has ended since at the top when the server next answers", async () => {
    answer(holding([sessionCall()]), holding([sampleCall(), sessionCall()], 2));
    await renderPage();
    expect(rows().map((row) => cells(row)[9])).toEqual(["exch-81"]);

    await advance(POLL_MS);

    expect(rows().map((row) => cells(row)[9])).toEqual(["Jx3mT9", "exch-81"]);
  });

  it("keeps a sort and a column's filter, and another's with it, as calls end", async () => {
    const slow = sampleCall({ number: 7, judging_time: 9, call_id: "slow" });
    const quick = sessionCall({
      number: 8,
      judging_time: 0.1,
      call_id: "quick",
      outcome: "proceed",
      mark: null,
    });
    const unjudged = refusedCall({ number: 9, call_id: "unjudged" });
    const later = sessionCall({
      number: 10,
      judging_time: 3,
      call_id: "later",
    });
    const latest = sessionCall({
      number: 11,
      judging_time: 1,
      call_id: "latest",
    });
    answer(
      holding([unjudged, quick, slow]),
      holding([later, unjudged, quick, slow], 4),
      holding([latest, later, unjudged, quick, slow], 5)
    );
    await renderPage();
    const ids = () => rows().map((row) => cells(row)[9]);
    const judging = within(table())
      .getAllByRole("columnheader")
      .find((cell) => cell.textContent.trim() === "Judging time");

    // by seconds, not by "100ms" and "9.0s" as text; a call not judged is last
    fireEvent.click(
      within(judging!).getByRole("button", { name: "Judging time" })
    );
    fireEvent.click(
      within(judging!).getByRole("button", { name: "Judging time" })
    );
    expect(ids()).toEqual(["slow", "quick", "unjudged"]);

    await advance(POLL_MS);
    expect(ids()).toEqual(["slow", "later", "quick", "unjudged"]);

    fireEvent.click(
      within(judging!).getByRole("button", { name: "Filter Judging time" })
    );
    fireEvent.change(screen.getByLabelText("Filter operator"), {
      target: { value: "<" },
    });
    fireEvent.change(screen.getByLabelText("Filter value"), {
      target: { value: "5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(ids()).toEqual(["later", "quick"]);

    filterOutcome("reject");
    expect(ids()).toEqual(["later"]);
    expect(within(footer()).getByText("Showing 1 of 4 calls")).toBeTruthy();

    await advance(POLL_MS);
    expect(ids()).toEqual(["later", "latest"]);
    expect(within(footer()).getByText("Showing 2 of 5 calls")).toBeTruthy();
  });
});
