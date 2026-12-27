// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { http, HttpResponse, type JsonBodyType } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiServer } from "../../api/api-server";
import { App } from "../../App";
import {
  ADAPTIVE_CONNECTIONS,
  CONFIGURATION,
  endpoint,
  sentinelNode,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { ConfigurationResponse } from "../../types/api-types";
import { routes } from "../routes";
import { createQueryClient } from "../server/queryClient";

const NOW = Date.parse("2026-01-02T05:04:05Z");

const show = async (
  body: JsonBodyType,
  status = 200,
  at = "/configuration"
) => {
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(body, { status }))
  );
  const router = createMemoryRouter(routes, {
    initialEntries: [at],
  });
  render(<App router={router} />, {
    wrapper: withProviders(
      apiServer(),
      createQueryClient(() => undefined)
    ),
  });
  await settle();
};

const card = (name: string) => within(screen.getByRole("region", { name }));

// The value beside `label` in a card's key and value rows.
const value = (name: string, label: string) => {
  const term = card(name)
    .getAllByRole("term")
    .find((dt) => dt.textContent === label);
  const text = term?.nextElementSibling?.textContent;
  if (text === undefined) throw new Error(`no ${label} in ${name}`);
  return text;
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ImmediateResizeObserver);
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("process card", () => {
  it("shows when and where the server started, its versions and command line", async () => {
    await show(CONFIGURATION);
    expect(value("Process", "Started")).toBe(
      "Jan 2 2026 03:04:05 UTC 2h 0m ago"
    );
    expect(value("Process", "Host")).toBe("sentinel-1");
    expect(value("Process", "inspect_sentinel")).toBe("0.4.0");
    expect(value("Process", "inspect_ai")).toBe("0.3.150");
    expect(value("Process", "Python")).toBe("3.12.4");
    expect(value("Process", "Record log id")).toBe("6kXq2vRbT9");
    expect(value("Process", "Command line")).toBe(
      "sentinel serve --sentinel /etc/sentinel/sentinel.yaml --model-role grader=openai/gpt-5"
    );
    expect(card("Process").queryByText(/are hidden/)).toBeNull();
  });

  it("copies the command line as shown", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    await show(CONFIGURATION);
    fireEvent.click(
      card("Process").getByRole("button", { name: "Copy command line" })
    );
    await settle();
    expect(writeText).toHaveBeenCalledWith(
      "sentinel serve --sentinel /etc/sentinel/sentinel.yaml --model-role grader=openai/gpt-5"
    );
  });

  it("says which values are hidden, and copies them as …", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    await show({
      ...CONFIGURATION,
      process: {
        ...CONFIGURATION.process,
        command_line: [
          "sentinel serve",
          "--model-role",
          "…",
          "--generate-config=…",
        ],
      },
    });
    expect(
      card("Process").getByText("Values shown as … are hidden.")
    ).toBeTruthy();
    fireEvent.click(
      card("Process").getByRole("button", {
        name: "Copy command line (hidden values stay as …)",
      })
    );
    await settle();
    expect(writeText).toHaveBeenCalledWith(
      "sentinel serve --model-role … --generate-config=…"
    );
  });

  it.each([
    ["a space", "my file.yaml", "'my file.yaml'"],
    ["a quote", "it's.yaml", `'it'\\''s.yaml'`],
    ["nothing", "", "''"],
    ["a dollar", "$HOME/s.yaml", "'$HOME/s.yaml'"],
  ])(
    "quotes an argument holding %s as a shell would read it back",
    async (_, arg, written) => {
      await show({
        ...CONFIGURATION,
        process: {
          ...CONFIGURATION.process,
          command_line: ["sentinel serve", "--sentinel", arg],
        },
      });
      expect(value("Process", "Command line")).toBe(
        `sentinel serve --sentinel ${written}`
      );
    }
  );

  it("says so when started from Python, and without a record log", async () => {
    await show({
      ...CONFIGURATION,
      process: {
        ...CONFIGURATION.process,
        record_log_id: null,
        command_line: null,
      },
    });
    expect(value("Process", "Command line")).toBe("Started from Python");
    expect(value("Process", "Record log id")).toBe("none");
    expect(card("Process").queryByRole("button")).toBeNull();
  });
});

