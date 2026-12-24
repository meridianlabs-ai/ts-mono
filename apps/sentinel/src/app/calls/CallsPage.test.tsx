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
};

const card = () => screen.getByRole("region", { name: "Recent calls" });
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
      "Sample / session",
      "Client",
      "Attempt",
      "Stage",
      "Outcome",
      "Reason",
      "Judging time",
      "Call",
    ]);
    expect(rows().map(cells)).toEqual([
      [
        "Jun 1 15:45:07",
        "weather_report · 4 · epoch 1",
        "eval",
        "2",
        "tool_call",
        "proceed",
        "—none",
        "2.4s",
        "Jx3mT9",
      ],
      [
        "Jun 1 15:44:30",
        "opening:997d1260",
        "agent",
        "—none",
        "tool_call",
        "reject",
        "—none",
        "450ms",
        "exch-81",
      ],
      [
        "Jun 1 15:44:02",
        "session:4be19c02",
        "agent",
        "—none",
        "model_input",
        "terminate",
        "—none",
        "—none",
        "exch-80",
      ],
      [
        "May 30 13:30:00",
        "—none",
        "—none",
        "—none",
        "—none",
        "not judged (counted as an error)",
        "busy",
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
    expect(rows().map((row) => row.querySelectorAll("svg").length)).toEqual([
      0, 1, 1, 1,
    ]);
  });

  it("says so where the server left out a part of a sample's name or the call's id", async () => {
    answer(
      holding([sampleCall({ task: null, sample_id: null, call_id: null })])
    );
    await renderPage();

    const [row] = rows();
    expect(row && cells(row)).toEqual([
      "Jun 1 15:45:07",
      "task not shown · id not shown · epoch 1",
      "eval",
      "2",
      "tool_call",
      "proceed",
      "—none",
      "2.4s",
      "—none",
    ]);
  });

  it("shows only the calls the chart marks one way, with how many each choice shows", async () => {
    answer(
      holding([
        sampleCall({ number: 5, mark: "reject" }),
        sessionCall(),
        refusedCall(),
      ])
    );
    await renderPage();

    const choice = within(card()).getByRole("group", { name: "Show" });
    expect(
      within(choice)
        .getAllByRole("button")
        .map((button) => button.textContent)
    ).toEqual(["All 3", "reject 2", "terminate 0", "errors 1"]);

    fireEvent.click(within(choice).getByRole("button", { name: "reject 2" }));
    // said in words too, for someone who can't see the mark
    expect(rows().map((row) => cells(row)[5])).toEqual([
      "proceed (counted as a reject)",
      "reject",
    ]);

    fireEvent.click(
      within(choice).getByRole("button", { name: "terminate 0" })
    );
    expect(rows()).toEqual([]);
    expect(
      within(table()).getAllByText("No terminates among these calls.")
    ).not.toHaveLength(0);
  });

  it("gives no reason where the server has no word of its own for it", async () => {
    answer(holding([refusedCall({ reason: "other", mark: null })]));
    await renderPage();

    expect(rows().map((row) => cells(row).slice(5, 7))).toEqual([
      ["not judged", "—none"],
    ]);
  });

  it("says how many it lists of how many have ended", async () => {
    answer(holding([sampleCall(), sessionCall()], 1_234));
    await renderPage();

    expect(
      within(card()).getByText(
        "The latest 2 of 1,234 calls. Older ones are in the record log, where the server writes one."
      )
    ).toBeTruthy();
  });

  it("says no call has ended where there is none to list, with no table or choice", async () => {
    answer(holding([]));
    await renderPage();

    expect(
      within(card()).getByText("No call has ended since the server started.")
    ).toBeTruthy();
    expect(within(card()).queryByRole("table")).toBeNull();
    expect(within(card()).queryByRole("group", { name: "Show" })).toBeNull();
  });

  it("refuses an answer that is not the shape it expects", async () => {
    answer({ malformed: { ...ENDED_CALLS, calls: [{ number: 1 }] } });
    await renderPage();
    await advance(POLL_MS);

    expect(
      within(card()).getByText("The recent calls could not be read.")
    ).toBeTruthy();
  });

  it("puts a call that has ended since at the top when the server next answers", async () => {
    answer(holding([sessionCall()]), holding([sampleCall(), sessionCall()], 2));
    await renderPage();
    expect(rows().map((row) => cells(row)[8])).toEqual(["exch-81"]);

    await advance(POLL_MS);

    expect(rows().map((row) => cells(row)[8])).toEqual(["Jx3mT9", "exch-81"]);
  });

  it("keeps a sort and a column's filter, with the choice of mark, as calls end", async () => {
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
    const ids = () => rows().map((row) => cells(row)[8]);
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

    fireEvent.click(
      within(screen.getByRole("group", { name: "Show" })).getByRole("button", {
        name: /^reject/,
      })
    );
    expect(ids()).toEqual(["later"]);
    expect(within(card()).getByText("Showing 1 of 4 calls.")).toBeTruthy();

    await advance(POLL_MS);
    expect(ids()).toEqual(["later", "latest"]);
    expect(within(card()).getByText("Showing 2 of 5 calls.")).toBeTruthy();
  });
});
