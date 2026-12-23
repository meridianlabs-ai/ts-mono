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
  calls as callsAnswer,
  CONFIGURATION,
  DECISIONS,
  ENDPOINTS,
  IN_FLIGHT,
  MODEL_ROLES,
  monitor,
  MONITORS,
  NOW,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { MonitorInfo, MonitorsResponse } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

type Answer = MonitorsResponse | "down" | "hang" | { malformed: JsonBodyType };

// Answers each monitors request with the next entry, repeating the last.
const answer = (...answers: Answer[]) => {
  let asked = 0;
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/in-flight", () => HttpResponse.json(IN_FLIGHT)),
    http.get("*/api/calls", () => HttpResponse.json(callsAnswer())),
    http.get("*/api/model-roles", () => HttpResponse.json(MODEL_ROLES)),
    http.get("*/api/endpoints", () => HttpResponse.json(ENDPOINTS)),
    http.get("*/api/decisions", () => HttpResponse.json(DECISIONS)),
    http.get("*/api/monitors", () => {
      const next = answers[Math.min(asked++, answers.length - 1)];
      if (next === "hang") return new Promise<never>(() => undefined);
      if (next === "down" || next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json(next.malformed);
      return HttpResponse.json<MonitorsResponse>(next);
    })
  );
  return () => asked;
};

const withRows = (...monitors: MonitorInfo[]): MonitorsResponse => ({
  since: MONITORS.since,
  monitors,
});

const later = withRows(
  monitor("refusal_check", {
    registry_name: "my_monitors/refusal_check",
    reported: 2,
    working_p50: 1,
    working_p95: 2,
    mean_score: 0.5,
    scores: [0, 0, 0, 0, 0, 2, 0, 0, 0, 0],
  })
);

