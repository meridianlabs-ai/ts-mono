import { describe, expect, it } from "vitest";

import { encodeBase64Url } from "@tsmono/util";

import { embeddedRoute } from "./useWindowMessaging";

const kScansDir = "/home/test/.scans";
const kScanRoute = `/scan/${encodeBase64Url(kScansDir)}/scan_id=abc`;

describe("embeddedRoute", () => {
  it("opens the host's scanner through the route", () => {
    expect(
      embeddedRoute(
        {
          type: "updateState",
          url: `${kScansDir}/scan_id=abc`,
          scanner: "toxicity",
        },
        kScansDir
      )
    ).toBe(`${kScanRoute}?scanner=toxicity`);
  });

  it("leaves the scanner to the default when the host names none", () => {
    expect(
      embeddedRoute(
        { type: "updateState", url: `${kScansDir}/scan_id=abc` },
        kScansDir
      )
    ).toBe(kScanRoute);
  });
});
