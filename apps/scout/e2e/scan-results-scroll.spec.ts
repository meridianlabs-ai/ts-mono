import { expect, test } from "./fixtures/app";
import {
  createScanResultRow,
  mockScanResults,
  scanResultsRoute,
} from "./fixtures/scan-results";

// Headless Chromium hides scrollbars; the header has to line up beside a real one.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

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
      createScanResultRow(id, {
        transcript_source_id: `s${id.slice(1)}`,
        // Wide label and value columns, so a narrow pane scrolls sideways.
        label: "a-label-long-enough-to-widen-its-column",
        value: "a string value long enough to widen its column".repeat(2),
        value_type: "string",
      })
    ),
    {
      input_type: "message",
      input: { id: "m-1", role: "user", content: "hi" },
    }
  );

  await page.goto(scanResultsRoute("long"));
  const selected = page.locator("[role=button][aria-current=true]");
  await expect(selected).toContainText("r01 explanation");

  // A scrollbar beside the rows must not shift their columns from the header's.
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

  // In a pane too narrow for the columns, the header scrolls sideways with them.
  await page.setViewportSize({ width: 420, height: 720 });
  const list = selected.locator("xpath=ancestor::*[@data-index][1]/../..");
  await list.evaluate((el) => (el.scrollLeft = 120));
  await expect
    .poll(() => headerRow.evaluate((el) => el.scrollLeft))
    .toBeGreaterThan(0);
  expect(await headerRow.evaluate((el) => el.scrollLeft)).toBe(
    await list.evaluate((el) => el.scrollLeft)
  );
});