const renderOverview = async () => {
  const router = createMemoryRouter(routes, { initialEntries: ["/overview"] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
};

const card = () => screen.getByRole("region", { name: "Monitors" });
const table = () => within(card()).getByRole("table");
const headers = () =>
  within(table())
    .getAllByRole("columnheader")
    .map((th) => th.textContent);
const rows = () => within(table()).getAllByRole("row").slice(1);
const rowOf = (name: string) => {
  const found = rows().filter((row) =>
    within(row).queryByText(name, { exact: true })
  );
  if (found.length !== 1) throw new Error(`${found.length} rows for ${name}`);
  return found[0]!;
};
// A cell's text, as read on screen: an SVG's titles are tooltips, not text.
const shownText = (cell: Element): string => {
  const copy = cell.cloneNode(true);
  if (!(copy instanceof Element)) return "";
  copy.querySelectorAll("title").forEach((title) => title.remove());
  return copy.textContent;
};
// The row's cells by column, as text.
const cells = (row: HTMLElement): Record<string, string> => {
  const names = headers();
  const values = [...row.children].map(shownText);
  return Object.fromEntries(names.map((name, i) => [name, values[i] ?? ""]));
};
const cellOf = (row: HTMLElement, column: string): HTMLElement => {
  const cell = row.children[headers().indexOf(column)];
  if (!(cell instanceof HTMLElement)) throw new Error(`no ${column} cell`);
  return cell;
};
const histogram = (row: HTMLElement) =>
  within(cellOf(row, "Scores")).getByRole("img");
const bars = (row: HTMLElement) =>
  [...histogram(row).querySelectorAll("[data-bin]")].map((bar) => ({
    count: Number(bar.getAttribute("data-count")),
    title: bar.querySelector("title")?.textContent,
    drawn: bar.querySelectorAll("rect").length === 2,
  }));
const footer = () => screen.getByRole("contentinfo");
const refresh = () =>
  within(within(footer()).getByRole("group", { name: "Refresh" }));
const nextPoll = () => advance(POLL_MS);

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ImmediateResizeObserver);
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the monitors table", () => {
  it("shows a row's figures under each column", async () => {
    answer(MONITORS);
    await renderOverview();
    expect(headers()).toEqual([
      "Monitor",
      "Stage",
      "Runs",
      "Failed",
      "Abstained",
      "Cancelled",
      "p50",
      "p95",
      "Mean score",
      "Scores",
      "Last failure",
    ]);
    const row = rowOf("refusal_check");
    expect(cells(row)).toEqual({
      Monitor: "refusal_checkmy_monitors/refusal_check",
      Stage: "model_output",
      Runs: "1,230",
      Failed: "3",
      Abstained: "40",
      Cancelled: "7",
      p50: "420ms",
      p95: "1.9s",
      "Mean score": "0.81",
      Scores: "",
      "Last failure": "TimeoutError · 16:57",
    });
    expect(within(row).getByRole("rowheader").getAttribute("title")).toBe(
      "refusal_check"
    );
  });

  it("keeps the server's order", async () => {
    answer(withRows(monitor("zeta"), monitor("alpha"), monitor("mid")));
    await renderOverview();
    expect(
      rows().map((row) => within(row).getByRole("rowheader").textContent)
    ).toEqual(["zeta", "alpha", "mid"]);
  });

  it("marks failures only where there are some", async () => {
    answer(
      withRows(
        monitor("flaky", {
          reported: 1,
          failed: 2,
          mean_score: 0.5,
          working_p50: 1,
          working_p95: 1,
          scores: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0],
          last_failure: { exception: "ValueError", at: "2026-06-01T11:00:00Z" },
        }),
        monitor("steady", { reported: 4, working_p50: 1, working_p95: 1 })
      )
    );
    await renderOverview();
    expect(cellOf(rowOf("flaky"), "Failed").getAttribute("data-state")).toBe(
      "failed"
    );
    expect(cellOf(rowOf("steady"), "Failed").getAttribute("data-state")).toBe(
      "none"
    );
  });

  it("shows dashes for figures there are none of", async () => {
    answer(withRows(monitor("abstainer", { abstained: 3 })));
    await renderOverview();
    const shown = cells(rowOf("abstainer"));
    expect(shown.p50).toBe("—none");
    expect(shown.p95).toBe("—none");
    expect(shown["Mean score"]).toBe("—none");
    expect(shown["Last failure"]).toBe("—none");
  });

  it("shows a monitor that never ran with zeros and dashes", async () => {
    answer(withRows(monitor("idle", { stage: "tool_result" })));
    await renderOverview();
    expect(cells(rowOf("idle"))).toMatchObject({
      Stage: "tool_result",
      Runs: "0",
      Failed: "0",
      Abstained: "0",
      Cancelled: "0",
      p50: "—none",
      "Mean score": "—none",
      "Last failure": "—none",
    });
    expect(histogram(rowOf("idle")).getAttribute("aria-label")).toBe(
      "No scores"
    );
  });

  it("tells apart two instances of one name by their paths", async () => {
    answer(
      withRows(
        monitor("suspicion", { path: "outer/suspicion" }),
        monitor("suspicion", { path: "outer/inner/suspicion" }),
        monitor("pair", { path: "pair", stage: "model_input" }),
        monitor("pair", { path: "pair", stage: "model_output" })
      )
    );
    await renderOverview();
    const monitors = rows().map(
      (row) => within(row).getByRole("rowheader").textContent
    );
    expect(monitors).toEqual([
      "suspicionat outer/suspicion",
      "suspicionat outer/inner/suspicion",
      "pair",
      "pair",
    ]);
  });

  it("says a sentinel with no monitors decides by itself, and where to look", async () => {
    answer(withRows());
    await renderOverview();
    expect(within(card()).queryByRole("table")).toBeNull();
    expect(card().textContent).toMatch(/runs no monitors.*Decisions/);
  });

  it("says, in local time, that the counts are since the server started", async () => {
    answer(MONITORS);
    await renderOverview();
    const since = within(card()).getByText(/Since the server started/);
    expect(since.textContent).toBe(
      "Since the server started at 14:30 · 3h 0m ago"
    );
    expect(since.querySelector("time")?.getAttribute("title")).toBe(
      "Jun 1 2026 09:00:00 UTC"
    );
  });

  it("can be scrolled by keyboard, as a named region, where it overflows", async () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(1180);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(360);
    answer(MONITORS);
    await renderOverview();
    const scroller = within(card()).getByRole("region", {
      name: "Monitors table, counted since the server started",
    });
    expect(scroller.contains(table())).toBe(true);
    scroller.focus();
    expect(document.activeElement).toBe(scroller);
  });

  it("adds no keyboard stop where the table fits", async () => {
    answer(MONITORS);
    await renderOverview();
    expect(within(card()).queryByRole("region")).toBeNull();
    expect(table().parentElement?.hasAttribute("tabindex")).toBe(false);
  });
});

