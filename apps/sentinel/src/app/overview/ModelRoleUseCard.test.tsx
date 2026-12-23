// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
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
  modelRole,
  MONITORS,
  NO_OTHER,
  NOW,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type {
  ModelRolesResponse,
  ModelRoleUse,
  ModelUse,
} from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

type Answer =
  ModelRolesResponse | "down" | "hang" | { malformed: JsonBodyType };

// Answers each model roles request with the next entry, repeating the last.
const answer = (...answers: Answer[]) => {
  let asked = 0;
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/in-flight", () => HttpResponse.json(IN_FLIGHT)),
    http.get("*/api/calls", () => HttpResponse.json(callsAnswer())),
    http.get("*/api/decisions", () => HttpResponse.json(DECISIONS)),
    http.get("*/api/monitors", () => HttpResponse.json(MONITORS)),
    http.get("*/api/endpoints", () => HttpResponse.json(ENDPOINTS)),
    http.get("*/api/model-roles", () => {
      const next = answers[Math.min(asked++, answers.length - 1)];
      if (next === "hang") return new Promise<never>(() => undefined);
      if (next === "down" || next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json(next.malformed);
      return HttpResponse.json<ModelRolesResponse>(next);
    })
  );
  return () => asked;
};

const withRoles = (
  roles: ModelRoleUse[],
  other: ModelUse = NO_OTHER
): ModelRolesResponse => ({ since: MODEL_ROLES.since, roles, other });

