// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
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
  setting,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { ConfigurationResponse, SettingInfo } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";
import { createQueryClient } from "../server/queryClient";

type Answer =
  ConfigurationResponse | 401 | 403 | 500 | "malformed" | "html" | "hang";

const NOW = Date.parse("2027-01-01T00:00:00Z");

const answer = (...answers: Answer[]) => {
  const calls = { status: 0, configuration: 0 };
  server.use(
    http.get("*/api/status", () => {
      calls.status++;
      return HttpResponse.json(STATUS);
    }),
    http.get("*/api/in-flight", () => HttpResponse.json(IN_FLIGHT)),
    http.get("*/api/calls", () => HttpResponse.json(callsAnswer())),
    http.get("*/api/decisions", () => HttpResponse.json(DECISIONS)),
    http.get("*/api/monitors", () => HttpResponse.json(MONITORS)),
    http.get("*/api/model-roles", () => HttpResponse.json(MODEL_ROLES)),
    http.get("*/api/endpoints", () => HttpResponse.json(ENDPOINTS)),
    http.get("*/api/configuration", () => {
      const next = answers[Math.min(calls.configuration++, answers.length - 1)];
      if (next === "hang") return new Promise<never>(() => undefined);
      if (next === "malformed") return HttpResponse.json({ groups: "no" });
      if (next === "html") return HttpResponse.html("<p>not json</p>");
      if (next === undefined || typeof next === "number") {
        return HttpResponse.json({ error: "no" }, { status: next ?? 500 });
      }
      return HttpResponse.json(next);
    })
  );
  return calls;
};

const renderPage = async (onUnauthorized = () => undefined) => {
  const router = createMemoryRouter(routes, {
    initialEntries: ["/configuration"],
  });
  render(<App router={router} />, {
    wrapper: withProviders(apiServer(), createQueryClient(onUnauthorized)),
  });
  await settle();
  return router;
};

const show = (configuration: ConfigurationResponse) => {
  answer(configuration);
  return renderPage();
};

const withGroups = (...groups: SettingInfo[][]): ConfigurationResponse => ({
  ...CONFIGURATION,
  groups: groups.map((settings, i) => ({ name: `Group ${i}`, settings })),
});

const STARTED_LATER = "2026-01-02T04:00:00Z";
const startedLater = (
  configuration: ConfigurationResponse
): ConfigurationResponse => ({
  ...configuration,
  process: { ...configuration.process, started: STARTED_LATER },
});

const card = () => within(screen.getByRole("region", { name: "Settings" }));
const control = () => within(card().getByRole("group", { name: "Show" }));
const columnLabels = () =>
  card()
    .getAllByRole("columnheader")
    .map((cell) => cell.textContent);

const isGroupHeading = (cell: HTMLElement) =>
  cell.getAttribute("scope") === "rowgroup";
const groupHeadings = () =>
  card()
    .getAllByRole("rowheader")
    .filter(isGroupHeading)
    .map((cell) => cell.textContent);
const settingKeys = () =>
  card()
    .getAllByRole("rowheader")
    .filter((cell) => !isGroupHeading(cell))
    .map((cell) => cell.textContent);

// The cells of the row whose Setting is `key`.
const row = (key: string) => {
  const header = card().getByRole("rowheader", { name: key });
  const tr = header.closest("tr");
  if (!tr) throw new Error(`no row for ${key}`);
  const cells = within(tr)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);
  return {
    cells,
    value: cells[0],
    source: cells[1],
    default: cells[2],
    bold: tr.querySelector("strong") !== null,
    sourceCell: within(tr).getAllByRole("cell")[1],
  };
};

