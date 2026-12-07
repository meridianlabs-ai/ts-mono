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

  // Stepping back up, each row lands below the sticky header, not under it.
  for (const id of ids.slice(24, 39).reverse()) {
    await page.keyboard.press("ArrowUp");
    await expect(selected).toContainText(`${id} explanation`);
    const header = await headerRow.boundingBox();
    expect((await selected.boundingBox())?.y).toBeGreaterThanOrEqual(
      (header?.y ?? 0) + (header?.height ?? 0) - 1
    );
  }
  for (let i = 0; i < 15; i++) await page.keyboard.press("ArrowDown");

  // Back from the result, the list shows the result again.
  await page.keyboard.press("Enter");
  await expect(selected).toHaveCount(0);
  await page.goBack();
  await expect(selected).toContainText("r40 explanation");
  await expect(selected).toBeInViewport();

  // A new sort moves the selection; the list follows it.
  await page.getByRole("button", { name: "Result", exact: true }).click();
  await expect(selected).toContainText("r40 explanation");
  await expect(selected).toBeInViewport();

  // In a pane too narrow for the columns, the header scrolls sideways with them.
  await page.setViewportSize({ width: 420, height: 720 });
  const scroller = headerRow.locator("..");
  await scroller.evaluate((el) => (el.scrollLeft = 120));
  await expect
    .poll(async () => (await headerRow.boundingBox())?.x)
    .toBe((await selected.boundingBox())?.x);
  expect(await scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});
