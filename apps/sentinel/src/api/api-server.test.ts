// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { CONFIGURATION, setting, STATUS } from "../test/fixtures";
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
  ])("rejects a configuration with %s", async (_, body) => {
    server.use(http.get("*/api/configuration", () => HttpResponse.json(body)));
    await expect(apiServer().getConfiguration()).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  it.each([
    ["status", () => apiServer().getStatus()],
    ["configuration", () => apiServer().getConfiguration()],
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