const expiryNote = () =>
  card().getByText(/^expire/, { selector: "span" }).className;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ImmediateResizeObserver);
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("settings card", () => {
  it("shows the groups in the server's order, with one row of column labels", async () => {
    await show(CONFIGURATION);
    expect(groupHeadings()).toEqual(CONFIGURATION.groups.map((g) => g.name));
    expect(columnLabels()).toEqual(["Setting", "Value", "Source", "Default"]);
  });

  it("names the table", async () => {
    await show(CONFIGURATION);
    expect(card().getByRole("table", { name: "Settings table" })).toBeTruthy();
  });

  it("lets a setting's name wrap only after an underscore or a dot", async () => {
    await show(
      withGroups([setting("runtime_task.registration", { value: true })])
    );
    const name = card().getByRole("rowheader", {
      name: "runtime_task.registration",
    });
    // The text before each place it may wrap.
    const pieces = [...name.childNodes].flatMap((node) =>
      node.nodeName === "WBR" ? [] : [node.textContent]
    );
    expect(pieces).toEqual(["runtime_", "task.", "registration"]);
    expect(name.querySelectorAll("wbr")).toHaveLength(2);
  });

  it("can be scrolled by keyboard, as a named region, where it overflows", async () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(560);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    await show(CONFIGURATION);
    const scroller = card().getByRole("region", { name: "Settings table" });
    expect(scroller.contains(card().getByRole("table"))).toBe(true);
    scroller.focus();
    expect(document.activeElement).toBe(scroller);
  });

  it("adds no keyboard stop where the table fits", async () => {
    await show(CONFIGURATION);
    expect(card().queryByRole("region", { name: "Settings table" })).toBeNull();
    expect(
      card().getByRole("table").parentElement?.hasAttribute("tabindex")
    ).toBe(false);
  });

  it("draws no heading for a group with no settings", async () => {
    await show({
      ...CONFIGURATION,
      groups: [
        { name: "Empty", settings: [] },
        { name: "Judging", settings: [setting("keepalive", { value: 15 })] },
      ],
    });
    expect(groupHeadings()).toEqual(["Judging"]);
  });

  it("says so when the server sends no settings", async () => {
    await show({ ...CONFIGURATION, groups: [] });
    expect(card().getByText("The server sent no settings.")).toBeTruthy();
    expect(card().queryByText(/at its default/)).toBeNull();
  });

  it("bolds a changed value and shows the default only where it differs", async () => {
    await show(CONFIGURATION);

    const timeout = row("judging_timeout");
    expect(timeout.cells).toEqual(["5m", "file", "10m"]);
    expect(timeout.bold).toBe(true);

    const withheld = row("withhold_results");
    expect(withheld.cells).toEqual(["false", "command line", ""]);
    expect(withheld.bold).toBe(true);

    const keepalive = row("keepalive");
    expect(keepalive.cells).toEqual(["15s", "default", ""]);
    expect(keepalive.bold).toBe(false);
    expect(keepalive.sourceCell?.className).toMatch(/secondary/);
    expect(timeout.sourceCell?.className).not.toMatch(/secondary/);
  });

  it("writes lists, booleans, no limit and unset values", async () => {
    await show(CONFIGURATION);
    expect(row("envoy.headers").value).toBe("x-run-id, x-agent");
    expect(row("envoy.headers").default).toBe("none");
    expect(row("runtime_task_registration").value).toBe("true");
    expect(row("eval_port").value).toBe("none");
    expect(row("review_timeout").value).toBe("2m");
    expect(row("review_timeout").default).toBe("no limit");
    expect(row("task_expiry").value).toBe("no limit");
    expect(row("task_expiry").default).toBe("30d");
  });

  it("puts times and sizes in units, with the exact number in a title", async () => {
    await show(
      withGroups([
        setting("judging_timeout", { value: 90, source: "file", default: 600 }),
        setting("max_body_bytes", {
          value: 1048576,
          source: "file",
          default: 67108864,
        }),
        setting("max_agent_calls", { value: 300, source: "file", default: 60 }),
      ])
    );
    expect(row("judging_timeout").cells).toEqual(["90s", "file", "10m"]);
    expect(card().getByText("90s").getAttribute("title")).toBe("90 seconds");
    expect(card().getByText("10m").getAttribute("title")).toBe("600 seconds");
    expect(row("max_body_bytes").cells).toEqual(["1 MiB", "file", "64 MiB"]);
    expect(card().getByText("1 MiB").getAttribute("title")).toBe(
      "1048576 bytes"
    );
    expect(row("max_agent_calls").cells).toEqual(["300", "file", "60"]);
    expect(card().getByText("300").getAttribute("title")).toBeNull();
  });

  it("leaves the sentinel's default blank, as the option is required", async () => {
    await show(CONFIGURATION);
    expect(row("sentinel").default).toBe("");
    expect(row("tls.cert").default).toBe("none");
  });

  it.each([
    ["an empty list and null", [], null],
    ["null and an empty list", null, []],
  ])("treats %s as the same default", async (_, value, fallback) => {
    await show(
      withGroups([
        setting("envoy.headers", { value, source: "file", default: fallback }),
      ])
    );
    expect(row("envoy.headers").cells).toEqual(["none", "file", ""]);
  });

  describe("host and port", () => {
    it("are one row when they share a source", async () => {
      await show(CONFIGURATION);
      expect(row("host, port").cells).toEqual([
        "127.0.0.1:8900",
        "default",
        "",
      ]);
      expect(card().queryByRole("rowheader", { name: "host" })).toBeNull();
    });

    it("show the merged default when one of them changed", async () => {
      await show(
        withGroups([
          setting("host", {
            value: "0.0.0.0",
            source: "file",
            default: "127.0.0.1",
          }),
          setting("port", { value: 8900, source: "file", default: 8900 }),
        ])
      );
      const merged = row("host, port");
      expect(merged.cells).toEqual(["0.0.0.0:8900", "file", "127.0.0.1:8900"]);
      expect(merged.bold).toBe(true);
    });

    it("bracket an IPv6 host", async () => {
      await show(
        withGroups([
          setting("host", { value: "::1", default: "::1" }),
          setting("port", { value: 8900, default: 8900 }),
        ])
      );
      expect(row("host, port").value).toBe("[::1]:8900");
    });

    it("are two rows when their sources differ", async () => {
      await show(
        withGroups([
          setting("host", { value: "::1", default: "::1" }),
          setting("port", { value: 9000, source: "file", default: 8900 }),
        ])
      );
      expect(row("host").value).toBe("::1");
      expect(row("port").cells).toEqual(["9000", "file", "8900"]);
      expect(
        card().queryByRole("rowheader", { name: "host, port" })
      ).toBeNull();
    });
  });

  it("counts All and Changed, and Changed shows only changed rows", async () => {
    await show(CONFIGURATION);
    expect(control().getByRole("button", { name: "All 13" })).toBeTruthy();
    fireEvent.click(control().getByRole("button", { name: "Changed 8" }));

    expect(groupHeadings()).toEqual([
      "Files",
      "Network",
      "Judging",
      "Evals and tasks",
    ]);
    expect(settingKeys()).toHaveLength(8);
    expect(settingKeys()).not.toContain("keepalive");
  });

  it("says so when nothing is changed", async () => {
    await show(withGroups([setting("keepalive", { value: 15, default: 15 })]));
    fireEvent.click(control().getByRole("button", { name: "Changed 0" }));
    expect(card().getByText("Every setting is at its default.")).toBeTruthy();
    expect(card().queryByRole("table")).toBeNull();
  });

  it("leaves out Source, Default and Changed when the server started from Python", async () => {
    await show({
      ...CONFIGURATION,
      groups: CONFIGURATION.groups.map((group) => ({
        ...group,
        settings: group.settings.map((s) => ({ ...s, source: null })),
      })),
    });
    expect(card().queryByRole("group", { name: "Show" })).toBeNull();
    expect(columnLabels()).toEqual(["Setting", "Value"]);
    const timeout = row("judging_timeout");
    expect(timeout.cells).toEqual(["5m"]);
    expect(timeout.bold).toBe(false);
  });

  it("keeps every column when only some sources are known", async () => {
    await show(
      withGroups([
        setting("judging_timeout", { value: 300, source: null, default: 600 }),
        setting("keepalive", { value: 5, source: "file", default: 15 }),
      ])
    );
    expect(columnLabels()).toEqual(["Setting", "Value", "Source", "Default"]);
    expect(row("judging_timeout").cells).toEqual(["5m", "", ""]);
    expect(row("judging_timeout").bold).toBe(false);
    expect(row("keepalive").cells).toEqual(["5s", "file", "15s"]);
    expect(control().getByRole("button", { name: "Changed 1" })).toBeTruthy();
  });

  it.each([
    [4, "/etc/sentinel/tasks 4 tasks"],
    [1, "/etc/sentinel/tasks 1 task"],
    [null, "/etc/sentinel/tasks"],
  ])("writes %s loaded tasks after the tasks path", async (count, text) => {
    await show({ ...CONFIGURATION, tasks_loaded: count });
    expect(row("tasks").value).toBe(text);
  });

  it.each([
    ["a month away", "2027-02-01T00:00:00Z", "expires Feb 1 2027", ""],
    [
      "just over 30 days away",
      "2027-01-31T00:01:00Z",
      "expires Jan 31 2027",
      "",
    ],
    [
      "30 days away",
      "2027-01-31T00:00:00Z",
      "expires Jan 31 2027 (in 30 days)",
      "soon",
    ],
    [
      "a day away",
      "2027-01-01T12:00:00Z",
      "expires Jan 1 2027 (in 1 day)",
      "soon",
    ],
    ["past", "2026-12-31T23:59:00Z", "expired Dec 31 2026", "expired"],
    [
      "late on a UTC day, in another zone",
      "2027-03-31T23:30:00-05:00",
      "expires Apr 1 2027",
      "",
    ],
  ])(
    "writes a certificate expiry %s after its path",
    async (_, expires, text, tone) => {
      await show({ ...CONFIGURATION, certificate_expires: expires });
      expect(row("tls.cert").value).toBe(
        `/etc/sentinel/tls/sidecar.crt ${text}`
      );
      expect(/soon|expired/.exec(expiryNote())?.[0] ?? "").toBe(tone);
    }
  );
});

