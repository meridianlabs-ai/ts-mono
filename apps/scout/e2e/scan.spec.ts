import { http, HttpResponse } from "msw";

import { encodeBase64Url } from "@tsmono/util";

import type { ScansResponse, Status } from "../src/types/api-types";

import { expect, test } from "./fixtures/app";
import {
  createScanResultRow,
  mockScanResults,
  scanResultsRoute,
} from "./fixtures/scan-results";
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
            options: { max_transcripts: 25 },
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

test("arrow keys step through a grouped results list in its shown order", async ({
  page,
  network,
}) => {
  // Thirty results labelled odd/even, so grouping by label reorders them.
  const rows = Array.from({ length: 30 }, (_, i) => {
    const n = String(i + 1).padStart(2, "0");
    return createScanResultRow(`r${n}`, {
      transcript_source_id: `s${n}`,
      label: (i + 1) % 2 === 0 ? "even" : "odd",
    });
  });
  mockScanResults(network, "parity", rows, {
    input_type: "message",
    input: { id: "m-1", role: "user", content: "hi" },
  });

  await page.goto(scanResultsRoute("parity"));
  await expect(page.getByText("r01 explanation")).toBeVisible();
  const groupBy = page.locator("select:has(option[value=label])");
  await groupBy.selectOption("label");
  // The list ignores arrow keys while a select has focus.
  await groupBy.blur();

  const selected = page.locator("[role=button][aria-current=true]");
  // Cmd/Ctrl+ArrowUp selects the first shown result: the even group's first.
  await page.keyboard.press("ControlOrMeta+ArrowUp");
  await expect(selected).toContainText("r02 explanation");

  const shown = [
    ...Array.from(
      { length: 15 },
      (_, i) => `r${String(2 * i + 2).padStart(2, "0")}`
    ),
    ...Array.from(
      { length: 15 },
      (_, i) => `r${String(2 * i + 1).padStart(2, "0")}`
    ),
  ];
  for (const id of shown.slice(1)) {
    await page.keyboard.press("ArrowDown");
    await expect(selected).toContainText(`${id} explanation`);
  }
});

test("the selected result stays in view in a long results list", async ({
  page,
  network,
}) => {
  const ids = Array.from(
    { length: 60 },
    (_, i) => `r${String(i + 1).padStart(2, "0")}`
  );
  mockScanResults(
    network,
    "long",
    ids.map((id) =>
      createScanResultRow(id, { transcript_source_id: `s${id.slice(1)}` })
    ),
    { input_type: "message", input: { id: "m-1", role: "user", content: "hi" } }
  );

  await page.goto(scanResultsRoute("long"));
  const selected = page.locator("[role=button][aria-current=true]");
  await expect(selected).toContainText("r01 explanation");

  // The header's columns get the same width as the rows' (a scrollbar
  // beside the rows must not shift them).
  const headerRow = page
    .getByRole("button", { name: "Result", exact: true })
    .locator("..");
  expect(await headerRow.evaluate((el) => el.clientWidth)).toBe(
    await selected.evaluate((el) => el.clientWidth)
  );

  for (const id of ids.slice(1, 40)) {
    await page.keyboard.press("ArrowDown");
    await expect(selected).toContainText(`${id} explanation`);
    await expect(selected).toBeInViewport();
  }

  // Back from the result, the list shows the result again.
  await page.keyboard.press("Enter");
  await expect(selected).toHaveCount(0);
  await page.goBack();
  await expect(selected).toContainText("r40 explanation");
  await expect(selected).toBeInViewport();
});
