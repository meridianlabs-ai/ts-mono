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

test("a scanner switched in the sidebar or the URL shows the picked result, or else its first", async ({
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

  // Back to the URL without ?scanner= shows the default scanner, not the last
  // one shown, with its pick.
  await page.goto(scanResultsRoute("beta"));
  await expect(selected).toContainText("b01 explanation");
  await page.goBack();
  await expect(selected).toContainText("a02 explanation");

  // The picked result (a02) isn't beta's, so beta shows its first.
  await page.getByText("beta", { exact: true }).click();
  await expect(selected).toContainText("b01 explanation");
  // Nothing was picked in beta, so alpha shows a02 again.
  await page.getByText("alpha", { exact: true }).click();
  await expect(selected).toContainText("a02 explanation");

  await page.getByText("beta", { exact: true }).click();
  await expect(selected).toContainText("b01 explanation");
  await page.keyboard.press("ArrowDown");
  await expect(selected).toContainText("b02 explanation");

  // Clicking the scanner already shown keeps the selection.
  await page.getByText("beta", { exact: true }).click();
  await expect(selected).toContainText("b02 explanation");

  // b02 is now the pick, so alpha shows its first.
  await page.getByText("alpha", { exact: true }).click();
  await expect(selected).toContainText("a01 explanation");

  // A scanner changed through the URL, or back to it, does the same.
  await page.keyboard.press("ArrowDown");
  await expect(selected).toContainText("a02 explanation");
  await page.goto(scanResultsRoute("beta"));
  await expect(selected).toContainText("b01 explanation");
  await page.keyboard.press("ArrowDown");
  await expect(selected).toContainText("b02 explanation");
  await page.goBack();
  await expect(selected).toContainText("a01 explanation");

  // Enter on a keyboard-focused scanner switches to it rather than opening the result.
  const betaButton = page.getByRole("button", { name: "beta" });
  await betaButton.focus();
  await page.keyboard.press("Enter");
  await expect(selected).toContainText("b02 explanation");
  await expect(betaButton).toBeFocused();
  await expect(page).toHaveURL(/scanner=beta/);
  await page.getByRole("button", { name: /^alpha/ }).focus();
  await page.keyboard.press("Enter");
  await expect(selected).toContainText("a01 explanation");

  // An arrow, even one at the list's edge, hands Enter back to the list.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(selected).toHaveCount(0);
  await expect(page).toHaveURL(/a01/);
  // Only the result page has a Result tab.
  const resultTab = page.getByRole("tab", { name: "Result", exact: true });
  await expect(resultTab).toBeVisible();
  await page.goBack();

  // A mouse click on a scanner leaves Enter with the list.
  await betaButton.click();
  await expect(selected).toContainText("b01 explanation");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/b01/);
  await expect(resultTab).toBeVisible();

  // So does a click on the project bar's Back: Enter reopens the result
  // rather than going back again.
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(selected).toContainText("b01 explanation");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/b01/);
  await expect(resultTab).toBeVisible();

  // And a click on Forward that lands on a list.
  await page.goBack();
  await page.goto(scanResultsRoute("alpha"));
  await expect(selected).toContainText("a01 explanation");
  await page.goBack();
  await expect(selected).toContainText("b01 explanation");
  await page.getByRole("button", { name: "Forward", exact: true }).click();
  await expect(selected).toContainText("a01 explanation");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/a01/);
  // Let the mocked result page load before the mocks go away.
  await expect(resultTab).toBeVisible();
});