const renderOverview = async () => {
  const router = createMemoryRouter(routes, { initialEntries: ["/overview"] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
};

const card = () => screen.getByRole("region", { name: "Model roles" });
const table = () => within(card()).getByRole("table");
const headers = () =>
  within(table())
    .getAllByRole("columnheader")
    .map((th) => th.textContent);
const rows = () => within(table()).getAllByRole("row").slice(1);
const rowOf = (name: string) => {
  const found = rows().filter(
    (row) => within(row).queryByRole("rowheader")?.textContent === name
  );
  if (found.length !== 1) throw new Error(`${found.length} rows for ${name}`);
  return found[0]!;
};
// A cell's text as shown on screen, without what only screen readers get.
const shownText = (cell: Element | undefined): string => {
  const copy = cell?.cloneNode(true);
  if (!(copy instanceof Element)) return "";
  copy
    .querySelectorAll(".visually-hidden")
    .forEach((hidden) => hidden.remove());
  return copy.textContent;
};
const cells = (row: HTMLElement): Record<string, string> => {
  const names = headers();
  return Object.fromEntries(
    names.map((name, i) => [name, shownText(row.children[i])])
  );
};
const cellOf = (row: HTMLElement, column: string): HTMLElement => {
  const cell = row.children[headers().indexOf(column)];
  if (!(cell instanceof HTMLElement)) throw new Error(`no ${column} cell`);
  return cell;
};
const meter = (row: HTMLElement) =>
  within(cellOf(row, "Connections")).queryByRole("meter");
const fillWidth = (row: HTMLElement) =>
  meter(row)?.querySelector("span")?.style.width;
// What a screen reader gets for a cell with no meter.
const spoken = (row: HTMLElement) =>
  cellOf(row, "Connections").querySelector(".visually-hidden")?.textContent;
const footer = () => screen.getByRole("contentinfo");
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

describe("the model roles table", () => {
  it("shows a role's figures under each column", async () => {
    answer(MODEL_ROLES);
    await renderOverview();
    expect(headers()).toEqual([
      "Role",
      "Model",
      "Calls",
      "Input",
      "Output",
      "Connections",
    ]);
    const row = rowOf("monitor");
    expect(cells(row)).toEqual({
      Role: "monitor",
      Model: "anthropic/claude-sonnet-4-5",
      Calls: "12,4803 failed",
      Input: "41.2M",
      Output: "88K",
      Connections: "9 / 10",
    });
    expect(
      within(cellOf(row, "Input")).getByTitle("41,234,567 input tokens")
    ).toBeTruthy();
    expect(
      within(cellOf(row, "Output")).getByTitle("88,012 output tokens")
    ).toBeTruthy();
  });

  it("keeps the server's order", async () => {
    answer(
      withRoles([
        modelRole("zeta"),
        modelRole("alpha", { pool: 2 }),
        modelRole("mid", { pool: 3 }),
      ])
    );
    await renderOverview();
    expect(
      rows().map((row) => within(row).getByRole("rowheader").textContent)
    ).toEqual(["zeta", "alpha", "mid"]);
  });

  it("marks failed calls only where there are some", async () => {
    answer(
      withRoles([
        modelRole("flaky", { calls: 5, failed: 2 }),
        modelRole("steady", { calls: 5, pool: 2 }),
      ])
    );
    await renderOverview();
    const failed = within(cellOf(rowOf("flaky"), "Calls")).getByText(
      "2 failed"
    );
    expect(failed.getAttribute("data-state")).toBe("failed");
    expect(cells(rowOf("steady")).Calls).toBe("5");
  });

  it("shows a role never called with zeros", async () => {
    answer(withRoles([modelRole("idle")]));
    await renderOverview();
    expect(cells(rowOf("idle"))).toMatchObject({
      Calls: "0",
      Input: "0",
      Output: "0",
      Connections: "0limit not known",
    });
  });

  it("says, in local time, that the counts are since the server started", async () => {
    answer(MODEL_ROLES);
    await renderOverview();
    const since = within(card()).getByText(/Since the server started/);
    expect(since.textContent).toBe(
      "Since the server started at 14:30 · 3h 0m ago"
    );
  });

  it("can be scrolled by keyboard, as a named region, where it overflows", async () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(700);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(360);
    answer(MODEL_ROLES);
    await renderOverview();
    const scroller = within(card()).getByRole("region", {
      name: "Model roles table, counted since the server started",
    });
    expect(scroller.contains(table())).toBe(true);
    scroller.focus();
    expect(document.activeElement).toBe(scroller);
  });
});

describe("the table's frame", () => {
  it("adds no keyboard stop where the table fits", async () => {
    answer(MODEL_ROLES);
    await renderOverview();
    expect(
      within(card()).queryByRole("region", { name: /Model roles table/ })
    ).toBeNull();
    expect(table().parentElement?.hasAttribute("tabindex")).toBe(false);
  });
});

describe("connections", () => {
  it("compares the calls in flight with a fixed limit", async () => {
    answer(MODEL_ROLES);
    await renderOverview();
    const row = rowOf("monitor");
    const bar = meter(row);
    expect(bar?.getAttribute("aria-valuenow")).toBe("9");
    expect(bar?.getAttribute("aria-valuemax")).toBe("10");
    expect(bar?.getAttribute("aria-valuetext")).toBe(
      "9 calls in flight, against a limit of 10 connections"
    );
    expect(fillWidth(row)).toBe("90%");
    expect(
      cellOf(row, "Connections")
        .querySelector("[data-state]")
        ?.getAttribute("data-state")
    ).toBe("under");
  });

  it.each([
    [
      10,
      "10 / 10",
      "at",
      "10 calls in flight, against a limit of 10 connections, at the limit",
    ],
    [
      14,
      "14 / 10",
      "over",
      "14 calls in flight, over the limit of 10 connections: the rest wait for one",
    ],
  ])(
    "shows %d calls in flight against a limit of 10 as they are, with the bar full",
    async (connections, shown, state, text) => {
      answer(
        withRoles([modelRole("judge", { connections, max_connections: 10 })])
      );
      await renderOverview();
      const row = rowOf("judge");
      expect(cells(row).Connections).toBe(shown);
      const bar = meter(row);
      expect(bar?.getAttribute("aria-valuenow")).toBe("10");
      expect(bar?.getAttribute("aria-valuetext")).toBe(text);
      expect(fillWidth(row)).toBe("100%");
      expect(
        cellOf(row, "Connections")
          .querySelector("[data-state]")
          ?.getAttribute("data-state")
      ).toBe(state);
    }
  );

  it.each([0, -2])(
    "shows a limit of %d as it is, with no bar",
    async (limit) => {
      answer(
        withRoles([
          modelRole("judge", { connections: 5, max_connections: limit }),
        ])
      );
      await renderOverview();
      const row = rowOf("judge");
      expect(cells(row).Connections).toBe(`5 / ${limit}`);
      expect(meter(row)).toBeNull();
      expect(spoken(row)).toBe(
        `5 calls in flight, over the limit of ${limit} connections: the rest wait for one`
      );
    }
  );

  it("gives no fixed limit and no bar where the limit adapts", async () => {
    answer(
      withRoles([
        modelRole("judge", { connections: 9, adaptive_max_connections: 300 }),
      ])
    );
    await renderOverview();
    const row = rowOf("judge");
    expect(cells(row).Connections).toBe("9adapts, up to 300");
    expect(meter(row)).toBeNull();
    expect(spoken(row)).toBe(
      "9 calls in flight; the limit adapts, up to 300 connections, and its value now isn't known"
    );
  });

  it("says where no limit is known", async () => {
    answer(withRoles([modelRole("judge", { connections: 4 })]));
    await renderOverview();
    const row = rowOf("judge");
    expect(cells(row).Connections).toBe("4limit not known");
    expect(meter(row)).toBeNull();
    expect(spoken(row)).toBe(
      "4 calls in flight; the limit on connections isn't known"
    );
  });

  it("says which roles share a pool, each showing its own limit", async () => {
    answer(
      withRoles([
        modelRole("monitor", { connections: 3, max_connections: 10 }),
        modelRole("grader", { pool: 2 }),
        modelRole("judge", { connections: 3, max_connections: 12 }),
      ])
    );
    await renderOverview();
    expect(cells(rowOf("monitor")).Connections).toBe("3 / 10shared with judge");
    expect(cells(rowOf("judge")).Connections).toBe("3 / 12shared with monitor");
    expect(cells(rowOf("grader")).Connections).toBe("0limit not known");
    expect(
      within(cellOf(rowOf("judge"), "Connections"))
        .getByText("shared with monitor")
        .getAttribute("title")
    ).toBe(
      "judge and monitor use one connection pool, with one limit: these figures are the pool's, counting the calls in flight of each."
    );
  });
});

describe("other models", () => {
  const other = {
    calls: 1_200,
    failed: 4,
    input_tokens: 999_500,
    output_tokens: 999,
  };

  it("tallies calls not made through a role in a last row", async () => {
    answer(withRoles(MODEL_ROLES.roles, other));
    await renderOverview();
    const last = rows().at(-1)!;
    expect(cells(last)).toEqual({
      Role: "Other models",
      Model: "",
      Calls: "1,2004 failed",
      Input: "1M",
      Output: "999",
      Connections: "",
    });
  });

  it("leaves the row out when there are none", async () => {
    answer(MODEL_ROLES);
    await renderOverview();
    expect(rows()).toHaveLength(1);
    expect(within(table()).queryByText("Other models")).toBeNull();
  });

  it("shows only that row when no role is configured", async () => {
    answer(withRoles([], other));
    await renderOverview();
    expect(
      rows().map((row) => within(row).getByRole("rowheader").textContent)
    ).toEqual(["Other models"]);
  });
});

describe("with nothing to count", () => {
  it("says none when no role is configured", async () => {
    answer(withRoles([]));
    await renderOverview();
    expect(within(card()).queryByRole("table")).toBeNull();
    expect(within(card()).getByText("none", { exact: true })).toBeTruthy();
  });

  it("says so for a host the server doesn't count", async () => {
    answer({ since: MODEL_ROLES.since, roles: null, other: null });
    await renderOverview();
    expect(within(card()).queryByRole("table")).toBeNull();
    expect(
      within(card()).getByText("Not available for this host")
    ).toBeTruthy();
    expect(within(card()).queryByText(/Since the server started/)).toBeNull();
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
    answer(MODEL_ROLES, withRoles([modelRole("monitor", { calls: 2 })]));
    await renderOverview();
    expect(cells(rowOf("monitor")).Calls).toBe("12,4803 failed");
    await nextPoll();
    expect(cells(rowOf("monitor")).Calls).toBe("2");
  });
});

describe("when the model roles can't be read", () => {
  it("keeps the last rows, marked out of date, and counts in the footer's age", async () => {
    answer(MODEL_ROLES, "down", withRoles([modelRole("monitor")]));
    await renderOverview();
    expect(within(footer()).getByText("Updated 0s ago")).toBeTruthy();
    await nextPoll();
    expect(cells(rowOf("monitor")).Calls).toBe("12,4803 failed");
    expect(
      within(card()).getByText(/before the last update failed/)
    ).toBeTruthy();
    expect(within(footer()).getByText("Update failed")).toBeTruthy();
    expect(within(footer()).getByText("Updated 5s ago")).toBeTruthy();

    await nextPoll();
    expect(cells(rowOf("monitor")).Calls).toBe("0");
    expect(within(footer()).getByText("Updated 0s ago")).toBeTruthy();
    expect(within(footer()).queryByText("Update failed")).toBeNull();
  });

  it("says so in the card when it has never had rows", async () => {
    answer("down");
    await renderOverview();
    expect(card().getAttribute("aria-busy")).toBe("false");
    expect(within(card()).queryByRole("table")).toBeNull();
    expect(
      within(card()).getByText("The model roles could not be read.")
    ).toBeTruthy();
    expect(within(footer()).getByText("Update failed")).toBeTruthy();
  });

  const [role] = MODEL_ROLES.roles;
  it.each([
    ["more failed calls than calls", { ...role, failed: 20_000 }],
    [
      "both a fixed and an adaptive limit",
      { ...role, adaptive_max_connections: 300 },
    ],
  ])("treats an answer with %s as unreadable", async (_, bad) => {
    answer({ malformed: { ...MODEL_ROLES, roles: [bad] } });
    await renderOverview();
    expect(
      within(card()).getByText("The model roles could not be read.")
    ).toBeTruthy();
    expect(within(footer()).getByText("Update failed")).toBeTruthy();
  });
});
