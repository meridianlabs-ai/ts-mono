/**
 * Chunked-sample transcript e2e tests: scrolling a transcript whose rows load
 * a chunk at a time, read through the zip. Row decoding and row accounting
 * are unit-tested alongside the chunked data layer.
 */

import { expect, test } from "./fixtures/app";
import { serveEvalFiles } from "./fixtures/serve-eval-file";

// src/log_data/chunked/fixtures/README.md: three events per chunk, so this
// 41-event agent sample loads in 14 chunks and opens mostly as placeholders.
// Its tool calls run visit_machine first and read_email_inbox last.
const fixture = {
  path: new URL(
    "../src/log_data/chunked/fixtures/logs/chunked/2024-11-21T07-19-57-08-00_solo-agent_KLVSy7Dn9tHf7WCHbFmbPY.eval",
    import.meta.url
  ),
  logFile: "solo-agent.eval",
  preview: {
    task: "solo-agent",
    model: "openai/gpt-4o-mini",
    status: "success",
  },
};

const transcriptUrl = "/#/logs/solo-agent.eval/samples/sample/1/1/transcript";

// Real time: a wheel notch's newly revealed chunk gives no DOM signal until
// its rows load.
const WHEEL_NOTCH_MS = 100;
// Real time: nothing in the DOM says the rows under a landing have loaded and
// the list has re-anchored on them.
const ROWS_SETTLE_MS = 1000;

test("wheel scrolling reaches the end of a chunked transcript", async ({
  page,
  network,
}) => {
  serveEvalFiles(network, [fixture]);
  await page.goto(transcriptUrl);
  const firstToolCall = page.getByText("visit_machine").first();
  await expect(firstToolCall).toBeVisible();

  // Twice the transcript's height in travel: a notch that loads a chunk must
  // not cost the distance already covered.
  await firstToolCall.hover();
  for (let notch = 0; notch < 40; notch++) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(WHEEL_NOTCH_MS);
  }

  await expect(page.getByText("ID: 118").first()).toBeInViewport();
});

test("a chunked transcript stays where a long scroll lands while its rows load", async ({
  page,
  network,
}) => {
  serveEvalFiles(network, [fixture]);
  await page.goto(transcriptUrl);
  const firstToolCall = page.getByText("visit_machine").first();
  await expect(firstToolCall).toBeVisible();

  // One scroll past everything loaded, as a scrollbar drag or End does.
  await firstToolCall.hover();
  await page.mouse.wheel(0, 100_000);
  await page.waitForTimeout(ROWS_SETTLE_MS);

  await expect(page.getByText("browse_products_online").first()).toBeVisible();
  await expect(page.getByText("visit_machine")).toHaveCount(0);
});
