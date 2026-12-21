// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { expectDefined } from "@tsmono/util";

import { apiServer } from "../../api/api-server";
import { App } from "../../App";
import { CONFIGURATION, setting, STATUS } from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { UiConfiguration } from "../../types/api-types";
import { routes } from "../routes";
import { STATUS_REFETCH_MS } from "../server/queries";
import { createQueryClient } from "../server/queryClient";

type Answer = UiConfiguration | 401 | 500 | "hang";

const DAY_MS = 24 * 60 * 60 * 1000;

const answer = (...answers: Answer[]) => {
  const calls = { status: 0, configuration: 0 };
  server.use(
    http.get("*/api/status", () => {
      calls.status++;
      return HttpResponse.json(STATUS);
    }),
    http.get("*/api/configuration", () => {
      const next = answers[Math.min(calls.configuration++, answers.length - 1)];
      if (next === "hang") return new Promise<never>(() => undefined);
      if (next === undefined || typeof next === "number") {
        return HttpResponse.json({ error: "no" }, { status: next ?? 500 });
      }
      return HttpResponse.json(next);
    })
  );
  return calls;
};

const renderPage = (client = createTestClient()) => {
  const router = createMemoryRouter(routes, {
    initialEntries: ["/configuration"],
  });
  render(<App router={router} />, {
    wrapper: withProviders(apiServer(), client),
  });
  return router;
};

const createTestClient = () => {
  const client = createQueryClient(() => undefined);
  client.setDefaultOptions({ queries: { retry: false } });
  return client;
};

const card = () => within(screen.getByRole("region", { name: "Settings" }));
const loaded = () => screen.findByRole("table");
const show = () => card().queryByRole("group", { name: "Show" });
const showControl = () => card().getByRole("group", { name: "Show" });

const groupHeadings = () =>
  card()
    .getAllByRole("columnheader")
    .filter((cell) => cell.getAttribute("colspan") === "4")
    .map((cell) => cell.textContent);

// The cells of the row whose Setting is `key`: [value, source, default].
const row = (key: string) => {
  const header = card().getByRole("rowheader", { name: key });
  const tr = header.closest("tr");
  if (!tr) throw new Error(`no row for ${key}`);
  const cells = within(tr).getAllByRole("cell");
  return {
    value: cells[0],
    source: cells[1],
    default: cells[2],
    bold: cells[0]?.querySelector("strong") !== null,
  };
};

const withSettings = (
  configuration: UiConfiguration,
  fields: Partial<UiConfiguration>
): UiConfiguration => ({ ...configuration, ...fields });

afterEach(() => {
  vi.useRealTimers();
});