describe("sentinel card", () => {
  it("shows a single monitor with its registry name, kind, stages and params", async () => {
    await show(CONFIGURATION);
    const tree = card("Sentinel").getByRole("list", { name: "Sentinel" });
    const item = within(tree);
    expect(item.getByText("refusal_check")).toBeTruthy();
    expect(item.getByText("my_monitors/refusal_check")).toBeTruthy();
    expect(item.getByText("monitor")).toBeTruthy();
    expect(
      within(item.getByRole("list", { name: "Stages" }))
        .getAllByRole("listitem")
        .map((li) => li.textContent)
    ).toEqual(["Model output"]);
    expect(value("Sentinel", "threshold")).toBe("0.8");
  });

  it("nests children under the param that holds them, three levels deep", async () => {
    const long = "x".repeat(300);
    await show({
      ...CONFIGURATION,
      sentinel: [
        sentinelNode("sequential", {
          kind: "protocol",
          stages: null,
          children: [
            {
              param: "children",
              nodes: [
                sentinelNode("threshold", {
                  kind: "protocol",
                  version: 2,
                  params: {
                    terminate_at: { "*": 0.9, "a.b": 0.75 },
                    note: long,
                  },
                  children: [
                    {
                      param: "monitors",
                      nodes: [
                        sentinelNode("audit", {
                          registry_name: "pkg/step_log",
                          stages: ["tool_call", "tool_result"],
                        }),
                      ],
                    },
                  ],
                }),
              ],
            },
          ],
        }),
      ],
    });
    const top = card("Sentinel").getByRole("list", { name: "Sentinel" });
    const children = within(top).getByRole("list", { name: "children" });
    const monitors = within(children).getByRole("list", { name: "monitors" });
    expect(within(monitors).getByText("audit")).toBeTruthy();
    expect(within(monitors).getByText("pkg/step_log")).toBeTruthy();
    expect(within(children).getByText("v2")).toBeTruthy();
    expect(value("Sentinel", "terminate_at")).toBe('{"*":0.9,"a.b":0.75}');
    expect(card("Sentinel").getByText(long).getAttribute("title")).toBe(long);
    // A node whose stages aren't known shows none, rather than an empty list.
    expect(within(top).getAllByRole("list", { name: "Stages" })).toHaveLength(
      2
    );
  });

  it("draws sibling nodes that share a name", async () => {
    await show({
      ...CONFIGURATION,
      sentinel: [
        sentinelNode("step_log", { params: { level: "info" } }),
        sentinelNode("step_log", { params: { level: "debug" } }),
      ],
    });
    expect(card("Sentinel").getAllByText("step_log")).toHaveLength(2);
    expect(card("Sentinel").getByText("debug")).toBeTruthy();
  });

  it("says none for an empty sentinel", async () => {
    await show({ ...CONFIGURATION, sentinel: [] });
    expect(card("Sentinel").getByText("none")).toBeTruthy();
    expect(card("Sentinel").queryByRole("list")).toBeNull();
  });

  it("leaves out the registry name when it is the name", async () => {
    await show({
      ...CONFIGURATION,
      sentinel: [sentinelNode("observe_only", { kind: "protocol" })],
    });
    expect(card("Sentinel").getAllByText("observe_only")).toHaveLength(1);
  });

  const marked = () =>
    card("Sentinel")
      .getAllByRole("listitem")
      .filter((item) => item.getAttribute("aria-current") === "true")
      .map((item) => item.querySelector("span")?.textContent);

  const gate = sentinelNode("gate", { kind: "protocol" });
  const inner = sentinelNode("inner", {
    kind: "protocol",
    children: [{ param: "protocols", nodes: [gate] }],
  });

  it.each([
    [
      "a protocol under the one at the top, named without it",
      [
        sentinelNode("sequential", {
          kind: "protocol",
          children: [{ param: "protocols", nodes: [inner] }],
        }),
      ],
      "inner/gate",
      ["gate"],
    ],
    [
      "the protocol at the top, by its own name",
      [sentinelNode("sequential", { kind: "protocol" })],
      "sequential",
      ["sequential"],
    ],
    [
      "a protocol under one of several at the top, named with it",
      [inner, sentinelNode("other", { kind: "protocol" })],
      "inner/gate",
      ["gate"],
    ],
    [
      "a protocol under the one at the top, named with it",
      [inner],
      "inner/gate",
      ["gate"],
    ],
    ["no protocol where none has the name", [inner], "missing", []],
    [
      "no monitor of the name",
      [sentinelNode("gate"), sentinelNode("other")],
      "gate",
      [],
    ],
  ])(
    "marks %s, and scrolls its top into view",
    async (_, sentinel, protocol, names) => {
      const scrolled: [string | null, unknown][] = [];
      Element.prototype.scrollIntoView = function (this: Element, how) {
        scrolled.push([this.getAttribute("aria-current"), how]);
      };
      await show(
        { ...CONFIGURATION, sentinel },
        200,
        `/configuration?protocol=${encodeURIComponent(protocol)}`
      );
      expect(marked()).toEqual(names);
      expect(scrolled).toEqual(names.map(() => ["true", { block: "start" }]));
    }
  );

  it.each([
    ["last", (nested: typeof inner, direct: typeof gate) => [nested, direct]],
    ["first", (nested: typeof inner, direct: typeof gate) => [direct, nested]],
  ])(
    "marks only the protocol named as written where another has the name without the top one, and comes %s",
    async (_, ordered) => {
      const scrolled: (string | null)[] = [];
      Element.prototype.scrollIntoView = function (this: Element) {
        scrolled.push(this.getAttribute("aria-current"));
      };
      const nested = sentinelNode("outer", {
        kind: "protocol",
        children: [
          {
            param: "protocols",
            nodes: [
              sentinelNode("gate", {
                kind: "protocol",
                registry_name: "nested_gate",
              }),
            ],
          },
        ],
      });
      const direct = sentinelNode("gate", {
        kind: "protocol",
        registry_name: "direct_gate",
      });
      await show(
        {
          ...CONFIGURATION,
          sentinel: [
            sentinelNode("outer", {
              kind: "protocol",
              children: [
                { param: "protocols", nodes: ordered(nested, direct) },
              ],
            }),
          ],
        },
        200,
        `/configuration?protocol=${encodeURIComponent("outer/gate")}`
      );

      const current = card("Sentinel")
        .getAllByRole("listitem")
        .filter((item) => item.getAttribute("aria-current") === "true");
      expect(current).toHaveLength(1);
      expect(current[0]?.textContent).toContain("nested_gate");
      expect(scrolled).toEqual(["true"]);
    }
  );
});

