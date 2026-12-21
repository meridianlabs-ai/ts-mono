// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import {
  CONFIGURATION,
  IN_FLIGHT,
  sentinelNode,
  setting,
  STATUS,
} from "../test/fixtures";
import { server } from "../test/setup-msw";

import { apiServer, UnexpectedResponseError } from "./api-server";

describe("apiServer", () => {
  it("reads the status", async () => {
    server.use(http.get("*/api/status", () => HttpResponse.json(STATUS)));
    await expect(apiServer().getStatus()).resolves.toEqual(STATUS);
  });

  it.each([401, 500])("raises an ApiError with status %i", async (status) => {
    server.use(
      http.get("*/api/status", () =>
        HttpResponse.json({ error: "no" }, { status })
      )
    );
    await expect(apiServer().getStatus()).rejects.toMatchObject({ status });
  });

  it("rejects a body that is not a status", async () => {
    server.use(http.get("*/api/status", () => HttpResponse.json({ nope: 1 })));
    await expect(apiServer().getStatus()).rejects.toThrow();
  });

  it("asks with a relative path, so the app works under any base", async () => {
    const seen: string[] = [];
    const spy: typeof fetch = (input, init) => {
      const path =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      seen.push(path);
      return fetch(new URL(path, location.href), init);
    };
    server.use(http.get("*/api/status", () => HttpResponse.json(STATUS)));
    await apiServer(spy).getStatus();
    expect(seen).toEqual(["api/status"]);
  });

  it("reads the configuration", async () => {
    server.use(
      http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION))
    );
    await expect(apiServer().getConfiguration()).resolves.toEqual(
      CONFIGURATION
    );
  });

  it("reads a configuration with no roles, model settings or command line", async () => {
    const body = {
      ...CONFIGURATION,
      process: { ...CONFIGURATION.process, command_line: null },
      model_roles: null,
      generate_config: null,
      endpoints: [],
    };
    server.use(http.get("*/api/configuration", () => HttpResponse.json(body)));
    await expect(apiServer().getConfiguration()).resolves.toEqual(body);
  });

  it.each([
    ["no groups", { ...CONFIGURATION, groups: undefined }],
    [
      "a setting with an unknown source",
      {
        ...CONFIGURATION,
        groups: [
          { name: "X", settings: [{ ...setting("x"), source: "environment" }] },
        ],
      },
    ],
    [
      "a list value that is not strings",
      {
        ...CONFIGURATION,
        groups: [{ name: "X", settings: [{ ...setting("x"), value: [1] }] }],
      },
    ],
    [
      "none of the right column's fields, as a server before them sent",
      {
        groups: CONFIGURATION.groups,
        tasks_loaded: CONFIGURATION.tasks_loaded,
        certificate_expires: CONFIGURATION.certificate_expires,
      },
    ],
    ["no endpoints", { ...CONFIGURATION, endpoints: undefined }],
    [
      "a nested node with an unknown stage",
      {
        ...CONFIGURATION,
        sentinel: [
          {
            ...sentinelNode("layer", { kind: "protocol" }),
            children: [
              {
                param: "monitors",
                nodes: [{ ...sentinelNode("inner"), stages: ["elsewhere"] }],
              },
            ],
          },
        ],
      },
    ],
    [
      "a model setting whose value is text",
      {
        ...CONFIGURATION,
        generate_config: [{ key: "timeout", value: "2m", withheld: false }],
      },
    ],
  ])("rejects a configuration with %s", async (_, body) => {
    server.use(http.get("*/api/configuration", () => HttpResponse.json(body)));
    await expect(apiServer().getConfiguration()).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  it("reads the calls in flight", async () => {
    server.use(http.get("*/api/in-flight", () => HttpResponse.json(IN_FLIGHT)));
    await expect(apiServer().getInFlight()).resolves.toEqual(IN_FLIGHT);
  });

  it.each([
    ["a missing count", { ...IN_FLIGHT, running: undefined }],
    ["a count that is text", { ...IN_FLIGHT, judging: "14" }],
    ["a fractional count", { ...IN_FLIGHT, human_review: 1.5 }],
    ["a negative count", { ...IN_FLIGHT, running: -1 }],
    ["a limit of zero", { ...IN_FLIGHT, max_agent_calls: 0 }],
  ])("rejects calls in flight with %s", async (_, body) => {
    server.use(http.get("*/api/in-flight", () => HttpResponse.json(body)));
    await expect(apiServer().getInFlight()).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  it.each([
    ["status", () => apiServer().getStatus()],
    ["configuration", () => apiServer().getConfiguration()],
    ["in-flight", () => apiServer().getInFlight()],
  ])(
    "reports a %s body that is not JSON as an unexpected response",
    async (path, get) => {
      server.use(
        http.get(`*/api/${path}`, () => HttpResponse.html("<p>no</p>"))
      );
      await expect(get()).rejects.toBeInstanceOf(UnexpectedResponseError);
    }
  );
});
