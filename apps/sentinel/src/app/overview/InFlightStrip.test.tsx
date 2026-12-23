// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { http, HttpResponse } from "msw";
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
  MONITORS,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { InFlightResponse } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

type Answer = InFlightResponse | "down" | "hang" | { malformed: true };

// Answers each in-flight request with the next entry, repeating the last.
const answer = (...answers: Answer[]) => {
  let calls = 0;
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/calls", () => HttpResponse.json(callsAnswer())),
    http.get("*/api/decisions", () => HttpResponse.json(DECISIONS)),
    http.get("*/api/monitors", () => HttpResponse.json(MONITORS)),
    http.get("*/api/model-roles", () => HttpResponse.json(MODEL_ROLES)),
    http.get("*/api/endpoints", () => HttpResponse.json(ENDPOINTS)),
    http.get("*/api/in-flight", () => {
      const next = answers[Math.min(calls++, answers.length - 1)];
      if (next === "hang") return new Promise<never>(() => undefined);
      if (next === "down" || next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json({ judging: "lots" });
      return HttpResponse.json<InFlightResponse>(next);
    })
  );
  return () => calls;
};

const renderOverview = async () => {
  const router = createMemoryRouter(routes, { initialEntries: ["/overview"] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
};

const strip = () => screen.getByRole("region", { name: "Calls in flight" });
const cell = (label: string) => {
  const term = within(strip()).getByText(label, { selector: "dt" });
  const found = term.parentElement;
  if (!found) throw new Error(`no cell for ${label}`);
  return found;
};
const value = (label: string) =>
  within(cell(label)).getByRole("definition").textContent;
const meter = () => within(strip()).queryByRole("meter", { name: "Judging" });
const fillWidth = () => {
  const fill = meter()?.firstElementChild;
  return fill instanceof HTMLElement ? parseFloat(fill.style.width) : undefined;
};
const footer = () => screen.getByRole("contentinfo");
const refresh = () =>
  within(within(footer()).getByRole("group", { name: "Refresh" }));
const nextPoll = () => advance(POLL_MS);

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ImmediateResizeObserver);
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-06-01T12:00:00Z"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the in-flight strip", () => {
  it("shows judging against the limit, running and human review", async () => {
    answer(IN_FLIGHT);
    await renderOverview();
    expect(value("Judging")).toBe("14 of 60");
    expect(value("Running")).toBe("9");
    expect(value("Human review")).toBe("2");
  });

  it("says in plain words what each label counts", async () => {
    answer(IN_FLIGHT);
    await renderOverview();
    for (const label of ["Judging", "Running", "Human review"]) {
      const term = within(strip()).getByText(label, { selector: "dt" });
      expect(term.getAttribute("title")).toMatch(/\w+: \w+/);
    }
  });

  it.each([
    [0, 0, "0", "0 of 60", null],
    [14, (14 / 60) * 100, "14", "14 of 60", null],
    [60, 100, "60", "60 of 60, at the limit", "full"],
    [62, 100, "60", "62 of 60, over the limit", "full"],
  ])(
    "draws %i judging as a bar %d% full",
    async (judging, width, now, text, state) => {
      answer({ ...IN_FLIGHT, judging });
      await renderOverview();
      const bar = meter();
      expect(fillWidth()).toBeCloseTo(width, 3);
      expect(bar?.getAttribute("aria-valuemin")).toBe("0");
      expect(bar?.getAttribute("aria-valuemax")).toBe("60");
      expect(bar?.getAttribute("aria-valuenow")).toBe(now);
      expect(bar?.getAttribute("aria-valuetext")).toBe(text);
      expect(value("Judging")).toBe(`${judging} of 60`);
      expect(cell("Judging").getAttribute("data-state")).toBe(state);
    }
  );

  it.each([
    [2, "waiting"],
    [0, "none"],
  ])("marks %i human reviews as %s", async (human_review, state) => {
    answer({ ...IN_FLIGHT, human_review });
    await renderOverview();
    expect(cell("Human review").getAttribute("data-state")).toBe(state);
  });

  it("writes large counts with separators", async () => {
    answer({ ...IN_FLIGHT, judging: 1200, max_agent_calls: 2000 });
    await renderOverview();
    expect(value("Judging")).toBe("1,200 of 2,000");
  });
});

