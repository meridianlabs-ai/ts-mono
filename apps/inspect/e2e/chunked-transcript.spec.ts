/**
 * Chunked-sample transcript e2e tests: scrolling and event links in a
 * transcript whose rows load a chunk at a time, read through the zip. Row
 * accounting, the scroll-anchor rules and event-link lookup are unit-tested
 * beside the data layer and the panel.
 */

import { expect, test } from "./fixtures/app";
import { serveEvalFiles } from "./fixtures/serve-eval-file";

// 41 events at three per chunk (src/log_data/chunked/fixtures/README.md), so
// most rows open as placeholders. visit_machine is its first tool call.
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

// Its events carry uuids, and the score event that ends it has not loaded
// when the sample opens.
const scoredFixture = {
  path: new URL(
    "../src/log_data/chunked/fixtures/logs/chunked/ais-decoder.eval",
    import.meta.url
  ),
  logFile: "ais-decoder.eval",
  preview: { task: "ais-decoder", model: "openai/gpt-5.4", status: "success" },
};
const eventUrl = (id: string, logFile = scoredFixture.logFile) =>
  `/#/logs/${logFile}/samples/sample/1/1/transcript?event=${id}`;

// Real time: nothing in the DOM says a newly revealed chunk has loaded.
const WHEEL_NOTCH_MS = 100;
const ROWS_SETTLE_MS = 1000;

const topEdge = (element: Element) => element.getBoundingClientRect().top;

// A title sticks to the top edge while its row is scrolled through, so a
// title that has to move is one further down.
const textOfLastOnScreen = (elements: Element[]) =>
  elements.findLast((element) => {
    const { top } = element.getBoundingClientRect();
    return top >= 0 && top < window.innerHeight;
  })?.textContent ?? "";

// Scrolls a button's scroller by 100px and clicks the button in one task, so
// the click's render lands before the scroll event. Returns how far it moved.
const scrollThenClick = async (button: HTMLElement) => {
  const scrolls = (element: Element) =>
    /auto|scroll/.test(getComputedStyle(element).overflowY) &&
    element.scrollHeight > element.clientHeight;
  const ancestors: Element[] = [];
  for (let el = button.parentElement; el; el = el.parentElement) {
    ancestors.push(el);
  }
  const scroller = ancestors.find(scrolls) ?? document.documentElement;
  const before = button.getBoundingClientRect().top;
  scroller.scrollTop += 100;
  button.click();
  await new Promise((resolve) => setTimeout(resolve, 1000));
  return before - button.getBoundingClientRect().top;
};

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

  // More travel than the transcript is tall: loading a chunk must not cost distance.
  await firstToolCall.hover();
  for (let notch = 0; notch < 40; notch++) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(WHEEL_NOTCH_MS);
  }

  // The sample's last row.
  await expect(
    page.getByText("Sample completed: exceeded message limit")
  ).toBeInViewport();
});

test("one long scroll through a chunked transcript ends in its last third, not back at the start", async ({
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

test("a chunked transcript scrolled back to the top shows its first row where it started", async ({
  page,
  network,
}) => {
  serveEvalFiles(network, [agentFixture]);
  await page.goto(agentTranscript);
  const firstToolCall = page.getByText("visit_machine").first();
  await expect(firstToolCall).toBeVisible();
  const start = await firstToolCall.evaluate(topEdge);

  // Far enough down to collapse the sample header, which expands again at the top.
  await firstToolCall.hover();
  for (let notch = 0; notch < 6; notch++) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(WHEEL_NOTCH_MS);
  }
  await expect(firstToolCall).not.toBeInViewport();
  await page.mouse.wheel(0, -100_000);
  await page.waitForTimeout(ROWS_SETTLE_MS);

  await expect.poll(() => firstToolCall.evaluate(topEdge)).toBe(start);
});

test("a chunked transcript keeps a slow scroll of one pixel at a time", async ({
  page,
  network,
}) => {
  serveEvalFiles(network, [agentFixture]);
  await page.goto(agentTranscript);
  const firstToolCall = page.getByText("visit_machine").first();
  await expect(firstToolCall).toBeVisible();
  await firstToolCall.hover();
  for (let notch = 0; notch < 4; notch++) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(WHEEL_NOTCH_MS);
  }
  await page.waitForTimeout(ROWS_SETTLE_MS);
  const title = await page
    .getByText(/[\d,]+ tokens/)
    .evaluateAll(textOfLastOnScreen);
  expect(title).toContain("tokens");
  const modelCall = page.getByText(title, { exact: true });
  const before = await modelCall.evaluate(topEdge);

  for (let step = 0; step < 25; step++) {
    await page.mouse.wheel(0, 1);
  }
  await page.waitForTimeout(ROWS_SETTLE_MS);

  const moved = before - (await modelCall.evaluate(topEdge));
  expect(moved).toBeGreaterThan(23);
  expect(moved).toBeLessThan(27);
});

test("a chunked transcript keeps a scroll that a render overtakes", async ({
  page,
  network,
}) => {
  serveEvalFiles(network, [agentFixture]);
  await page.goto(agentTranscript);
  const firstToolCall = page.getByText("visit_machine").first();
  await expect(firstToolCall).toBeVisible();
  await firstToolCall.hover();
  for (let notch = 0; notch < 5; notch++) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(WHEEL_NOTCH_MS);
  }
  await page.waitForTimeout(ROWS_SETTLE_MS);

  const moved = await page
    .getByRole("button", { name: /^Collapse Model Call/ })
    .last()
    .evaluate(scrollThenClick);

  expect(moved).toBeGreaterThan(98);
  expect(moved).toBeLessThan(102);
});

