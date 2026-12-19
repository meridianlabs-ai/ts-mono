import {
  testModelEvent,
  testScore,
  testScoreEvent,
  testUserMessage,
} from "@tsmono/inspect-common/testing";

import { createTranscript } from "../src/test/objectFactories";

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

test("prev/next follows the sorted, filtered results list, including for a result opened by URL from another scanner", async ({
  page,
  network,
}) => {
  mockScanResults(
    network,
    "alpha",
    // Out of input order: the list sorts by source id, so it reads a1, a2, a3.
    [
      createScanResultRow("a3", { transcript_source_id: "source-3" }),
      createScanResultRow("a1", { transcript_source_id: "source-1" }),
      createScanResultRow("a2", {
        transcript_source_id: "source-2",
        value: false,
      }),
    ],
    { input_type: "message", input: { id: "m-1", role: "user", content: "hi" } }
  );
  mockScanResults(
    network,
    "beta",
    [
      createScanResultRow("b2", { transcript_source_id: "source-2" }),
      createScanResultRow("b1", { transcript_source_id: "source-1" }),
    ],
    { input_type: "message", input: { id: "m-1", role: "user", content: "hi" } }
  );

  await page.goto(scanResultsRoute("alpha"));
  const next = page.getByRole("button", { name: "Next result", exact: true });
  const previous = page.getByRole("button", {
    name: "Previous result",
    exact: true,
  });
  await page.getByText("a1 explanation").first().click();
  await expect(page).toHaveURL(/\/a1\?/);
  // The list hides negative results by default, so Next skips a2.
  await next.click();
  await expect(page).toHaveURL(/\/a3\?/);
  await previous.click();
  await expect(page).toHaveURL(/\/a1\?/);
  await next.click();
  await expect(page).toHaveURL(/\/a3\?/);

  await page.evaluate(() => {
    location.hash = location.hash
      .replace("/a3?", "/b1?")
      .replace("scanner=alpha", "scanner=beta");
  });
  await expect(page).toHaveURL(/\/b1\?/);
  await expect(page.getByText("b1 explanation").first()).toBeVisible();
  await next.click();
  await expect(page).toHaveURL(/\/b2\?/);
});

test("a score citation in the result value previews the score alongside chat", async ({
  page,
  network,
}) => {
  mockScanResults(
    network,
    "citations",
    [
      createScanResultRow("mixed", {
        value_type: "array",
        value: JSON.stringify(["Grade [E1]"]),
        event_references: JSON.stringify([
          { type: "event", id: "score1", cite: "[E1]" },
        ]),
      }),
    ],
    {
      input_type: "transcript",
      input: createTranscript({
        messages: [testUserMessage({ content: "Top-level chat" })],
        events: [
          testScoreEvent({
            uuid: "score1",
            score: testScore({ explanation: "Cited score detail" }),
          }),
          testModelEvent({ input_refs: [[0, 1]] }),
        ],
      }),
      input_data: { messages: [testUserMessage()], calls: [] },
    }
  );

  await page.goto(scanResultsRoute("citations"));
  await page.getByText("mixed explanation").first().click();
  await expect(page.getByText("Top-level chat")).toBeVisible();
  await page.locator('a[data-ref-id="score1"]').hover();
  await expect(page.getByText("Cited score detail")).toBeVisible();
});

test("an Events link falls back to Result when the row has no detail UUID", async ({
  page,
  network,
}) => {
  mockScanResults(
    network,
    "legacy",
    [createScanResultRow("old-row", { uuid: null })],
    { input_type: "transcript", input: null }
  );
  const route = scanResultsRoute("legacy").replace("?", "/old-row?");
  await page.goto(route + "&tab=transcript");
  await expect(page.getByText("No input for this result")).toBeVisible();
  await expect(page.getByText("old-row explanation")).toBeVisible();
});
