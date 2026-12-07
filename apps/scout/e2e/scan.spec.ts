import { http, HttpResponse } from "msw";

import { encodeBase64Url } from "@tsmono/util";

import type { ScansResponse, Status } from "../src/types/api-types";

import { expect, test } from "./fixtures/app";
import {
  createScanRow,
  createScansResponse,
  createStatus,
} from "./fixtures/test-data";

const SCANS_DIR = "/home/test/project/.scans";
const SCAN_ID = "aBcDeFgHiJkLmNoPqRsTuV";
const SCAN_LOCATION = `${SCANS_DIR}/scan_id=${SCAN_ID}`;
const SCAN_RELATIVE_PATH = `scan_id=${SCAN_ID}`;

test("clicking a scan row opens the scan detail panel", async ({
  page,
  network,
}) => {
  network.use(
    http.post("*/api/v2/scans/:dir", () =>
      HttpResponse.json<ScansResponse>(
        createScansResponse([
          createScanRow({
            scan_id: SCAN_ID,
            scan_name: "eval-safety",
            location: SCAN_LOCATION,
          }),
        ])
      )
    ),
    http.get("*/api/v2/scans/:dir/:scanPath", () =>
      HttpResponse.json<Status>(
        createStatus({
          location: SCAN_LOCATION,
          spec: {
            scan_id: SCAN_ID,
            scan_name: "eval-safety",
            options: { max_transcripts: 25, record_input: "copy" },
            packages: {},
            scanners: {},
            timestamp: "2024-01-15T10:30:00Z",
          },
        })
      )
    )
  );

  await page.goto("/#/scans");
  await expect(page.locator("#scan-job-footer")).toContainText(/\b1 item\b/);
  await page.getByText("eval-safety").first().click();

  await expect(page.locator("h1")).toContainText("eval-safety");
  await expect(page.getByText("Complete")).toBeVisible();
});

test.describe("with React Query retries disabled", () => {
  test.use({ disableRetries: true });

  test("scan panel shows error state when scan API fails", async ({
    page,
    network,
  }) => {
    network.use(
      http.get("*/api/v2/scans/:dir/:scanPath", () =>
        HttpResponse.text("Internal Server Error", { status: 500 })
      )
    );

    const encodedDir = encodeBase64Url(SCANS_DIR);
    await page.goto(`/#/scan/${encodedDir}/${SCAN_RELATIVE_PATH}`);

    await expect(page.getByText("Error Loading Scan")).toBeVisible();
  });
});
