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
  MONITORS,
  NOW,
  stageDecisions,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { DecisionsResponse, StageDecisions } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

type Answer = DecisionsResponse | "down" | "hang" | { malformed: JsonBodyType };

// Answers each decisions request with the next entry, repeating the last.
const answer = (...answers: Answer[]) => {
  let asked = 0;
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/in-flight", () => HttpResponse.json(IN_FLIGHT)),
    http.get("*/api/calls", () => HttpResponse.json(callsAnswer())),
    http.get("*/api/decisions", () => {
      const next = answers[Math.min(asked++, answers.length - 1)];
      if (next === "hang") return new Promise<never>(() => undefined);
      if (next === "down" || next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json(next.malformed);
      return HttpResponse.json<DecisionsResponse>(next);
    }),
    http.get("*/api/monitors", () => HttpResponse.json(MONITORS)),
    http.get("*/api/model-roles", () => HttpResponse.json(MODEL_ROLES)),
    http.get("*/api/endpoints", () => HttpResponse.json(ENDPOINTS))
  );
};

const withStages = (...stages: StageDecisions[]): DecisionsResponse => ({
  since: DECISIONS.since,
  stages,
});

const renderOverview = async () => {
  const router = createMemoryRouter(routes, { initialEntries: ["/overview"] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
};

const card = () => screen.getByRole("region", { name: "Decisions" });
const region = (name: string) => screen.getByRole("region", { name });
const table = () => within(card()).getByRole("table");
const headers = () =>
  within(table())
    .getAllByRole("columnheader")
    .map((th) => th.textContent);
const rows = () => within(table()).getAllByRole("row").slice(1);
const rowOf = (name: string) => {
  const [found, ...more] = rows().filter(
    (row) => within(row).queryByRole("rowheader")?.textContent === name
  );
  if (found === undefined || more.length > 0) {
    throw new Error(`${more.length + (found ? 1 : 0)} rows for ${name}`);
  }
  return found;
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
const cellOf = (row: HTMLElement, column: string): Element | undefined =>
  row.children[headers().indexOf(column)];
const footer = () => screen.getByRole("contentinfo");
const chip = () =>
  within(footer()).getByRole("status", { name: "Server" }).textContent;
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

describe("the decisions table", () => {
  it("shows a stage's figures under each column", async () => {
    answer(DECISIONS);
    await renderOverview();
    expect(headers()).toEqual([
      "Stage",
      "Checks",
      "Proceed",
      "Modify",
      "Reject",
      "Terminate",
      "p50",
      "p95",
    ]);
    expect(cells(rowOf("Tool calls"))).toEqual({
      Stage: "Tool calls",
      Checks: "3,480",
      Proceed: "3,391",
      Modify: "12",
      Reject: "77",
      Terminate: "0",
      p50: "12ms",
      p95: "24ms",
    });
  });

  it("sits between the Calls chart and the Monitors table", async () => {
    answer(DECISIONS);
    await renderOverview();
    const follows = (a: Node, b: Node) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(follows(region("Calls"), card())).toBeTruthy();
    expect(follows(card(), region("Monitors"))).toBeTruthy();
  });

  it("lists the stages in the order the sentinel checks them in a call", async () => {
    answer(
      withStages(
        stageDecisions("model_input"),
        stageDecisions("model_output"),
        stageDecisions("tool_call"),
        stageDecisions("tool_result")
      )
    );
    await renderOverview();
    expect(rows().map((row) => cells(row).Stage)).toEqual([
      "Tool results",
      "Model input",
      "Model output",
      "Tool calls",
    ]);
  });

  it("counts a step no protocol decided as one that went on", async () => {
    answer(
      withStages(
        stageDecisions("model_input", {
          steps: 5,
          proceed: 2,
          undecided: 3,
          judging_p50: 0.1,
          judging_p95: 0.2,
        })
      )
    );
    await renderOverview();
    expect(cells(rowOf("Model input")).Proceed).toBe("5");
  });

  it("marks rejects and terminates only where there are some", async () => {
    answer(DECISIONS);
    await renderOverview();
    const state = (stage: string, column: string) =>
      cellOf(rowOf(stage), column)?.getAttribute("data-state");
    expect(state("Tool calls", "Reject")).toBe("marked");
    expect(state("Tool calls", "Terminate")).toBe("none");
    expect(state("Model input", "Reject")).toBe("none");
    expect(state("Model input", "Terminate")).toBe("marked");
  });

  it("shows a stage nothing was judged at with zeros and no times", async () => {
    answer(withStages(stageDecisions("tool_result")));
    await renderOverview();
    expect(cells(rowOf("Tool results"))).toEqual({
      Stage: "Tool results",
      Checks: "0",
      Proceed: "0",
      Modify: "0",
      Reject: "0",
      Terminate: "0",
      p50: "—",
      p95: "—",
    });
  });
});

describe("what the tables count from", () => {
  it("is a hover tip on each table card's title, not a line of text", async () => {
    answer(DECISIONS);
    await renderOverview();
    for (const name of ["Decisions", "Monitors", "Model roles", "Endpoints"]) {
      expect(screen.getByRole("heading", { name }).getAttribute("title")).toBe(
        "Counted since the server started; these do not follow the Calls chart's window."
      );
    }
    expect(screen.queryByText(/since the server started at/i)).toBeNull();
  });
});

describe("with nothing to count", () => {
  it("says so for a sentinel that judges no stage", async () => {
    answer(withStages());
    await renderOverview();
    expect(within(card()).queryByRole("table")).toBeNull();
    expect(card().textContent).toMatch(/judges no stage/);
  });
});

describe("polling", () => {
  it("updates the rows on each poll", async () => {
    answer(
      withStages(stageDecisions("tool_call")),
      withStages(
        stageDecisions("tool_call", {
          steps: 1,
          reject: 1,
          judging_p50: 0.01,
          judging_p95: 0.01,
        })
      )
    );
    await renderOverview();
    expect(cells(rowOf("Tool calls")).Reject).toBe("0");
    await nextPoll();
    expect(cells(rowOf("Tool calls")).Reject).toBe("1");
  });
});

describe("when the decisions can't be read", () => {
  it("keeps the last rows, marked out of date", async () => {
    answer(DECISIONS, "down");
    await renderOverview();
    await nextPoll();
    expect(cells(rowOf("Tool calls")).Reject).toBe("77");
    expect(within(card()).getByText(/may be out of date/)).toBeTruthy();
    // one failed read of the card's doesn't turn the chip: the card says it
    expect(chip()).toBe("Serving");
  });

  it("says so in the card when it has never had rows", async () => {
    answer("down");
    await renderOverview();
    expect(
      within(card()).getByText("Couldn't load the decisions.")
    ).toBeTruthy();
  });

  it("treats an answer of the wrong shape as unreadable", async () => {
    answer({ malformed: { since: DECISIONS.since, stages: [{ stage: "x" }] } });
    await renderOverview();
    expect(
      within(card()).getByText("Couldn't load the decisions.")
    ).toBeTruthy();
  });
});
