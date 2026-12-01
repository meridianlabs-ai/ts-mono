import { expect, test } from "./fixtures/app";
import {
  createScanResultRow,
  mockScanResults,
  scanResultsRoute,
} from "./fixtures/scan-results";

test("a result with an error opens on Error after another result's Result tab was clicked", async ({
  page,
  network,
}) => {
  mockScanResults(
    network,
    "tabs",
    [
      createScanResultRow("passed"),
      createScanResultRow("failed", { scan_error: "Scanner crashed" }),
    ],
    {
      input_type: "message",
      input: { id: "m-1", role: "assistant", content: "Scanned message" },
    }
  );

  await page.goto(scanResultsRoute("tabs"));
  await page.getByText("passed explanation").first().click();
  await expect(page).toHaveURL(/\/passed\?/);
  await page.getByRole("tab", { name: "Info", exact: true }).click();
  await page.getByRole("tab", { name: "Result", exact: true }).click();
  await page.getByRole("link", { name: "Back", exact: true }).click();

  await page.getByText("Scanner crashed").first().click();
  await expect(page).toHaveURL(/\/failed\?/);
  await expect(
    page.getByRole("tab", { name: "Error", exact: true })
  ).toHaveAttribute("aria-selected", "true");
});
