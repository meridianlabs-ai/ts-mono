/**
 * Chunked-sample transcript e2e tests: scrolling a transcript whose rows load
 * a chunk at a time, read through the zip. Row accounting and the
 * scroll-anchor rules are unit-tested beside the data layer and the panel.
 */

import { expect, test } from "./fixtures/app";
import { serveEvalFiles } from "./fixtures/serve-eval-file";

// src/log_data/chunked/fixtures/README.md: three events per chunk, so this
// 41-event agent sample loads in 14 chunks and opens mostly as placeholders.
// Its tool calls run visit_machine first and read_email_inbox last.
const agentFixture = {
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
const agentTranscript = "/#/logs/solo-agent.eval/samples/sample/1/1/transcript";
// The tool calls of the sample's last third.
const lateToolCall = /read_email|browse_products_online|send_email/;

// Real time: nothing in the DOM says a newly revealed chunk has loaded.
const WHEEL_NOTCH_MS = 100;
const ROWS_SETTLE_MS = 1000;

const onScreen = (elements: Element[]) =>
  elements.filter((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return bottom > 0 && top < window.innerHeight;
  }).length;

test("wheel scrolling reaches the end of a chunked transcript", async ({
  page,
  network,
}) => {
  serveEvalFiles(network, [agentFixture]);
  await page.goto(agentTranscript);
  const firstToolCall = page.getByText("visit_machine").first();
  await expect(firstToolCall).toBeVisible();

  // Twice the transcript's height: loading a chunk must not cost distance.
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
  serveEvalFiles(network, [agentFixture]);
  await page.goto(agentTranscript);
  const firstToolCall = page.getByText("visit_machine").first();
  await expect(firstToolCall).toBeVisible();

  // One scroll past everything loaded, as a scrollbar drag or End does.
  await firstToolCall.hover();
  await page.mouse.wheel(0, 100_000);
  await page.waitForTimeout(ROWS_SETTLE_MS);

  // Unloaded rows have estimated heights, so the landing row is not fixed.
  await expect
    .poll(() => page.getByText(lateToolCall).evaluateAll(onScreen))
    .toBeGreaterThan(0);
  await expect(page.getByText("visit_machine")).toHaveCount(0);
});