test("Enter on a keyboard-focused tab or row acts on it alone, and after a mouse click on a tab or the view switch opens the result", async ({
  page,
  network,
}) => {
  mockScanResults(network, "alpha", resultRows("a"), messageInput);
  await page.goto(scanResultsRoute("alpha"));
  const selected = page.locator("[role=button][aria-current=true]");
  await expect(selected).toContainText("a01 explanation");

  const infoTab = page.getByRole("tab", { name: "Info" });
  await infoTab.focus();
  await page.keyboard.press("Enter");
  await expect(infoTab).toHaveAttribute("aria-selected", "true");
  await expect(infoTab).toBeFocused();
  await expect(page).not.toHaveURL(/a01/);

  // A mouse click on a tab, or on the list/dataframe switch, leaves Enter
  // with the list.
  const resultsTab = page.getByRole("tab", { name: "Results" });
  await resultsTab.click();
  await expect(selected).toContainText("a01 explanation");
  const listUrl = page.url();
  const resultTab = page.getByRole("tab", { name: "Result", exact: true });
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/a01/);
  await expect(resultTab).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "dataframe", exact: true }).click();
  // The dataframe shows no row selected, so Enter opens nothing there.
  await expect(page.getByRole("grid")).toBeVisible();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "list", exact: true }).click();
  await expect(selected).toContainText("a01 explanation");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/a01/);
  await expect(resultTab).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(listUrl);

  // A focused row opens itself, once: Back returns straight to the list.
  const a03 = page.getByRole("button", { name: /a03 explanation/ });
  await a03.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/a03/);
  await expect(resultTab).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(listUrl);
  await expect(selected).toContainText("a03 explanation");

  // With a row focused, an arrow step hands Enter to the list's selection.
  await a03.focus();
  await page.keyboard.press("ArrowUp");
  await expect(selected).toContainText("a02 explanation");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/a02/);
  // Let the mocked result page load before the mocks go away.
  await expect(page.getByText("a02 explanation")).toBeVisible();
});

test("Enter on a keyboard-focused column header sorts; Cmd/Ctrl+Enter, or Enter after a mouse sort or a step, opens the result", async ({
  page,
  network,
}) => {
  mockScanResults(network, "alpha", resultRows("a"), messageInput);
  await page.goto(scanResultsRoute("alpha"));
  const selected = page.locator("[role=button][aria-current=true]");
  await expect(selected).toContainText("a01 explanation");
  const header = page.getByRole("button", { name: "Result", exact: true });

  const rows = page.getByRole("button", { name: /explanation/ });
  await header.focus();
  await page.keyboard.press("Enter");
  await expect(rows.last()).toContainText("a01 explanation");
  // Nothing was picked, so the selection is the new first result.
  await expect(selected).toContainText("a03 explanation");

  // A mouse sort hands focus to the list, so Enter opens the selected result.
  await header.click();
  await expect(rows.first()).toContainText("a01 explanation");
  await page.keyboard.press("Enter");
  await expect(selected).toHaveCount(0);
  await expect(page).toHaveURL(/a01/);
  await page.goBack();

  // With the header focused, Cmd/Ctrl+Enter still opens the result in a new tab.
  await expect(selected).toContainText("a01 explanation");
  await header.focus();
  const newTab = page.context().waitForEvent("page");
  await page.keyboard.press("ControlOrMeta+Enter");
  const opened = await newTab;
  await expect(opened).toHaveURL(/a01/);
  await opened.close();

  // Stepping off a keyboard-focused header hands Enter back to the list.
  await header.focus();
  await page.keyboard.press("ArrowDown");
  await expect(selected).toContainText("a02 explanation");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/a02/);
  // Let the mocked result page load before the mocks go away.
  await expect(page.getByText("a02 explanation")).toBeVisible();
});

test("while a search hides the selection, the first shown result is selected and Enter opens it", async ({
  page,
  network,
}) => {
  mockScanResults(network, "alpha", resultRows("a"), messageInput);
  await page.goto(scanResultsRoute("alpha"));
  const selected = page.locator("[role=button][aria-current=true]");
  await expect(selected).toContainText("a01 explanation");
  await page.keyboard.press("ArrowDown");
  await expect(selected).toContainText("a02 explanation");

  const search = page.getByPlaceholder("Search");
  await search.fill("a03");
  // The list ignores keys while the search box has focus.
  await search.blur();
  await expect(selected).toContainText("a03 explanation");

  // Cmd/Ctrl+ArrowUp picks the shown first result, so it stays once the search clears.
  await page.keyboard.press("ControlOrMeta+ArrowUp");
  await search.fill("");
  await search.blur();
  await expect(page.getByText("a01 explanation")).toBeVisible();
  await expect(selected).toContainText("a03 explanation");

  // With nothing shown, an arrow leaves a focused header its Enter.
  await search.fill("zzz");
  await expect(selected).toHaveCount(0);
  const header = page.getByRole("button", { name: "Result", exact: true });
  await header.focus();
  await page.keyboard.press("ArrowUp");
  await expect(header).toBeFocused();

  await search.fill("a01");
  await search.blur();
  await expect(selected).toContainText("a01 explanation");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/a01/);
  // Let the mocked result page load before the mocks go away.
  await expect(page.getByText("a01 explanation")).toBeVisible();
});