describe("polling", () => {
  it("shows placeholders, and no bar, until the first answer", async () => {
    answer("hang");
    await renderOverview();
    expect(strip().getAttribute("aria-busy")).toBe("true");
    expect(meter()).toBeNull();
    expect(value("Running")).toBe("");
  });

  it("updates the counts on each poll", async () => {
    answer(IN_FLIGHT, { ...IN_FLIGHT, judging: 20, running: 3 });
    await renderOverview();
    expect(value("Judging")).toBe("14 of 60");
    await nextPoll();
    expect(value("Judging")).toBe("20 of 60");
    expect(value("Running")).toBe("3");
  });

  it("stops while Paused and fetches at once on returning to Live", async () => {
    const calls = answer(IN_FLIGHT, { ...IN_FLIGHT, running: 4 });
    await renderOverview();
    fireEvent.click(refresh().getByRole("button", { name: "Paused" }));
    await nextPoll();
    await nextPoll();
    expect(calls()).toBe(1);
    expect(value("Running")).toBe("9");

    fireEvent.click(refresh().getByRole("button", { name: "Live" }));
    await settle();
    expect(calls()).toBe(2);
    expect(value("Running")).toBe("4");
  });

  it("does not refetch on returning to the page while Paused", async () => {
    const calls = answer(IN_FLIGHT, { ...IN_FLIGHT, running: 4 });
    await renderOverview();
    fireEvent.click(refresh().getByRole("button", { name: "Paused" }));
    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    fireEvent.click(nav.getByRole("link", { name: "Configuration" }));
    await settle();
    fireEvent.click(nav.getByRole("link", { name: "Overview" }));
    await settle();
    expect(calls()).toBe(1);
    expect(value("Running")).toBe("9");
  });
});

describe("when the counts can't be read", () => {
  it("keeps the last counts, marked out of date, until a poll succeeds", async () => {
    answer(IN_FLIGHT, "down", { ...IN_FLIGHT, running: 1 });
    await renderOverview();
    expect(
      within(strip()).queryByText(/out of date|before the last/)
    ).toBeNull();

    await nextPoll();
    expect(value("Running")).toBe("9");
    expect(meter()).toBeTruthy();
    expect(
      within(strip()).getByText(/before the last update failed/)
    ).toBeTruthy();
    expect(within(footer()).getByText("Update failed")).toBeTruthy();
    expect(within(footer()).getByText("Updated 5s ago")).toBeTruthy();

    await nextPoll();
    expect(value("Running")).toBe("1");
    expect(
      within(strip()).queryByText(/before the last update failed/)
    ).toBeNull();
    expect(within(footer()).queryByText("Update failed")).toBeNull();
  });

  it("stops saying the update failed on leaving Overview", async () => {
    answer(IN_FLIGHT, "down");
    await renderOverview();
    await nextPoll();
    expect(within(footer()).getByText("Update failed")).toBeTruthy();

    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    fireEvent.click(nav.getByRole("link", { name: "Configuration" }));
    await settle();
    expect(within(footer()).queryByText("Update failed")).toBeNull();
    expect(within(footer()).getByRole("status").textContent).toBe("");
  });

  it("shows dashes when it has never had counts", async () => {
    answer("down");
    await renderOverview();
    expect(strip().getAttribute("aria-busy")).toBe("false");
    expect(meter()).toBeNull();
    expect(value("Judging")).toBe("—unknown of —unknown");
    expect(value("Human review")).toBe("—unknown");
  });

  it("shows dashes for an answer of the wrong shape", async () => {
    answer({ malformed: true });
    await renderOverview();
    expect(value("Running")).toBe("—unknown");
    expect(within(footer()).getByText("Update failed")).toBeTruthy();
  });

  it("says only that the server is unreachable when the status fails too", async () => {
    answer(IN_FLIGHT, "down");
    await renderOverview();
    server.use(http.get("*/api/status", () => HttpResponse.error()));
    await nextPoll();
    expect(within(footer()).getByRole("status").textContent).toBe(
      "Server unreachable"
    );
    expect(value("Running")).toBe("9");
  });
});
