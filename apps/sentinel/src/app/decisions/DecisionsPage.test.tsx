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
  NOW,
  RECENT_EVENTS,
  recentError,
  recentEvent,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver, stubLayout } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { RecentEvent, RecentEventsResponse } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

type Answer =
  RecentEventsResponse | "down" | "hang" | { malformed: JsonBodyType };

// Answers each request for the recent events with the next entry, repeating
// the last.
const answer = (...answers: Answer[]) => {
  let asked = 0;
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/decisions/recent", () => {
      const next = answers[Math.min(asked++, answers.length - 1)];
      if (next === "hang") return new Promise<never>(() => undefined);
      if (next === "down" || next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json(next.malformed);
      return HttpResponse.json<RecentEventsResponse>(next);
    })
  );
};

const holding = (
  events: RecentEvent[],
  total = events.length
): RecentEventsResponse => ({
  since: RECENT_EVENTS.since,
  capacity: 500,
  total,
  events,
});

const renderPage = async () => {
  const router = createMemoryRouter(routes, { initialEntries: ["/decisions"] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
  return router;
};

const card = () => screen.getByRole("region", { name: "Recent decisions" });
const footer = () => screen.getByRole("contentinfo");
const table = () => within(card()).getByRole("grid");
const rows = () => within(table()).getAllByRole("row").slice(1);
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole("gridcell")
    .map((cell) => cell.textContent);
const filterType = (value: string) => {
  const type = within(table())
    .getAllByRole("columnheader")
    .find((cell) => cell.textContent.trim() === "Type");
  if (!type) throw new Error("no Type column");
  fireEvent.click(within(type).getByRole("button", { name: "Filter Type" }));
  fireEvent.change(screen.getByLabelText("Filter value"), {
    target: { value },
  });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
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

describe("the Decisions page", () => {
  it("is the page its tab marks as current", async () => {
    answer(RECENT_EVENTS);
    await renderPage();

    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(
      nav.getByRole("link", { name: "Decisions" }).getAttribute("aria-current")
    ).toBe("page");
  });

  it("lists each event, newest first, with what the server kept of it", async () => {
    answer(RECENT_EVENTS);
    await renderPage();

    expect(
      within(table())
        .getAllByRole("columnheader")
        .map((th) => th.textContent)
    ).toEqual([
      "Time",
      "Type",
      "Reason",
      "Stage",
      "Decided by",
      "Monitors",
      "Judging time",
      "Call",
      "Details",
    ]);
    expect(rows().map((row) => cells(row).slice(1))).toEqual([
      [
        "error",
        "judging_timeout",
        "—none",
        "—none",
        "—none",
        "—none",
        "call_9",
        "not available",
      ],
      [
        "terminate",
        "—none",
        "model_output",
        "—none",
        "—none",
        "2.0ms",
        "call_7",
        "not available",
      ],
      [
        "reject",
        "—none",
        "tool_call",
        "gate",
        "gate/suspicion 0.90",
        "400ms",
        "call_1",
        "not available",
      ],
    ]);
  });

  it("shows each event's day and time, to the second, in the viewer's time zone", async () => {
    answer(holding([recentEvent({ at: "2026-06-01T10:15:07Z" })]));
    await renderPage();

    const [time] = within(rows()[0]!).getAllByRole("gridcell");
    expect(time?.textContent).toBe("Jun 1 15:45:07");
    expect(time?.getAttribute("title")).toBe("Jun 1, 2026 15:45:07");
  });

  it("gives why a call wasn't judged in its own column, and nothing where the server only says error", async () => {
    answer(holding([recentError("error"), recentError("busy", { number: 2 })]));
    await renderPage();

    expect(rows().map((row) => cells(row).slice(1, 3))).toEqual([
      ["error", "—none"],
      ["error", "busy"],
    ]);
  });

  it("shows a score that is no number as none", async () => {
    answer(
      holding([recentEvent({ monitors: [{ path: "broken", score: null }] })])
    );
    await renderPage();

    expect(cells(rows()[0]!)[5]).toBe("broken —none");
  });

  it("has no choice of kind above the grid; the Type column's filter offers the three to pick from", async () => {
    answer(RECENT_EVENTS);
    await renderPage();
    expect(screen.queryByRole("group", { name: "Show" })).toBeNull();

    const type = within(table())
      .getAllByRole("columnheader")
      .find((cell) => cell.textContent.trim() === "Type");
    fireEvent.click(within(type!).getByRole("button", { name: "Filter Type" }));

    const operator =
      screen.getByLabelText<HTMLSelectElement>("Filter operator");
    expect(operator.value).toBe("=");
    expect([...operator.options].map((option) => option.value)).toEqual([
      "=",
      "!=",
      "in",
      "not in",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Show all options" }));
    expect(
      within(screen.getByRole("listbox"))
        .getAllByRole("option")
        .map((option) => option.textContent)
    ).toEqual(["reject", "terminate", "error"]);
  });

  it("shows one type at a time through the Type column's filter, and says how many", async () => {
    answer(RECENT_EVENTS);
    await renderPage();

    filterType("terminate");

    expect(rows().map((row) => cells(row)[1])).toEqual(["terminate"]);
    expect(within(footer()).getByText("Showing 1 of 3 events")).toBeTruthy();
  });

  it("says so where a type has none among the events held", async () => {
    answer(holding([recentEvent()]));
    await renderPage();

    filterType("terminate");

    expect(rows()).toEqual([]);
    expect(
      within(table()).getAllByText("No events pass the column filters.")
    ).not.toHaveLength(0);
  });

  it("says how many it holds of how many there have been", async () => {
    answer(
      holding(
        [recentEvent({ number: 1_234 }), recentEvent({ number: 1_233 })],
        1_234
      )
    );
    await renderPage();

    expect(within(footer()).getByText("Latest 2 of 1,234 events")).toBeTruthy();
  });

  it("says nothing of how many it holds while it holds them all", async () => {
    answer(RECENT_EVENTS);
    await renderPage();

    expect(within(card()).queryByText(/^The latest \d/)).toBeNull();
  });

  it("says a server with none has none, with no table and no filter", async () => {
    answer(holding([]));
    await renderPage();

    expect(
      within(card()).getByText(
        "No rejects, terminates or errors since the server started."
      )
    ).toBeTruthy();
    expect(within(card()).queryByRole("table")).toBeNull();
    expect(screen.queryByRole("group", { name: "Show" })).toBeNull();
  });

  it("is busy, with placeholder rows, until the first answer", async () => {
    answer("hang");
    await renderPage();

    expect(card().getAttribute("aria-busy")).toBe("true");
    expect(within(table()).queryAllByRole("row")).toHaveLength(1);
  });

  it("says the events could not be read when the first answer fails", async () => {
    answer("down");
    await renderPage();
    await advance(POLL_MS);

    expect(
      within(card()).getByText("The recent decisions could not be read.")
    ).toBeTruthy();
  });

  it("refuses an answer that is not the shape it expects", async () => {
    answer({ malformed: { ...RECENT_EVENTS, events: [{ kind: "reject" }] } });
    await renderPage();
    await advance(POLL_MS);

    expect(
      within(card()).getByText("The recent decisions could not be read.")
    ).toBeTruthy();
  });

  it("shows a new event when the server next answers", async () => {
    answer(
      holding([recentEvent()]),
      holding([recentError("busy", { number: 2 }), recentEvent()])
    );
    await renderPage();
    expect(rows()).toHaveLength(1);

    await advance(POLL_MS);

    expect(rows().map((row) => cells(row).slice(1, 3))).toEqual([
      ["error", "busy"],
      ["reject", "—none"],
    ]);
  });

  it("keeps the type filtered to as new events arrive", async () => {
    answer(
      holding([recentEvent()]),
      holding([
        recentEvent({ number: 3, call_id: "call_3" }),
        recentError("busy", { number: 2 }),
        recentEvent(),
      ])
    );
    await renderPage();
    filterType("reject");

    await advance(POLL_MS);

    expect(rows().map((row) => cells(row)[7])).toEqual(["call_3", "call_1"]);
    expect(within(footer()).getByText("Showing 2 of 3 events")).toBeTruthy();
  });

  it("opens its call's page from an event's row, which is a link, once the call has ended and while the server holds it", async () => {
    answer(
      holding([
        recentEvent({ number: 2, call_number: 7 }),
        recentEvent({ number: 1 }),
      ])
    );
    const router = await renderPage();

    expect(rows().map((row) => row.getAttribute("href"))).toEqual([
      "#/calls/7",
      null,
    ]);
    // the Details column says which rows open a page
    expect(rows().map((row) => cells(row)[8])).toEqual([
      "view",
      "not available",
    ]);

    // a call still going, or one no longer kept, has no page to open: its
    // row is no link, and neither a click nor Enter on it goes anywhere
    expect(rows()[1]!.tagName).not.toBe("A");
    fireEvent.click(rows()[1]!);
    fireEvent.keyDown(table(), { key: "Enter" });
    await settle();
    expect(router.state.location.pathname).toBe("/decisions");

    fireEvent.click(rows()[0]!);
    await settle();
    expect(router.state.location.pathname).toBe("/calls/7");
  });

  it("opens nothing on the click that ends a selection of a row's text", async () => {
    answer(holding([recentEvent({ call_number: 7 })]));
    const router = await renderPage();
    const row = rows()[0]!;

    window
      .getSelection()
      ?.selectAllChildren(within(row).getAllByRole("gridcell")[7]!);
    fireEvent.click(row);
    await settle();

    expect(router.state.location.pathname).toBe("/decisions");
  });

  it("shows a dash for a call whose id the server did not keep", async () => {
    answer(holding([recentEvent({ call_id: null })]));
    await renderPage();

    expect(cells(rows()[0]!)[7]).toBe("—none");
  });

  it("keeps the last events on screen when an update fails", async () => {
    answer(RECENT_EVENTS, "down");
    await renderPage();

    await advance(POLL_MS);
    await advance(POLL_MS);

    expect(rows()).toHaveLength(3);
    expect(
      within(card()).getByText(
        "These events are from before the last update failed."
      )
    ).toBeTruthy();
  });

  it("shows no notice band", async () => {
    answer(RECENT_EVENTS);
    server.use(
      http.get("*/api/status", () =>
        HttpResponse.json({ ...STATUS, notice: "TLS certificate expires soon" })
      )
    );
    await renderPage();

    expect(screen.queryByText("TLS certificate expires soon")).toBeNull();
  });
});
