// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import type { VSCodeApi } from "@tsmono/util";

import { readBundleContext, resolveApiSource } from "./apiSource";

const docWithContext = (json: string | undefined): Document => {
  const doc = document.implementation.createHTMLDocument();
  if (json !== undefined) {
    const script = doc.createElement("script");
    script.id = "scout_context";
    script.type = "application/json";
    script.textContent = json;
    doc.head.append(script);
  }
  return doc;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("readBundleContext", () => {
  it("reads the bundler's scout_context tag", () => {
    expect(
      readBundleContext(
        docWithContext('{"bundle": true, "bundleBaseUrl": "./api"}'),
        "",
        false
      )
    ).toEqual({ bundleBaseUrl: "./api" });
  });

  it("accepts the tag without a base URL", () => {
    expect(
      readBundleContext(docWithContext("{bundle: true}"), "", false)
    ).toEqual({ bundleBaseUrl: undefined });
  });

  it("ignores a non-string base URL", () => {
    expect(
      readBundleContext(
        docWithContext('{"bundle": true, "bundleBaseUrl": 5}'),
        "",
        false
      )
    ).toEqual({ bundleBaseUrl: undefined });
  });

  it("stays in live mode without bundle: true or with a broken tag", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(readBundleContext(docWithContext(undefined), "", false)).toBe(
      undefined
    );
    expect(
      readBundleContext(docWithContext('{"bundle": "yes"}'), "", false)
    ).toBe(undefined);
    expect(readBundleContext(docWithContext("{not json"), "", false)).toBe(
      undefined
    );
  });

  it("honors ?bundle= only on the dev server", () => {
    const search = "?bundle=true&bundle_base=https://elsewhere.example/api";
    expect(readBundleContext(docWithContext(undefined), search, false)).toBe(
      undefined
    );
    expect(readBundleContext(docWithContext(undefined), search, true)).toEqual({
      bundleBaseUrl: "https://elsewhere.example/api",
    });
  });

  it("prefers the tag over the dev URL fallback", () => {
    expect(
      readBundleContext(
        docWithContext('{"bundle": true, "bundleBaseUrl": "./api"}'),
        "?bundle=true&bundle_base=https://elsewhere.example/api",
        true
      )
    ).toEqual({ bundleBaseUrl: "./api" });
  });
});

describe("resolveApiSource", () => {
  const vscodeApi: VSCodeApi = {
    postMessage: () => {},
    getState: () => undefined,
    setState: () => {},
  };
  const context = { bundleBaseUrl: "./api" };

  it("picks VS Code first, then a bundle, then the server", () => {
    expect(resolveApiSource(vscodeApi, context).kind).toBe("vscode");
    expect(resolveApiSource(undefined, context)).toEqual({
      kind: "static",
      context,
    });
    expect(resolveApiSource(undefined, undefined).kind).toBe("server");
  });
});