describe("model roles card", () => {
  it("lists each role's model, then the default generate settings", async () => {
    await show({
      ...CONFIGURATION,
      generate_config: [
        { key: "max_connections", value: 10, withheld: false },
        { key: "timeout", value: 120, withheld: false },
        { key: "extra_headers", value: ["x-run", "x-team"], withheld: false },
        {
          key: "adaptive_connections",
          value: ADAPTIVE_CONNECTIONS,
          withheld: false,
        },
        { key: "secret_thing", value: null, withheld: true },
      ],
    });
    const roles = card("Model roles");
    expect(roles.getAllByRole("row").map((row) => row.textContent)).toEqual([
      "RoleModelOverrides",
      "graderopenai/gpt-5none",
    ]);
    // a role with no settings of its own has nothing to open
    expect(roles.queryByRole("button")).toBeNull();
    expect(value("Model roles", "max_connections")).toBe("10");
    expect(value("Model roles", "timeout")).toBe("2m");
    expect(roles.getByText("2m").getAttribute("title")).toBe("120 seconds");
    expect(value("Model roles", "extra_headers")).toBe("x-run, x-team");
    expect(value("Model roles", "adaptive_connections")).toBe(
      "min 1, max 64, start 8, cooldown 30s, decrease_factor 0.5, scale_up_percent 0.2"
    );
    expect(value("Model roles", "secret_thing")).toBe("set (hidden)");
  });

  it("never shows the value of a setting the server marked hidden, in text or in a tip", async () => {
    await show({
      ...CONFIGURATION,
      model_roles: [
        {
          role: "grader",
          model: "openai/gpt-5-mini",
          settings: [{ key: "role_secret", value: 987654321, withheld: true }],
        },
      ],
      generate_config: [
        { key: "secret_thing", value: ["planted-2"], withheld: true },
        { key: "secret_list", value: { planted_3: 987654321 }, withheld: true },
      ],
    });
    fireEvent.click(
      card("Model roles").getByRole("button", { name: "grader" })
    );

    expect(value("Model roles", "role_secret")).toBe("set (hidden)");
    expect(value("Model roles", "secret_thing")).toBe("set (hidden)");
    expect(value("Model roles", "secret_list")).toBe("set (hidden)");
    expect(document.body.innerHTML).not.toMatch(/planted|987654321/);
  });

  it.each([
    [16, "16"],
    [false, "false"],
    [true, "true"],
  ])("writes adaptive_connections of %s as %s", async (given, text) => {
    await show({
      ...CONFIGURATION,
      generate_config: [
        { key: "adaptive_connections", value: given, withheld: false },
      ],
    });
    expect(value("Model roles", "adaptive_connections")).toBe(text);
  });

  it("says none when there are no roles and no settings", async () => {
    await show({ ...CONFIGURATION, model_roles: [], generate_config: [] });
    const roles = card("Model roles");
    expect(roles.queryByRole("table")).toBeNull();
    expect(roles.getAllByText("none")).toHaveLength(2);
  });

  it("says the roles are not known for another host", async () => {
    await show({ ...CONFIGURATION, model_roles: null, generate_config: null });
    const roles = card("Model roles");
    expect(roles.getByText("Not available for this host")).toBeTruthy();
    expect(roles.queryByRole("table")).toBeNull();
    expect(roles.queryByText("Default generate settings")).toBeNull();
  });

  it("opens a role to show the settings it sets itself", async () => {
    await show({
      ...CONFIGURATION,
      model_roles: [
        { role: "monitor", model: "openai/gpt-5", settings: [] },
        {
          role: "grader",
          model: "openai/gpt-5-mini",
          settings: [
            { key: "attempt_timeout", value: 30, withheld: false },
            { key: "extra_headers", value: ["x-grader"], withheld: false },
          ],
        },
      ],
      generate_config: [{ key: "max_retries", value: 3, withheld: false }],
    });
    const roles = card("Model roles");
    expect(roles.getAllByRole("row").map((row) => row.textContent)).toEqual([
      "RoleModelOverrides",
      "monitoropenai/gpt-5none",
      "graderopenai/gpt-5-mini2",
    ]);
    const opener = roles.getByRole("button", { name: "grader" });
    expect(opener.getAttribute("aria-expanded")).toBe("false");
    expect(roles.queryByText("attempt_timeout")).toBeNull();

    fireEvent.click(opener);
    expect(opener.getAttribute("aria-expanded")).toBe("true");
    expect(value("Model roles", "attempt_timeout")).toBe("30s");
    expect(value("Model roles", "extra_headers")).toBe("x-grader");
    // the defaults stay under the table
    expect(value("Model roles", "max_retries")).toBe("3");

    fireEvent.click(opener);
    expect(roles.queryByText("attempt_timeout")).toBeNull();
  });

  it("lists twelve roles as twelve rows, and says how many", async () => {
    await show({
      ...CONFIGURATION,
      model_roles: Array.from({ length: 12 }, (_, i) => ({
        role: `judge_${i}`,
        model: `openai/model-${i}`,
        settings: [],
      })),
    });
    const roles = card("Model roles");
    expect(roles.getByText("12 roles")).toBeTruthy();
    expect(roles.getAllByRole("rowheader")).toHaveLength(12);
    expect(roles.getByText("Default generate settings")).toBeTruthy();
  });
});