test("a chunked transcript keeps its place when the event filter changes", async ({
  page,
  network,
}) => {
  serveEvalFiles(network, [agentFixture]);
  await page.goto(agentTranscript);
  const firstToolCall = page.getByText("visit_machine").first();
  await expect(firstToolCall).toBeVisible();
  await firstToolCall.hover();
  for (let notch = 0; notch < 8; notch++) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(WHEEL_NOTCH_MS);
  }
  const title = await page
    .getByText(/[\d,]+ tokens/)
    .evaluateAll(textOfLastOnScreen);
  expect(title).toContain("tokens");
  const modelCall = page.getByText(title, { exact: true });
  const before = await modelCall.evaluate(topEdge);

  // The sample has no error events, so the rows are the same, but any filter
  // change rebuilds them as placeholders.
  await page.getByRole("button", { name: /Events:/ }).click();
  await page.getByRole("checkbox", { name: "Error", exact: true }).click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(ROWS_SETTLE_MS);

  const moved = (await modelCall.evaluate(topEdge)) - before;
  expect(Math.abs(moved)).toBeLessThan(5);
});

test("an event link opens a chunked transcript at that event", async ({
  page,
  network,
}) => {
  serveEvalFiles(network, [scoredFixture]);
  // The second model call. Its text starts just under the sticky chrome:
  // a row earlier puts it past 500px, a row later above the viewport.
  await page.goto(eventUrl("T55VCXdGEsMYKAMf887ZKh"));
  const secondCall = page.getByText("map the workspace structure");
  await expect.poll(() => secondCall.evaluate(topEdge)).toBeGreaterThan(100);
  await expect.poll(() => secondCall.evaluate(topEdge)).toBeLessThan(350);

  // The score event, in a chunk the first link never loaded.
  const scoreEvent = eventUrl("2wynLrmrqu2Au35zaCNVZL");
  const score = page.getByRole("tab", { name: "Explanation" });
  await page.goto(scoreEvent);
  await expect(score).toBeInViewport();

  // A link into a collapsed span lands on the span and leaves it collapsed.
  // The agent span holds whole chunks of events, and rows follow it.
  await page.goto(eventUrl(""));
  await page.getByRole("button", { name: "Collapse agent: codex_cli" }).click();
  await page.goto(eventUrl("T55VCXdGEsMYKAMf887ZKh"));
  const collapsedAgent = page.getByRole("button", {
    name: "Expand agent: codex_cli",
  });
  // A row lower and it is under the sticky chrome, with the next span on top.
  await expect
    .poll(() => collapsedAgent.evaluate(topEdge))
    .toBeGreaterThan(120);
  await expect(secondCall).toHaveCount(0);
  await collapsedAgent.click();

  // A link can name a span, as agent-card results do: here the scorer's.
  await page.goto(eventUrl("T55VCXdGEsMYKAMf887ZKh"));
  await expect(score).not.toBeInViewport();
  await page.goto(eventUrl("3WdKiUsdRYdyZDQyzBzwa8"));
  await expect(score).toBeInViewport();
});

test("an event link lands on a row that had no placeholder, with every event type shown", async ({
  page,
  network,
}) => {
  serveEvalFiles(network, [scoredFixture]);
  await page.goto(eventUrl(""));
  await expect(page.getByText("solver: inspect_swe/codex_cli")).toBeVisible();
  await page.getByRole("button", { name: /Events:/ }).click();
  for (const hiddenByDefault of [
    "Anchor",
    "Branch",
    "Checkpoint",
    "Sample Init",
    "Sandbox",
    "State",
    "Store",
  ]) {
    await page
      .getByRole("checkbox", { name: hiddenByDefault, exact: true })
      .click();
  }
  await page.keyboard.press("Escape");

  // The last logger event shares its chunk with a hidden span, so the chunk's
  // estimate rounds to no rows. Rows above it resize as they load.
  await page.goto(eventUrl("FSQLSzTAygNhTah2RZzWUd"));
  const lastWarning = page.getByText(/Exiting span created/).last();
  await expect.poll(() => lastWarning.evaluate(topEdge)).toBeGreaterThan(100);
  await expect.poll(() => lastWarning.evaluate(topEdge)).toBeLessThan(350);
});

test("an event link lands in another open log that has the same sample and event", async ({
  page,
  network,
}) => {
  const copy = { ...scoredFixture, logFile: "ais-decoder-copy.eval" };
  serveEvalFiles(network, [scoredFixture, copy]);
  const scoreEvent = "2wynLrmrqu2Au35zaCNVZL";
  const score = page.getByRole("tab", { name: "Explanation" });
  // Open both first: a log still loading remounts the transcript by itself.
  await page.goto(eventUrl(scoreEvent, copy.logFile));
  await expect(score).toBeInViewport();
  await page.goto(eventUrl(scoreEvent));
  await expect(score).toBeInViewport();
  await score.hover();
  await page.mouse.wheel(0, -100_000);
  await expect(score).not.toBeInViewport();

  await page.goto(eventUrl(scoreEvent, copy.logFile));
  await expect(score).toBeInViewport();
});

test("an event link to a missing event says so, and an empty one is no link", async ({
  page,
  network,
}) => {
  serveEvalFiles(network, [scoredFixture]);
  await page.goto(eventUrl("no-such-event"));

  const notFound = page.getByText("Event not found in this sample.");
  const firstSolver = page.getByText("solver: inspect_swe/codex_cli");
  await expect(notFound).toBeVisible();
  await expect(firstSolver).toBeInViewport();

  // An empty param is no link.
  await page.goto(eventUrl(""));
  await expect(firstSolver).toBeInViewport();
  await expect(notFound).toHaveCount(0);
});
