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
  endpointUse,
  IN_FLIGHT,
  MODEL_ROLES,
  MONITORS,
  NOW,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { EndpointsResponse, EndpointUse } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

type Answer = EndpointsResponse | "down" | "hang" | { malformed: JsonBodyType };

// Answers each endpoints request with the next entry, repeating the last.
const answer = (...answers: Answer[]) => {
  let asked = 0;
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/in-flight", () => HttpResponse.json(IN_FLIGHT)),
    http.get("*/api/calls", () => HttpResponse.json(callsAnswer())),
    http.get("*/api/decisions", () => HttpResponse.json(DECISIONS)),
    http.get("*/api/monitors", () => HttpResponse.json(MONITORS)),
    http.get("*/api/model-roles", () => HttpResponse.json(MODEL_ROLES)),
    http.get("*/api/endpoints", () => {
      const next = answers[Math.min(asked++, answers.length - 1)];
      if (next === "hang") return new Promise<never>(() => undefined);
      if (next === "down" || next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json(next.malformed);
      return HttpResponse.json<EndpointsResponse>(next);
    })
  );
};

const withEndpoints = (endpoints: EndpointUse[] | null): EndpointsResponse => ({
  since: ENDPOINTS.since,
  endpoints,
});

const renderOverview = async () => {
  const router = createMemoryRouter(routes, { initialEntries: ["/overview"] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
};

const card = () => screen.getByRole("region", { name: "Endpoints" });
const noCard = () => screen.queryByRole("region", { name: "Endpoints" });
const rolesCard = () => screen.getByRole("region", { name: "Model roles" });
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

describe("the endpoints table", () => {
  it("shows an endpoint's figures under each column", async () => {
    answer(ENDPOINTS);
    await renderOverview();
    expect(headers()).toEqual(["Endpoint", "Calls", "Errors", "p50", "p95"]);
    expect(cells(rowOf("moderation"))).toEqual({
      Endpoint: "moderation",
      Calls: "4,210",
      Errors: "2",
      p50: "180ms",
      p95: "640ms",
    });
  });

  it("follows the Model roles card", async () => {
    answer(ENDPOINTS);
    await renderOverview();
    const roles = rolesCard();
    expect(
      roles.compareDocumentPosition(card()) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("keeps the server's order", async () => {
    answer(
      withEndpoints([
        endpointUse("zeta"),
        endpointUse("alpha"),
        endpointUse("mid"),
      ])
    );
    await renderOverview();
    expect(
      rows().map((row) => within(row).getByRole("rowheader").textContent)
    ).toEqual(["zeta", "alpha", "mid"]);
  });

  it("marks errors only where there are some", async () => {
    answer(
      withEndpoints([
        endpointUse("flaky", { calls: 5, errors: 2, p50: 0.1, p95: 0.2 }),
        endpointUse("steady", { calls: 5, p50: 0.1, p95: 0.2 }),
      ])
    );
    await renderOverview();
    expect(cellOf(rowOf("flaky"), "Errors")?.getAttribute("data-state")).toBe(
      "failed"
    );
    expect(cellOf(rowOf("steady"), "Errors")?.getAttribute("data-state")).toBe(
      "none"
    );
  });

  it("shows an endpoint never called with zeros and no times", async () => {
    answer(withEndpoints([endpointUse("idle")]));
    await renderOverview();
    const row = rowOf("idle");
    expect(cells(row)).toEqual({
      Endpoint: "idle",
      Calls: "0",
      Errors: "0",
      p50: "—",
      p95: "—",
    });
    expect(cellOf(row, "p95")?.textContent).toBe("—none");
  });

  it("shows no times where every call failed before it was sent", async () => {
    answer(withEndpoints([endpointUse("refused", { calls: 3, errors: 3 })]));
    await renderOverview();
    expect(cells(rowOf("refused"))).toMatchObject({
      Calls: "3",
      Errors: "3",
      p50: "—",
      p95: "—",
    });
  });

  it("writes long times as the other tables do", async () => {
    answer(
      withEndpoints([endpointUse("slow", { calls: 1, p50: 45, p95: 1000 })])
    );
    await renderOverview();
    expect(cells(rowOf("slow"))).toMatchObject({ p50: "45s", p95: "≥17m" });
  });

  it("writes times under a millisecond as such", async () => {
    answer(
      withEndpoints([
        endpointUse("local", { calls: 9, p50: 0.0004, p95: 0.0009 }),
      ])
    );
    await renderOverview();
    expect(cells(rowOf("local"))).toMatchObject({ p50: "<1ms", p95: "<1ms" });
  });

  it("says, in local time, that the counts are since the server started", async () => {
    answer(ENDPOINTS);
    await renderOverview();
    expect(
      within(card()).getByText(/Since the server started/).textContent
    ).toBe("Since the server started at 14:30 · 3h 0m ago");
  });

  it("can be scrolled by keyboard, as a named region, where it overflows", async () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(340);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    answer(ENDPOINTS);
    await renderOverview();
    const scroller = within(card()).getByRole("region", {
      name: "Endpoints table, counted since the server started",
    });
    expect(scroller.contains(table())).toBe(true);
  });
});

describe("with nothing to count", () => {
  it("leaves the card out where the server has no endpoints", async () => {
    answer(withEndpoints([]));
    await renderOverview();
    expect(rolesCard()).toBeTruthy();
    expect(noCard()).toBeNull();
    expect(screen.queryByText(/endpoints could not be read/)).toBeNull();
  });

  it("says so for a host the server doesn't count", async () => {
    answer(withEndpoints(null));
    await renderOverview();
    expect(within(card()).queryByRole("table")).toBeNull();
    expect(
      within(card()).getByText("Not available for this host")
    ).toBeTruthy();
    expect(within(card()).queryByText(/Since the server started/)).toBeNull();
  });
});

describe("polling", () => {
  it("leaves the card out until the first answer", async () => {
    answer("hang");
    await renderOverview();
    expect(rolesCard()).toBeTruthy();
    expect(noCard()).toBeNull();
  });

  it("updates the rows on each poll", async () => {
    answer(ENDPOINTS, withEndpoints([endpointUse("moderation", { calls: 7 })]));
    await renderOverview();
    expect(cells(rowOf("moderation")).Calls).toBe("4,210");
    await nextPoll();
    expect(cells(rowOf("moderation")).Calls).toBe("7");
  });
});

describe("when the endpoints can't be read", () => {
  it("keeps the last rows, marked out of date, and counts in the footer's age", async () => {
    answer(
      ENDPOINTS,
      "down",
      withEndpoints([endpointUse("moderation", { calls: 7 })])
    );
    await renderOverview();
    expect(within(footer()).getByText("Updated 0s ago")).toBeTruthy();
    await nextPoll();
    expect(cells(rowOf("moderation")).Calls).toBe("4,210");
    expect(
      within(card()).getByText(/before the last update failed/)
    ).toBeTruthy();
    expect(within(footer()).getByText("Update failed")).toBeTruthy();
    expect(within(footer()).getByText("Updated 5s ago")).toBeTruthy();

    await nextPoll();
    expect(cells(rowOf("moderation")).Calls).toBe("7");
    expect(within(footer()).getByText("Updated 0s ago")).toBeTruthy();
    expect(within(footer()).queryByText("Update failed")).toBeNull();
  });

  it("stays out when the server had no endpoints, as none can go stale", async () => {
    answer(withEndpoints([]), "down");
    await renderOverview();
    await nextPoll();
    expect(within(footer()).getByText("Update failed")).toBeTruthy();
    expect(noCard()).toBeNull();
  });

  it("still says a host isn't counted after a failed poll", async () => {
    answer(withEndpoints(null), "down");
    await renderOverview();
    await nextPoll();
    expect(within(footer()).getByText("Update failed")).toBeTruthy();
    expect(
      within(card()).getByText("Not available for this host")
    ).toBeTruthy();
    expect(within(card()).queryByText(/could not be read/)).toBeNull();
  });

  it("says so in the card when it has never had rows", async () => {
    answer("down");
    await renderOverview();
    expect(within(card()).queryByRole("table")).toBeNull();
    expect(
      within(card()).getByText("The endpoints could not be read.")
    ).toBeTruthy();
    expect(within(footer()).getByText("Update failed")).toBeTruthy();
  });

  it("treats an answer of the wrong shape as unreadable", async () => {
    const [endpoint] = ENDPOINTS.endpoints;
    answer({
      malformed: { ...ENDPOINTS, endpoints: [{ ...endpoint, errors: 5_000 }] },
    });
    await renderOverview();
    expect(
      within(card()).getByText("The endpoints could not be read.")
    ).toBeTruthy();
    expect(within(footer()).getByText("Update failed")).toBeTruthy();
  });
});