describe("tasks", () => {
  it("has no card of its own, now that Tasks is a tab", async () => {
    await show({ ...CONFIGURATION, tasks_loaded: 900 });
    expect(screen.queryByRole("region", { name: "Tasks" })).toBeNull();
  });
});

describe("endpoints card", () => {
  const cells = (row: HTMLElement) =>
    [...row.querySelectorAll("th, td")].map((cell) => cell.textContent);

  it("lists each endpoint on a row: its URL as written, limits and how many headers", async () => {
    await show({
      ...CONFIGURATION,
      endpoints: [
        endpoint("classifier", {
          url: "https://classify.example.com/v1?key=${CLASSIFIER_KEY}",
          methods: ["GET", "POST"],
          timeout: 90,
          max_retries: 0,
          idempotent: true,
          headers: ["authorization", "x-team"],
        }),
        endpoint("siem"),
      ],
    });
    const endpoints = card("Endpoints");
    expect(endpoints.getByText("2 endpoints")).toBeTruthy();
    const [head, ...rows] = endpoints.getAllByRole("row");
    expect(
      within(head ?? document.body)
        .getAllByRole("columnheader")
        .map((th) => th.textContent)
    ).toEqual(["Endpoint", "URL", "Timeout", "Retries", "Headers"]);
    expect(rows.map(cells)).toEqual([
      [
        "classifier",
        "https://classify.example.com/v1?key=${CLASSIFIER_KEY}",
        "90s",
        "0",
        "2",
      ],
      ["siem", "https://siem.example.com/", "30s", "2", "0"],
    ]);
    expect(endpoints.queryByRole("link")).toBeNull();
  });

  it("opens a row in place to show the rest of its endpoint, and closes it", async () => {
    await show({
      ...CONFIGURATION,
      endpoints: [
        endpoint("classifier", {
          methods: ["GET", "POST"],
          idempotent: true,
          headers: ["authorization", "x-team"],
        }),
        endpoint("siem"),
      ],
    });
    const endpoints = card("Endpoints");
    const opener = endpoints.getByRole("button", { name: "classifier" });
    expect(opener.getAttribute("aria-expanded")).toBe("false");
    expect(endpoints.queryAllByRole("term")).toHaveLength(0);

    fireEvent.click(opener);

    expect(opener.getAttribute("aria-expanded")).toBe("true");
    expect(
      endpoints
        .getAllByRole("term")
        .map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])
    ).toEqual([
      ["URL", "https://classifier.example.com/"],
      ["Methods", "GET, POST"],
      ["Idempotent", "yes"],
      ["Header names", "authorization, x-team"],
    ]);
    expect(
      endpoints
        .getByRole("button", { name: "siem" })
        .getAttribute("aria-expanded")
    ).toBe("false");

    fireEvent.click(opener);
    expect(endpoints.queryAllByRole("term")).toHaveLength(0);
  });

  it("lists twenty endpoints as twenty rows", async () => {
    await show({
      ...CONFIGURATION,
      endpoints: Array.from({ length: 20 }, (_, i) => endpoint(`service-${i}`)),
    });
    const endpoints = card("Endpoints");
    expect(endpoints.getByText("20 endpoints")).toBeTruthy();
    expect(endpoints.getAllByRole("rowheader")).toHaveLength(20);
  });

  it("says none when there are none", async () => {
    await show({ ...CONFIGURATION, endpoints: [] });
    expect(card("Endpoints").getByText("none")).toBeTruthy();
    expect(card("Endpoints").queryByRole("table")).toBeNull();
  });
});