describe("settings card", () => {
  it("shows the groups in the server's order, with one row of column labels", async () => {
    answer(CONFIGURATION);
    renderPage();
    await loaded();
    expect(groupHeadings()).toEqual(CONFIGURATION.groups.map((g) => g.name));
    const labels = card()
      .getAllByRole("columnheader")
      .filter((cell) => cell.getAttribute("colspan") !== "4")
      .map((cell) => cell.textContent);
    expect(labels).toEqual(["Setting", "Value", "Source", "Default"]);
  });

  it("bolds a changed value and shows the default only where it differs", async () => {
    answer(CONFIGURATION);
    renderPage();
    await loaded();

    const timeout = row("judging_timeout");
    expect(timeout.value?.textContent).toBe("300");
    expect(timeout.bold).toBe(true);
    expect(timeout.source?.textContent).toBe("file");
    expect(timeout.default?.textContent).toBe("600");

    const withheld = row("withhold_results");
    expect(withheld.value?.textContent).toBe("false");
    expect(withheld.bold).toBe(true);
    expect(withheld.source?.textContent).toBe("command line");
    expect(withheld.default?.textContent).toBe("");

    const keepalive = row("keepalive");
    expect(keepalive.bold).toBe(false);
    expect(keepalive.source?.textContent).toBe("default");
    expect(keepalive.source?.className).toMatch(/secondary/);
    expect(timeout.source?.className).not.toMatch(/secondary/);
    expect(keepalive.default?.textContent).toBe("");
  });

  it("writes lists, booleans, no limit and unset values", async () => {
    answer(CONFIGURATION);
    renderPage();
    await loaded();
    expect(row("envoy.headers").value?.textContent).toBe("x-run-id, x-agent");
    expect(row("envoy.headers").default?.textContent).toBe("none");
    expect(row("runtime_task_registration").value?.textContent).toBe("true");
    expect(row("eval_port").value?.textContent).toBe("none");
    expect(row("review_timeout").value?.textContent).toBe("120");
    expect(row("review_timeout").default?.textContent).toBe("no limit");
    expect(row("task_expiry").value?.textContent).toBe("no limit");
    expect(row("task_expiry").default?.textContent).toBe("2592000");
  });

  it("draws host and port as one row when they share a source", async () => {
    answer(CONFIGURATION);
    renderPage();
    await loaded();
    expect(row("host, port").value?.textContent).toBe("127.0.0.1:8900");
    expect(card().queryByRole("rowheader", { name: "host" })).toBeNull();
  });

  it("draws host and port as two rows when their sources differ", async () => {
    answer(
      withSettings(CONFIGURATION, {
        groups: [
          {
            name: "Network",
            settings: [
              setting("host", {
                value: "::1",
                source: "default",
                default: "::1",
              }),
              setting("port", { value: 9000, source: "file", default: 8900 }),
            ],
          },
        ],
      })
    );
    renderPage();
    await loaded();
    expect(row("host").value?.textContent).toBe("::1");
    expect(row("port").value?.textContent).toBe("9000");
    expect(row("port").default?.textContent).toBe("8900");
    expect(card().queryByRole("rowheader", { name: "host, port" })).toBeNull();
  });

  it("counts All and Changed, and Changed shows only changed rows", async () => {
    answer(CONFIGURATION);
    renderPage();
    await loaded();
    const control = within(showControl());
    expect(control.getByRole("button", { name: "All 13" })).toBeTruthy();
    fireEvent.click(control.getByRole("button", { name: "Changed 8" }));

    expect(groupHeadings()).toEqual([
      "Files",
      "Network",
      "Judging",
      "Evals and tasks",
    ]);
    expect(card().getAllByRole("rowheader")).toHaveLength(8);
    expect(card().queryByRole("rowheader", { name: "keepalive" })).toBeNull();
  });

  it("says so when nothing is changed", async () => {
    answer(
      withSettings(CONFIGURATION, {
        groups: [
          {
            name: "Judging",
            settings: [setting("keepalive", { value: 15, default: 15 })],
          },
        ],
      })
    );
    renderPage();
    await loaded();
    fireEvent.click(
      within(showControl()).getByRole("button", {
        name: "Changed 0",
      })
    );
    expect(card().getByText("Every setting is at its default.")).toBeTruthy();
    expect(card().queryByRole("table")).toBeNull();
  });

  it("shows no sources, defaults or Changed when the server started from Python", async () => {
    answer(
      withSettings(CONFIGURATION, {
        groups: CONFIGURATION.groups.map((group) => ({
          ...group,
          settings: group.settings.map((s) => ({ ...s, source: null })),
        })),
      })
    );
    renderPage();
    await loaded();
    expect(show()).toBeNull();
    const timeout = row("judging_timeout");
    expect(timeout.value?.textContent).toBe("300");
    expect(timeout.bold).toBe(false);
    expect(timeout.source?.textContent).toBe("");
    expect(timeout.default?.textContent).toBe("");
  });

  it.each([
    [4, "4 tasks"],
    [1, "1 task"],
  ])("counts %i loaded tasks after the tasks path", async (count, text) => {
    answer(withSettings(CONFIGURATION, { tasks_loaded: count }));
    renderPage();
    await loaded();
    expect(row("tasks").value?.textContent).toBe(`/etc/sentinel/tasks${text}`);
  });

  it("shows no count when no tasks were loaded", async () => {
    answer(withSettings(CONFIGURATION, { tasks_loaded: null }));
    renderPage();
    await loaded();
    expect(row("tasks").value?.textContent).toBe("/etc/sentinel/tasks");
  });

  it.each([
    [400, /^expires \w{3} \d+ \d{4}$/, null],
    [10, /^expires \w{3} \d+ \d{4} \(in 10 days\)$/, "soon"],
    [-1, /^expired \w{3} \d+ \d{4}$/, "expired"],
  ])(
    "shows a certificate expiring in %i days after its path",
    async (days, text, tone) => {
      const expires = new Date(Date.now() + days * DAY_MS - 60_000);
      answer(
        withSettings(CONFIGURATION, {
          certificate_expires: expires.toISOString(),
        })
      );
      renderPage();
      await loaded();
      const note = within(
        expectDefined(row("tls.cert").value, "the tls.cert value")
      ).getByText(/^expire/);
      expect(note.textContent).toMatch(text);
      expect(/soon|expired/.exec(note.className)?.[0] ?? null).toBe(tone);
    }
  );

  it("writes the expiry date in UTC", async () => {
    answer(
      withSettings(CONFIGURATION, {
        certificate_expires: "2999-01-31T23:30:00-05:00",
      })
    );
    renderPage();
    await loaded();
    expect(
      within(
        expectDefined(row("tls.cert").value, "the tls.cert value")
      ).getByText("expires Feb 1 2999")
    ).toBeTruthy();
  });
});

describe("loading and errors", () => {
  it("says it is loading until the settings arrive", async () => {
    answer("hang");
    renderPage();
    expect(await card().findByText(/Loading settings/)).toBeTruthy();
    expect(card().queryByRole("table")).toBeNull();
  });

  it("says the settings could not be loaded, and tries again on request", async () => {
    const calls = answer(500, CONFIGURATION);
    renderPage();
    const alert = await card().findByRole("alert");
    expect(alert.textContent).toMatch(/Could not load the settings/);

    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await loaded();
    expect(calls.configuration).toBe(2);
    expect(card().queryByRole("alert")).toBeNull();
  });

  it("goes to sign-in on a 401", async () => {
    answer(401);
    const onUnauthorized = vi.fn();
    const client = createQueryClient(onUnauthorized);
    renderPage(client);
    await card().findByRole("alert");
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});

describe("refresh", () => {
  it("fetches once: not on an interval, on focus, or on returning to the tab", async () => {
    vi.useFakeTimers();
    const calls = answer(CONFIGURATION);
    const router = renderPage();
    await settle();
    expect(card().getByRole("table")).toBeTruthy();

    await advance(STATUS_REFETCH_MS * 3);
    act(() => {
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await settle();
    await act(() => router.navigate("/overview"));
    await act(() => router.navigate("/configuration"));
    await settle();

    expect(calls.status).toBeGreaterThan(3);
    expect(calls.configuration).toBe(1);
    expect(card().getByRole("table")).toBeTruthy();
  });
});
