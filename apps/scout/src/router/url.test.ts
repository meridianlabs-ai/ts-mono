import { describe, expect, it } from "vitest";

import {
  getRailParam,
  getValidationParam,
  isValidScanPath,
  kRailQueryParam,
  kValidationQueryParam,
  kValidationSetQueryParam,
  nextRailValue,
  parseScanResultPath,
  transcriptRoute,
  updateRailParam,
  updateValidationParam,
} from "./url";

describe("scan paths", () => {
  it.each([
    "scan_id=scan-000",
    "team/scan_id=3oUGqQCpPQ9WSNPV4oy7Fe",
    "team/scan_id=3oUGqQCpPQ9WSNPV4oy7Fe2",
    "team/scan_id=online-scan-check-zy4zq8m2k7x1p9wd",
    "scan_id=parent/scan_id=子集_1.0",
  ])("keeps %s intact with or without a result", (scanPath) => {
    expect(isValidScanPath(scanPath)).toBe(true);
    expect(parseScanResultPath(scanPath)).toEqual({ scanPath });
    expect(parseScanResultPath(`${scanPath}/result-a`)).toEqual({
      scanPath,
      scanResultUuid: "result-a",
    });
  });

  it.each(["team/scan_id=", "team/not_scan_id=3oUGqQCpPQ9WSNPV4oy7Fe"])(
    "rejects %s as a scan or result parent",
    (path) => {
      expect(isValidScanPath(path)).toBe(false);
      expect(
        parseScanResultPath(`${path}/result-a`).scanResultUuid
      ).toBeUndefined();
    }
  );
});

describe("validation param helpers", () => {
  it("opens the validation sidebar with validation=1", () => {
    const params = new URLSearchParams(
      "sidebar=search&tab=transcript-events&other=keep"
    );
    const next = updateValidationParam(params, true);
    expect(next.get(kValidationQueryParam)).toBe("1");
    expect(next.has("sidebar")).toBe(false);
    expect(getValidationParam(next)).toBe(true);
    expect(next.get("tab")).toBe("transcript-events");
    expect(next.get("other")).toBe("keep");
    expect(params.has(kValidationQueryParam)).toBe(false);
  });

  it("does not treat the search sidebar as validation", () => {
    expect(getValidationParam(new URLSearchParams("search=1"))).toBe(false);
  });

  it("deep-links a validation set via the rail param", () => {
    const route = transcriptRoute(
      "transcripts",
      "sample-1",
      undefined,
      "/tmp/cases.csv"
    );
    expect(route).toContain(`${kRailQueryParam}=validation`);
    expect(route).toContain(kValidationSetQueryParam);
  });
});

describe("rail param", () => {
  it("sets and reads the rail panel id", () => {
    const next = updateRailParam(new URLSearchParams(), "search");
    expect(next.get(kRailQueryParam)).toBe("search");
    expect(getRailParam(next)).toBe("search");
  });

  it("clears the param when given undefined", () => {
    const params = new URLSearchParams("rail=validation");
    const next = updateRailParam(params, undefined);
    expect(next.has(kRailQueryParam)).toBe(false);
    expect(getRailParam(next)).toBeUndefined();
  });

  it("switching writes the new id (mutually exclusive)", () => {
    const params = new URLSearchParams("rail=search");
    const next = updateRailParam(params, "validation");
    expect(next.get(kRailQueryParam)).toBe("validation");
  });

  it("ignores unknown values", () => {
    expect(getRailParam(new URLSearchParams("rail=bogus"))).toBeUndefined();
  });

  it("nextRailValue toggles the active id off and switches otherwise", () => {
    expect(nextRailValue("search", "search")).toBeUndefined();
    expect(nextRailValue("search", "validation")).toBe("validation");
    expect(nextRailValue(undefined, "search")).toBe("search");
  });
});
