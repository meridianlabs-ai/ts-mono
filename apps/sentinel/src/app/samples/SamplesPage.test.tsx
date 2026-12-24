// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { http, HttpResponse, JsonBodyType } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiServer } from "../../api/api-server";
import { App } from "../../App";
import {
  CONFIGURATION,
  NOW,
  RUNS,
  sampleRun,
  sessionRun,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { RunsResponse, SeenRun } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

import { judgingTotal } from "./samples";

type Answer = RunsResponse | "down" | "hang" | { malformed: JsonBodyType };

// Answers each request for the rows with the next entry, repeating the last.
const answer = (...answers: Answer[]) => {
  let asked = 0;
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/runs", () => {
      const next = answers[Math.min(asked++, answers.length - 1)];
      if (next === "hang") return new Promise<never>(() => undefined);
      if (next === "down" || next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json(next.malformed);
      return HttpResponse.json<RunsResponse>(next);
    })
  );
};

const holding = (runs: SeenRun[], total = runs.length): RunsResponse => ({
  ...RUNS,
  total,
  runs,
});

const renderPage = async () => {
  const router = createMemoryRouter(routes, { initialEntries: ["/samples"] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
};

const card = () => screen.getByRole("region", { name: "Samples & sessions" });
const table = () => within(card()).getByRole("table");
const rows = () => within(table()).getAllByRole("row").slice(1);
const cells = (row: HTMLElement) => [
  within(row).getByRole("rowheader").textContent,
  ...within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent),
];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  vi.stubGlobal("ResizeObserver", ImmediateResizeObserver);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the Samples & sessions page", () => {
  it("is the page its tab marks as current", async () => {
    answer(RUNS);
    await renderPage();

    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(
      nav
        .getByRole("link", { name: "Samples & sessions" })
        .getAttribute("aria-current")
    ).toBe("page");
  });

  it("lists each sample and session in the server's order, with what the server sent of it", async () => {
    answer(RUNS);
    await renderPage();

    expect(
      within(table())
        .getAllByRole("columnheader")
        .map((th) => th.textContent)
    ).toEqual([
      "Sample / session",
      "Client",
      "Eval",
      "Attempt",
      "Calls",
      "Rejected",
      "Errors",
      "Judging",
      "Last call",
      "State",
    ]);
    expect(rows().map(cells)).toEqual([
      [
        "weather_report · 4 · epoch 1",
        "eval",
        "7Hq2vN4mK",
        "1",
        "18",
        "0",
        "0",
        "1m 31s",
        "Jun 1 15:45:07",
        "open",
      ],
      [
        "opening:997d1260",
        "agent",
        "—none",
        "—none",
        "57",
        "9",
        "2",
        "4m 48s",
        "Jun 1 15:44:30",
        "terminated",
      ],
      [
        "session:4be19c02",
        "agent",
        "—none",
        "—none",
        "142",
        "3",
        "0",
        "450ms",
        "May 30 13:30:00",
        "open",
      ],
    ]);
  });

  it("gives the year of a row's last call in a hover tip", async () => {
    answer(holding([sampleRun()]));
    await renderPage();

    const last = within(rows()[0]!).getAllByRole("cell")[7];
    expect(last?.getAttribute("title")).toBe("Jun 1, 2026 15:45:07");
  });

  it("says so where the server left out a part of a sample's name, or its eval", async () => {
    answer(
      holding([sampleRun({ task: null, sample_id: null, eval_id: null })])
    );
    await renderPage();

    expect(cells(rows()[0]!).slice(0, 3)).toEqual([
      "task not shown · id not shown · epoch 1",
      "eval",
      "id not shown",
    ]);
  });

  it("says a sample its eval ended is finished", async () => {
    answer(holding([sampleRun({ state: "finished" })]));
    await renderPage();

    expect(cells(rows()[0]!)[9]).toBe("finished");
  });

  it("says how many it lists of how many there have been", async () => {
    answer(holding([sampleRun(), sessionRun()], 1_234));
    await renderPage();

    expect(
      within(card()).getByText(
        "The latest 2 of 1,234 samples and sessions. One with no call for longest makes way for a new one."
      )
    ).toBeTruthy();
  });

  it("says nothing of how many it lists while it lists them all", async () => {
    answer(RUNS);
    await renderPage();

    expect(within(card()).queryByText(/^The latest/)).toBeNull();
  });

  it("says no call has ended where there is none to list, with no table", async () => {
    answer(holding([]));
    await renderPage();

    expect(
      within(card()).getByText(
        "No call has ended since the server started, so there is no sample or session to list yet."
      )
    ).toBeTruthy();
    expect(within(card()).queryByRole("table")).toBeNull();
  });

  it("is busy, with placeholder rows, until the first answer", async () => {
    answer("hang");
    await renderPage();

    expect(card().getAttribute("aria-busy")).toBe("true");
    expect(within(table()).queryAllByRole("row")).toHaveLength(1);
  });

  it("says they could not be read when the first answer fails", async () => {
    answer("down");
    await renderPage();
    await advance(POLL_MS);

    expect(
      within(card()).getByText("The samples and sessions could not be read.")
    ).toBeTruthy();
  });

  it("refuses an answer that is not the shape it expects", async () => {
    answer({ malformed: { ...RUNS, runs: [{ number: 1 }] } });
    await renderPage();
    await advance(POLL_MS);

    expect(
      within(card()).getByText("The samples and sessions could not be read.")
    ).toBeTruthy();
  });

  it("moves a row to the top, with its new totals, when the server next answers", async () => {
    const session = sessionRun({ number: 1 });
    answer(
      holding([sampleRun({ number: 2 }), session]),
      holding([{ ...session, calls: 58 }, sampleRun({ number: 2 })])
    );
    await renderPage();
    expect(rows().map((row) => cells(row)[4])).toEqual(["18", "57"]);

    await advance(POLL_MS);

    expect(rows().map((row) => cells(row)[4])).toEqual(["58", "18"]);
  });

  it("keeps the last rows, and says they are old, when an update fails", async () => {
    answer(RUNS, "down");
    await renderPage();

    await advance(POLL_MS);

    expect(rows()).toHaveLength(3);
    expect(
      within(card()).getByText(
        "These samples and sessions are from before the last update failed."
      )
    ).toBeTruthy();
  });
});

describe("judging time added up", () => {
  it.each([
    [0, "0s"],
    [0.45, "450ms"],
    [12.3, "12s"],
    [59.99, "60s"],
    [60, "1m 0s"],
    [91.4, "1m 31s"],
    [3599.9, "59m 59s"],
    [7_450, "2h 4m"],
  ])("writes %d seconds as %s", (seconds, written) => {
    expect(judgingTotal(seconds)).toBe(written);
  });
});