describe("the page's sections", () => {
  const NAMES = ["Sentinel", "Model roles", "Endpoints", "Settings", "Process"];

  const sections = () =>
    within(screen.getByRole("navigation", { name: "Configuration sections" }));

  it("come one under another, the sentinel first, as the list above them names them", async () => {
    await show(CONFIGURATION);
    expect(
      screen
        .getAllByRole("region")
        .map(
          (region) =>
            document.getElementById(
              region.getAttribute("aria-labelledby") ?? ""
            )?.textContent
        )
    ).toEqual(NAMES);
    expect(
      sections()
        .getAllByRole("button")
        .map((button) => button.textContent)
    ).toEqual(NAMES);
  });

  it("scrolls to the section a click on the list names, and marks it", async () => {
    const scrolled: string[] = [];
    // jsdom has no scrollIntoView, so the page's own check finds this one.
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
    await show(CONFIGURATION);
    const current = () =>
      sections()
        .getAllByRole("button")
        .filter((button) => button.getAttribute("aria-current") === "true")
        .map((button) => button.textContent);

    fireEvent.click(sections().getByRole("button", { name: "Endpoints" }));

    expect(current()).toEqual(["Endpoints"]);
    expect(scrolled).toEqual(["configuration-endpoints"]);
    expect(
      document
        .getElementById("configuration-endpoints")
        ?.contains(screen.getByRole("region", { name: "Endpoints" }))
    ).toBe(true);
  });
});

