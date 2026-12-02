import { testModelEvent } from "@tsmono/inspect-common/testing";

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

test("collapsing an event in one result leaves the same event expanded in another", async ({
  page,
  network,
}) => {
  // Events without a uuid get positional ids, which repeat across results.
  mockScanResults(
    network,
    "collapse",
    [createScanResultRow("first"), createScanResultRow("second")],
    {
      input_type: "events",
      input: [
        testModelEvent({ model: "model-one" }),
        testModelEvent({ model: "model-two" }),
      ],
    }
  );
  const collapseToggles = () =>
    page.getByRole("button", { name: /^(Collapse|Expand) / });

  await page.goto(scanResultsRoute("collapse"));
  await page.getByText("first explanation").first().click();
  await expect(page).toHaveURL(/\/first\?/);
  await collapseToggles().first().click();
  await expect(collapseToggles().first()).toHaveAttribute(
    "aria-expanded",
    "false"
  );

  await page.getByRole("link", { name: "Back", exact: true }).click();
  await page.getByText("second explanation").first().click();
  await expect(page).toHaveURL(/\/second\?/);
  await expect(collapseToggles().first()).toHaveAttribute(
    "aria-expanded",
    "true"
  );
});