describe("the score histogram", () => {
  it("draws ten bars, each with its range and count", async () => {
    answer(MONITORS);
    await renderOverview();
    const row = rowOf("refusal_check");
    expect(histogram(row).getAttribute("aria-label")).toBe(
      "1,180 scores, most between 0.8 and 1.0"
    );
    const drawn = bars(row);
    expect(drawn.map((bar) => bar.count)).toEqual(MONITORS.monitors[0]!.scores);
    expect(drawn[0]?.title).toBe("0.0–0.1: 10 scores");
    expect(drawn[9]?.title).toBe("0.9–1.0: 400 scores");
    expect(drawn.every((bar) => bar.drawn)).toBe(true);
  });

  it.each([
    [
      "one score",
      [0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
      "1 score, between 0.3 and 0.4",
    ],
    [
      "one bin with the most",
      [0, 1, 5, 2, 0, 0, 0, 0, 0, 0],
      "8 scores, most between 0.2 and 0.3",
    ],
    [
      "adjacent bins tied for the most",
      [0, 0, 0, 0, 0, 0, 1, 3, 3, 3],
      "10 scores, most between 0.7 and 1.0",
    ],
    [
      "bins apart tied for the most",
      [4, 0, 1, 0, 4, 4, 0, 0, 0, 4],
      "17 scores, most between 0.0 and 0.1, between 0.4 and 0.6 and between 0.9 and 1.0",
    ],
  ])("sums up %s in words", async (_, scores, text) => {
    const total = scores.reduce((sum, n) => sum + n, 0);
    answer(
      withRows(monitor("m", { reported: total, mean_score: 0.5, scores }))
    );
    await renderOverview();
    expect(histogram(rowOf("m")).getAttribute("aria-label")).toBe(text);
  });

  it("draws no bars where no score was counted", async () => {
    answer(withRows(monitor("quiet", { abstained: 2 })));
    await renderOverview();
    const drawn = bars(rowOf("quiet"));
    expect(drawn).toHaveLength(10);
    expect(drawn.some((bar) => bar.drawn)).toBe(false);
    expect(drawn[3]?.title).toBe("0.3–0.4: 0 scores");
  });

  it("notes scores outside 0 to 1", async () => {
    answer(
      withRows(
        monitor("wide", {
          reported: 5,
          mean_score: 0.8,
          scores: [1, 0, 0, 0, 0, 0, 0, 0, 0, 4],
          out_of_range: 3,
        }),
        monitor("narrow", {
          reported: 1,
          mean_score: 0.5,
          scores: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0],
        })
      )
    );
    await renderOverview();
    const scores = cellOf(rowOf("wide"), "Scores");
    const note =
      "3 scores outside 0–1: counted at the nearer end, or left out if not a number";
    expect(histogram(rowOf("wide")).getAttribute("aria-label")).toBe(
      `5 scores, most between 0.9 and 1.0; ${note}`
    );
    expect(within(scores).getByTitle(note).textContent).toBe("3 outside 0–1");
    expect(cells(rowOf("narrow")).Scores).toBe("");
  });
});