describe("loading and errors", () => {
  it("says it is loading until the settings arrive", async () => {
    answer("hang");
    await renderPage();
    expect(card().getByText(/Loading settings/)).toBeTruthy();
    expect(card().queryByRole("table")).toBeNull();
  });

  it("retries a server error once, then offers to try again", async () => {
    const calls = answer(500, 500, CONFIGURATION);
    await renderPage();
    expect(card().queryByRole("alert")).toBeNull();

    await advance(1000);
    expect(calls.configuration).toBe(2);
    const alert = card().getByRole("alert");
    expect(alert.textContent).toMatch(/Couldn't load the settings/);

    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await settle();
    expect(calls.configuration).toBe(3);
    expect(card().getByRole("table")).toBeTruthy();
    expect(card().queryByRole("alert")).toBeNull();
  });

  it.each(["malformed", "html"] as const)(
    "does not retry a body that is %s",
    async (body) => {
      const calls = answer(body, CONFIGURATION);
      await renderPage();
      expect(card().getByRole("alert")).toBeTruthy();
      await advance(10_000);
      expect(calls.configuration).toBe(1);
    }
  );

  it("does not retry a 403", async () => {
    const calls = answer(403, CONFIGURATION);
    await renderPage();
    expect(card().getByRole("alert")).toBeTruthy();
    await advance(10_000);
    expect(calls.configuration).toBe(1);
  });

  it("goes to sign-in on a 401, without retrying", async () => {
    const onUnauthorized = vi.fn();
    const calls = answer(401);
    await renderPage(onUnauthorized);
    expect(card().getByRole("alert")).toBeTruthy();
    await advance(10_000);
    expect(calls.configuration).toBe(1);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});

describe("refresh", () => {
  it("fetches once while the status polls, the window regains focus and the tab is revisited", async () => {
    const calls = answer(CONFIGURATION);
    const router = await renderPage();
    expect(card().getByRole("table")).toBeTruthy();

    await advance(POLL_MS * 3);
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

  it("reads the configuration again once the status is of a server that started later", async () => {
    const calls = answer(
      withGroups([setting("before_restart")]),
      startedLater(withGroups([setting("after_restart")]))
    );
    await renderPage();
    expect(settingKeys()).toEqual(["before_restart"]);

    server.use(
      http.get("*/api/status", () =>
        HttpResponse.json({ ...STATUS, started: STARTED_LATER })
      )
    );
    await advance(POLL_MS);

    expect(calls.configuration).toBe(2);
    expect(settingKeys()).toEqual(["after_restart"]);
  });

  it("reads the configuration again where the first status it reads is of a server that started later", async () => {
    answer(
      withGroups([setting("before_restart")]),
      startedLater(withGroups([setting("after_restart")]))
    );
    server.use(http.get("*/api/status", () => HttpResponse.error()));
    await renderPage();
    expect(settingKeys()).toEqual(["before_restart"]);

    server.use(
      http.get("*/api/status", () =>
        HttpResponse.json({ ...STATUS, started: STARTED_LATER })
      )
    );
    await advance(POLL_MS);

    expect(settingKeys()).toEqual(["after_restart"]);
  });
});
