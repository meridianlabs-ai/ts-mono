import { http, HttpResponse } from "msw";

import { encodeBase64Url } from "@tsmono/util";

import type { ScansResponse, Status } from "../src/types/api-types";

import { expect, test } from "./fixtures/app";
import {
  createScanResultRow,
  mockScanners,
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

  // Back to the first result, the first group's header shows above it.
  await page.keyboard.press("ControlOrMeta+ArrowUp");
  await expect(selected).toContainText("r02 explanation");
  // The first "even" is the group header (rows have the label too).
  const groupHeader = await page
    .getByText("even", { exact: true })
    .first()
    .boundingBox();
  const columnHeader = await page
    .getByRole("button", { name: "Result", exact: true })
    .locator("..")
    .boundingBox();
  expect(groupHeader?.y).toBeGreaterThanOrEqual(
    (columnHeader?.y ?? 0) + (columnHeader?.height ?? 0) - 1
  );
  expect(groupHeader?.y).toBeLessThan((await selected.boundingBox())?.y ?? 0);
});

const resultRows = (prefix: string) =>
  [1, 2, 3].map((n) =>
    createScanResultRow(`${prefix}0${n}`, {
      transcript_source_id: `${prefix}0${n}`,
    })
  );
const messageInput = {
  input_type: "message" as const,
  input: { id: "m-1", role: "user" as const, content: "hi" },
};

test("arrow keys step through the next scanner's results after switching", async ({
  page,
  network,
}) => {
  mockScanners(
    network,
    { alpha: resultRows("a"), beta: resultRows("b") },
    messageInput
  );
  // No ?scanner=, so the first scanner shows by default.
  await page.goto(scanResultsRoute("alpha").replace(/\?.*$/, ""));
  const selected = page.locator("[role=button][aria-current=true]");
  await expect(selected).toContainText("a01 explanation");
  await page.keyboard.press("ArrowDown");
  await expect(selected).toContainText("a02 explanation");

  // Switching from the scanner shown by default selects the new one's first.
  await page.getByText("beta", { exact: true }).click();
  await expect(selected).toContainText("b01 explanation");
  await page.keyboard.press("ArrowDown");
  await expect(selected).toContainText("b02 explanation");

  // Clicking the scanner already shown keeps the selection.
  await page.getByText("beta", { exact: true }).click();
  await expect(selected).toContainText("b02 explanation");

  await page.getByText("alpha", { exact: true }).click();
  await expect(selected).toContainText("a01 explanation");
});

test("Enter on a focused column header sorts; after stepping it opens the result", async ({
  page,
  network,
}) => {
  mockScanResults(network, "alpha", resultRows("a"), messageInput);
  await page.goto(scanResultsRoute("alpha"));
  const selected = page.locator("[role=button][aria-current=true]");
  await expect(selected).toContainText("a01 explanation");
  const firstRow = page.locator("[role=button][tabindex='0']").first();
  await expect(firstRow).toContainText("a01 explanation");

  await page.getByRole("button", { name: "Result", exact: true }).focus();
  // Neither arrow can move past the first result, so the header keeps focus.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ControlOrMeta+ArrowUp");
  await page.keyboard.press("Enter");
  await expect(firstRow).toContainText("a03 explanation");
  await expect(selected).toContainText("a01 explanation");

  // A mouse click leaves focus on the header; stepping hands it back to the list.
  await page.getByRole("button", { name: "Result", exact: true }).click();
  await expect(firstRow).toContainText("a01 explanation");
  await page.keyboard.press("ArrowDown");
  await expect(selected).toContainText("a02 explanation");
  await page.keyboard.press("Enter");
  await expect(selected).toHaveCount(0);
  await expect(page).toHaveURL(/a02/);
  await page.goBack();

  // With the header focused after a sort click, Cmd/Ctrl+Enter still opens
  // the selected result in a new tab.
  await page.getByRole("button", { name: "Result", exact: true }).click();
  const newTab = page.context().waitForEvent("page");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(await newTab).toHaveURL(/a02/);
});

test("Enter after clicking a scanner opens the selected result", async ({
  page,
  network,
}) => {
  mockScanners(
    network,
    { alpha: resultRows("a"), beta: resultRows("b") },
    messageInput
  );
  await page.goto(scanResultsRoute("alpha"));
  const selected = page.locator("[role=button][aria-current=true]");
  await page.getByText("beta", { exact: true }).click();
  await expect(selected).toContainText("b01 explanation");
  await page.keyboard.press("Enter");
  await expect(selected).toHaveCount(0);
  await expect(page).toHaveURL(/b01/);
});