describe("the last failure", () => {
  it.each([
    ["earlier today", "2026-06-01T11:27:00Z", "16:57"],
    ["just after local midnight", "2026-05-31T18:45:00Z", "00:15"],
    ["on another day", "2026-05-30T20:00:00Z", "May 31, 01:30"],
  ])("shows a failure %s at its local time", async (_, at, shown) => {
    answer(
      withRows(
        monitor("flaky", {
          failed: 1,
          last_failure: { exception: "TimeoutError", at },
        })
      )
    );
    await renderOverview();
    const cell = cellOf(rowOf("flaky"), "Last failure");
    expect(cell.textContent).toBe(`TimeoutError · ${shown}`);
    expect(cell.querySelector("time")?.getAttribute("title")).toContain(at);
  });

  it("keeps a long class name whole in its title", async () => {
    const exception = `${"VeryLong".repeat(12)}Error`;
    answer(
      withRows(
        monitor("flaky", {
          failed: 1,
          last_failure: { exception, at: "2026-06-01T11:27:00Z" },
        })
      )
    );
    await renderOverview();
    const cell = cellOf(rowOf("flaky"), "Last failure");
    expect(within(cell).getByText(exception).getAttribute("title")).toBe(
      exception
    );
  });
});

describe("polling", () => {
  it("shows placeholder rows until the first answer", async () => {
    answer("hang");
    await renderOverview();
    expect(card().getAttribute("aria-busy")).toBe("true");
    expect(table().querySelectorAll("tbody tr")).toHaveLength(3);
    expect(within(table()).queryByRole("rowheader")).toBeNull();
  });

  it("updates the rows on each poll", async () => {
    answer(MONITORS, later);
    await renderOverview();
    expect(cells(rowOf("refusal_check")).Runs).toBe("1,230");
    await nextPoll();
    expect(cells(rowOf("refusal_check")).Runs).toBe("2");
  });

  it("stops while Paused and fetches at once on returning to Live", async () => {
    const asked = answer(MONITORS, later);
    await renderOverview();
    fireEvent.click(refresh().getByRole("button", { name: "Paused" }));
    await nextPoll();
    await nextPoll();
    expect(asked()).toBe(1);
    expect(cells(rowOf("refusal_check")).Runs).toBe("1,230");

    fireEvent.click(refresh().getByRole("button", { name: "Live" }));
    await settle();
    expect(asked()).toBe(2);
    expect(cells(rowOf("refusal_check")).Runs).toBe("2");
  });
});

describe("when the monitors can't be read", () => {
  it("keeps the last rows, marked out of date, until a poll succeeds", async () => {
    answer(MONITORS, "down", later);
    await renderOverview();
    await nextPoll();
    expect(cells(rowOf("refusal_check")).Runs).toBe("1,230");
    expect(
      within(card()).getByText(/before the last update failed/)
    ).toBeTruthy();
    expect(within(footer()).getByText("Update failed")).toBeTruthy();
    expect(within(footer()).getByRole("status").textContent).toBe(
      "Update failed"
    );

    await nextPoll();
    expect(cells(rowOf("refusal_check")).Runs).toBe("2");
    expect(
      within(card()).queryByText(/before the last update failed/)
    ).toBeNull();
  });

  it("says so in the card when it has never had rows", async () => {
    answer("down");
    await renderOverview();
    expect(card().getAttribute("aria-busy")).toBe("false");
    expect(within(card()).queryByRole("table")).toBeNull();
    expect(
      within(card()).getByText("The monitors could not be read.")
    ).toBeTruthy();
    expect(within(footer()).getByText("Update failed")).toBeTruthy();
  });

  const row = MONITORS.monitors[0]!;
  it.each([
    ["runs that are not the sum of their parts", { ...row, runs: 5 }],
    ["nine score bins", { ...row, scores: row.scores.slice(1) }],
  ])("treats an answer with %s as unreadable", async (_, bad) => {
    answer({ malformed: { since: MONITORS.since, monitors: [bad] } });
    await renderOverview();
    expect(
      within(card()).getByText("The monitors could not be read.")
    ).toBeTruthy();
    expect(within(footer()).getByText("Update failed")).toBeTruthy();
  });
});
