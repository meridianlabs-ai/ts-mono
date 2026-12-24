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

const show = async (body: JsonBodyType, status = 200) => {
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(body, { status }))
  );
  const router = createMemoryRouter(routes, {
    initialEntries: ["/configuration"],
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
    ).toEqual(["model_output"]);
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
});

describe("model roles card", () => {
  it("lists each role's model, then the settings for every judge model", async () => {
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
      "RoleModel",
      "graderopenai/gpt-5",
    ]);
    expect(value("Model roles", "max_connections")).toBe("10");
    expect(value("Model roles", "timeout")).toBe("2m");
    expect(roles.getByText("2m").getAttribute("title")).toBe("120 seconds");
    expect(value("Model roles", "extra_headers")).toBe("x-run, x-team");
    expect(value("Model roles", "adaptive_connections")).toBe(
      "min 1, max 64, start 8, cooldown 30s, decrease_factor 0.5, scale_up_percent 0.2"
    );
    expect(value("Model roles", "secret_thing")).toBe("set (hidden)");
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
    expect(roles.queryByText("Every judge model")).toBeNull();
  });
});

describe("tasks card", () => {
  it("lists each task of the server's tasks folder by its name and its samples", async () => {
    await show({
      ...CONFIGURATION,
      tasks_loaded: 2,
      tasks: [
        { task: "swe_fix", samples: 1_200 },
        { task: "weather_report", samples: 12 },
      ],
    });
    const tasks = card("Tasks");
    expect(tasks.getAllByRole("row").map((row) => row.textContent)).toEqual([
      "TaskSamples",
      "swe_fix1,200",
      "weather_report12",
    ]);
    expect(tasks.queryByText(/^The first/)).toBeNull();
  });

  it("says so where the folder has more tasks than are listed", async () => {
    await show({
      ...CONFIGURATION,
      tasks_loaded: 900,
      tasks: [{ task: "swe_fix", samples: 40 }],
    });
    expect(
      card("Tasks").getByText("The first 1 of 900 tasks, by name.")
    ).toBeTruthy();
  });

  it("says none where no task is registered beforehand", async () => {
    await show({ ...CONFIGURATION, tasks_loaded: null, tasks: [] });
    const tasks = card("Tasks");
    expect(tasks.getByText("none")).toBeTruthy();
    expect(tasks.queryByRole("table")).toBeNull();
  });
});

describe("endpoints card", () => {
  it("shows each endpoint's URL as written, limits and header names", async () => {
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
    expect(endpoints.getAllByRole("heading").map((h) => h.textContent)).toEqual(
      ["Endpoints", "classifier", "siem"]
    );
    const [first] = endpoints.getAllByRole("listitem");
    if (!first) throw new Error("no endpoint");
    const rows = within(first)
      .getAllByRole("term")
      .map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
    expect(rows).toEqual([
      ["URL", "https://classify.example.com/v1?key=${CLASSIFIER_KEY}"],
      ["Methods", "GET, POST"],
      ["Timeout", "90s"],
      ["Retries", "0"],
      ["Idempotent", "yes"],
      ["Headers", "authorization, x-team"],
    ]);
    expect(endpoints.queryByRole("link")).toBeNull();
  });

  it("is left out when there are none", async () => {
    await show({ ...CONFIGURATION, endpoints: [] });
    expect(screen.getByRole("region", { name: "Process" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Endpoints" })).toBeNull();
  });
});

describe("loading and errors", () => {
  const RIGHT = ["Process", "Sentinel", "Model roles", "Endpoints"];

  it("shows one error, in the Settings card, and no right column", async () => {
    await show({ error: "no" }, 500);
    await advance(1000);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    for (const name of RIGHT) {
      expect(screen.queryByRole("region", { name })).toBeNull();
    }
  });

  it("treats an answer without the right column's fields as the wrong shape", async () => {
    const older: Partial<ConfigurationResponse> = {
      groups: CONFIGURATION.groups,
      tasks_loaded: CONFIGURATION.tasks_loaded,
      certificate_expires: CONFIGURATION.certificate_expires,
    };
    await show(older);
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.textContent).toMatch(/Unexpected response shape/);
    expect(screen.queryByRole("region", { name: "Process" })).toBeNull();
  });
});
