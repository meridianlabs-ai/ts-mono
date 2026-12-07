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
        value:
          id === "r01"
            ? "x".repeat(400)
            : "a string value long enough to widen its column".repeat(2),
        value_type: "string",
        // Long and short id lines, which mustn't move a row's columns.
        transcript_task_set: "swe_bench_verified_mini",
        transcript_task_id:
          Number(id.slice(1)) % 2 === 0 ? "django__django-11099-and-more" : "t",
        transcript_model: "openai/gpt-4o-mini-2024-07-18",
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
  // r01's long value mustn't widen the list, or it snaps sideways as r01 unmounts.
  expect(
    await headerRow
      .locator("..")
      .evaluate((el) => el.scrollWidth - el.clientWidth)
  ).toBe(0);

  for (const id of ids.slice(1, 40)) {
    await page.keyboard.press("ArrowDown");
    await expect(selected).toContainText(`${id} explanation`);
    await expect(selected).toBeInViewport({ ratio: 0.9 });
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
  await expect(headerRow).toBeInViewport();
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

  // A search that hides the selection shows the top; clearing it shows it again.
  const scroller = headerRow.locator("..");
  const search = page.getByPlaceholder("Search");
  await search.fill("r1");
  await expect(page.getByText("r19 explanation")).toBeVisible();
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0);
  await search.fill("");
  await expect(selected).toContainText("r40 explanation");
  await expect(selected).toBeInViewport();

  // Narrow: the header scrolls sideways, spans every column, and stays over them.
  await page.setViewportSize({ width: 700, height: 720 });
  await scroller.evaluate((el) => (el.scrollLeft = 120));
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBe(120);
  const valueTitle = await page
    .getByRole("button", { name: "Value", exact: true })
    .boundingBox();
  const valueCell = await selected.getByText(/^a string value/).boundingBox();
  expect(valueTitle?.x).toBeCloseTo(valueCell?.x ?? 0, 0);
  const header = await headerRow.boundingBox();
  expect((header?.x ?? 0) + (header?.width ?? 0)).toBeGreaterThanOrEqual(
    (valueCell?.x ?? 0) + (valueCell?.width ?? 0)
  );
});