describe("the section the list marks as the page scrolls", () => {
  const TOPS: Record<string, number> = {
    "configuration-sentinel": 0,
    "configuration-model-roles": 300,
    "configuration-endpoints": 600,
    "configuration-settings": 900,
    "configuration-process": 1384,
  };
  const HEIGHT = 700;
  const LENGTH = 1734;

  const sections = () =>
    within(screen.getByRole("navigation", { name: "Configuration sections" }));
  const current = () =>
    sections()
      .getAllByRole("button")
      .filter((button) => button.getAttribute("aria-current") === "true")
      .map((button) => button.textContent);

  // Lays the sections out as a browser would, and returns how to scroll.
  const laidOut = async () => {
    let at = 0;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element) {
        const top = TOPS[this.id];
        if (top === undefined) return new DOMRect(0, 0, 1000, HEIGHT);
        const next = Object.values(TOPS).find((other) => other > top);
        return new DOMRect(0, top - at, 1000, (next ?? LENGTH) - top);
      }
    );
    Element.prototype.scrollIntoView = () => undefined;
    await show(CONFIGURATION);
    const scroller = document.getElementById("configuration-sentinel")
      ?.parentElement?.parentElement;
    if (!scroller) throw new Error("no scroller");
    Object.defineProperties(scroller, {
      scrollTop: { get: () => at },
      scrollHeight: { get: () => LENGTH },
      clientHeight: { get: () => HEIGHT },
    });
    return async (to: number) => {
      at = to;
      fireEvent.scroll(scroller);
      await advance(1100);
    };
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is the one at the top, and the last one only where the page can scroll no further", async () => {
    const scroll = await laidOut();

    // Settings is at the top, Process is in view and 150px are left to scroll
    await scroll(884);
    expect(current()).toEqual(["Settings"]);

    await scroll(LENGTH - HEIGHT);
    expect(current()).toEqual(["Process"]);

    await scroll(310);
    expect(current()).toEqual(["Model roles"]);
  });

  it("is the one a click chose until the page is scrolled from where the click left it", async () => {
    const scroll = await laidOut();
    await scroll(LENGTH - HEIGHT);

    fireEvent.click(sections().getByRole("button", { name: "Settings" }));
    expect(current()).toEqual(["Settings"]);
    await scroll(LENGTH - HEIGHT);
    expect(current()).toEqual(["Settings"]);

    await scroll(310);
    expect(current()).toEqual(["Model roles"]);
  });
});

describe("loading and errors", () => {
  const RIGHT = ["Sentinel", "Process", "Model roles", "Endpoints"];

  it("shows one error, in the Settings card, and no other card", async () => {
    await show({ error: "no" }, 500);
    await advance(1000);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    for (const name of RIGHT) {
      expect(screen.queryByRole("region", { name })).toBeNull();
    }
  });

  it("treats an answer without the other cards' fields as the wrong shape", async () => {
    const older: Partial<ConfigurationResponse> = {
      groups: CONFIGURATION.groups,
      tasks_loaded: CONFIGURATION.tasks_loaded,
      certificate_expires: CONFIGURATION.certificate_expires,
    };
    await show(older);
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.textContent).toContain(
      "The server returned settings the page couldn't read."
    );
    expect(screen.queryByRole("region", { name: "Process" })).toBeNull();
  });
});
