// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { http, HttpResponse, JsonBodyType } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiServer } from "../../api/api-server";
import { App } from "../../App";
import {
  CONFIGURATION,
  evalTask,
  fileTask,
  NOW,
  STATUS,
  TASKS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { HeldTask, TasksResponse } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

type Answer = TasksResponse | "down" | "hang" | { malformed: JsonBodyType };

// Answers each request for the tasks with the next entry, repeating the last.
const answer = (...answers: Answer[]) => {
  let asked = 0;
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/tasks", () => {
      const next = answers[Math.min(asked++, answers.length - 1)];
      if (next === "hang") return new Promise<never>(() => undefined);
      if (next === "down" || next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json(next.malformed);
      return HttpResponse.json<TasksResponse>(next);
    })
  );
};

const holding = (tasks: HeldTask[], total = tasks.length): TasksResponse => ({
  total,
  tasks,
});

const renderPage = async () => {
  const router = createMemoryRouter(routes, { initialEntries: ["/tasks"] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
};

const card = () => screen.getByRole("region", { name: "Tasks" });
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

describe("the Tasks page", () => {
  it("is a tab between Decisions and Configuration", async () => {
    answer(TASKS);
    await renderPage();

    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(nav.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Overview",
      "Decisions",
      "Tasks",
      "Configuration",
    ]);
    expect(
      nav.getByRole("link", { name: "Tasks" }).getAttribute("aria-current")
    ).toBe("page");
  });

  it("lists each task in the server's order, with what the server sent of it", async () => {
    answer(TASKS);
    await renderPage();

    expect(
      within(table())
        .getAllByRole("columnheader")
        .map((th) => th.textContent)
    ).toEqual([
      "Task",
      "Source",
      "Eval",
      "Samples",
      "Epochs",
      "Runs in progress",
      "Last used",
      "Expires",
    ]);
    expect(rows().map(cells)).toEqual([
      [
        "swe_fix",
        "eval",
        "7Hq2vN4mK",
        "40",
        "1",
        "6",
        "Jun 1 15:45:07",
        "1d 0h",
      ],
      [
        "web_research",
        "eval",
        "7Hq2vN4mK",
        "25",
        "2",
        "0",
        "May 30 13:30:00",
        "29d 20h",
      ],
      [
        "weather_report",
        "file",
        "—none",
        "12",
        "—none",
        "—none",
        "—none",
        "—none",
      ],
    ]);
  });

  it("gives the year of a task's last use in a hover tip", async () => {
    answer(holding([evalTask()]));
    await renderPage();

    const used = within(rows()[0]!).getAllByRole("cell")[5];
    expect(used?.getAttribute("title")).toBe("Jun 1, 2026 15:45:07");
  });

  it("says a registration a waiting call keeps is held, not when it expires", async () => {
    answer(holding([evalTask({ expires_in: null })]));
    await renderPage();

    expect(cells(rows()[0]!)[7]).toBe("held");
  });

  it("says so where the server sent no name or no eval for a task", async () => {
    answer(holding([evalTask({ task: null, eval_id: null })]));
    await renderPage();

    expect(cells(rows()[0]!).slice(0, 3)).toEqual([
      "name not shown",
      "eval",
      "—none",
    ]);
  });

  it("shows a task about to expire as seconds, never as nothing", async () => {
    answer(holding([evalTask({ expires_in: 0.4 })]));
    await renderPage();

    expect(cells(rows()[0]!)[7]).toBe("0s");
  });

  it("says how many it lists of how many the server holds", async () => {
    answer(holding([evalTask(), fileTask()], 1_234));
    await renderPage();

    expect(
      within(card()).getByText(
        "2 of 1,234 tasks: those evals registered, the latest used first, then those of the tasks folder."
      )
    ).toBeTruthy();
  });

  it("says nothing of how many it lists while it lists them all", async () => {
    answer(TASKS);
    await renderPage();

    expect(within(card()).queryByText(/ of \d/)).toBeNull();
  });

  it("says a server with no tasks has none, with no table", async () => {
    answer(holding([]));
    await renderPage();

    expect(
      within(card()).getByText(
        "This server holds no tasks: its tasks folder has none, and no eval has registered one."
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

  it("says the tasks could not be read when the first answer fails", async () => {
    answer("down");
    await renderPage();
    await advance(POLL_MS);

    expect(
      within(card()).getByText("The tasks could not be read.")
    ).toBeTruthy();
  });

  it("refuses an answer that is not the shape it expects", async () => {
    answer({ malformed: { total: 1, tasks: [{ task: "swe_fix" }] } });
    await renderPage();
    await advance(POLL_MS);

    expect(
      within(card()).getByText("The tasks could not be read.")
    ).toBeTruthy();
  });

  it("shows a task registered since when the server next answers", async () => {
    answer(
      holding([fileTask()]),
      holding([evalTask({ task: "new_task" }), fileTask()])
    );
    await renderPage();
    expect(rows()).toHaveLength(1);

    await advance(POLL_MS);

    expect(rows().map((row) => cells(row)[0])).toEqual([
      "new_task",
      "weather_report",
    ]);
  });

  it("keeps the last rows, and says they are old, when an update fails", async () => {
    answer(TASKS, "down");
    await renderPage();

    await advance(POLL_MS);

    expect(rows()).toHaveLength(3);
    expect(
      within(card()).getByText(
        "These tasks are from before the last update failed."
      )
    ).toBeTruthy();
  });
});
