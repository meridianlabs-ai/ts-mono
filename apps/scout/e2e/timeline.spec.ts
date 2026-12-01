import type { NetworkFixture } from "@msw/playwright";
import { http, HttpResponse } from "msw";

import { encodeBase64Url } from "@tsmono/util";

import type {
  MessagesEventsResponse,
  TranscriptInfo,
  TranscriptsResponse,
} from "../src/types/api-types";

import { expect, test } from "./fixtures/app";
import {
  createAnchorEvent,
  createMessagesEventsResponse,
  createModelEvent,
  createSpanBeginEvent,
  createSpanEndEvent,
  createTimeline,
  createTimelineScenario,
  createTimelineSpan,
  createTranscriptInfo,
  createTranscriptsResponse,
} from "./fixtures/test-data";

const TRANSCRIPTS_DIR = "/home/test/project/.transcripts";
const TRANSCRIPT_ID = "t-timeline-001";

/** Navigate directly to a transcript detail page with the given response data. */
function setupTranscriptWithTimeline(
  network: NetworkFixture,
  messagesEvents: MessagesEventsResponse
) {
  network.use(
    http.post("*/api/v2/transcripts/:dir", () =>
      HttpResponse.json<TranscriptsResponse>(
        createTranscriptsResponse([
          createTranscriptInfo({
            transcript_id: TRANSCRIPT_ID,
            task_id: "timeline-task",
            model: "claude-3",
          }),
        ])
      )
    ),
    http.get("*/api/v2/transcripts/:dir/:id/info", () =>
      HttpResponse.json<TranscriptInfo>(
        createTranscriptInfo({
          transcript_id: TRANSCRIPT_ID,
          task_id: "timeline-task",
          model: "claude-3",
        })
      )
    ),
    http.get("*/api/v2/transcripts/:dir/:id/messages-events", () =>
      HttpResponse.json<MessagesEventsResponse>(messagesEvents)
    )
  );
}

function transcriptUrl(): string {
  const encodedDir = encodeBase64Url(TRANSCRIPTS_DIR);
  return `/#/transcripts/${encodedDir}/${TRANSCRIPT_ID}`;
}

// ---------------------------------------------------------------------------
// P0: Swimlane selection filters the event list
// ---------------------------------------------------------------------------

test("clicking a swimlane row filters the event list to that agent", async ({
  page,
  network,
}) => {
  setupTranscriptWithTimeline(network, createTimelineScenario());
  await page.goto(transcriptUrl());

  const swimlane = page.getByRole("grid", { name: "Timeline swimlane" });
  const exploreCard = page.getByText("sub-agent: explore", { exact: true });
  await expect(exploreCard).toBeVisible();

  await swimlane.getByRole("row").filter({ hasText: "Build" }).click();

  await expect(page).toHaveURL(/selected=/);
  await expect(page.getByText("Building the feature").first()).toBeVisible();
  await expect(exploreCard).toBeHidden();
});

test("an event link stays on Events after a timeline selection clears the link", async ({
  page,
  network,
}) => {
  setupTranscriptWithTimeline(network, createTimelineScenario());
  await page.goto(
    `${transcriptUrl()}?tab=transcript-messages&event=evt-build-1`
  );
  const eventsTab = page.locator("#transcript-events");
  await expect(eventsTab).toHaveAttribute("aria-selected", "true");

  await page.getByRole("button", { name: "Transcript", exact: true }).click();

  await expect(page).not.toHaveURL(/event=/);
  // The root's agent cards render only in the Events list.
  await expect(
    page.getByText("sub-agent: explore", { exact: true })
  ).toBeVisible();
  await expect(eventsTab).toHaveAttribute("aria-selected", "true");
});

// ---------------------------------------------------------------------------
// P0: Swimlane row collapse/expand
// ---------------------------------------------------------------------------

test("clicking chevron collapses and expands child rows", async ({
  page,
  network,
}) => {
  setupTranscriptWithTimeline(network, createTimelineScenario());
  await page.goto(transcriptUrl());

  const swimlane = page.getByRole("grid", { name: "Timeline swimlane" });
  await expect(swimlane).toBeVisible();

  // Child rows should be visible initially (root is expanded by default)
  const exploreRow = swimlane.getByRole("row").filter({ hasText: "Explore" });
  await expect(exploreRow).toBeVisible();

  // Click the collapse button on the root row (the "Transcript" row has children)
  const collapseButton = swimlane
    .getByRole("button", { name: "Collapse" })
    .first();
  await collapseButton.click();

  // Child rows should now be hidden
  await expect(exploreRow).toBeHidden();

  // Click expand to bring them back
  const expandButton = swimlane.getByRole("button", { name: "Expand" }).first();
  await expandButton.click();

  await expect(exploreRow).toBeVisible();
});

// ---------------------------------------------------------------------------
// P0: Branch marker click expands row and enables branches
// ---------------------------------------------------------------------------

test("clicking chevron on row with branches enables showBranches and reveals branch rows", async ({
  page,
  network,
}) => {
  setupTranscriptWithTimeline(
    network,
    createTimelineScenario({ withBranch: true })
  );
  await page.goto(transcriptUrl());

  const swimlane = page.getByRole("grid", { name: "Timeline swimlane" });
  await expect(swimlane).toBeVisible();

  // Click the Expand chevron on the Build row
  const buildRow = swimlane.getByRole("row").filter({ hasText: "Build" });
  await buildRow.getByRole("button", { name: "Expand" }).click();

  // Branch row should now be visible (showBranches auto-enabled)
  const branchRow = swimlane.getByRole("row").filter({ hasText: "Branch 1" });
  await expect(branchRow).toBeVisible();
});

test("clicking branch marker auto-expands parent row", async ({
  page,
  network,
}) => {
  setupTranscriptWithTimeline(
    network,
    createTimelineScenario({ withBranch: true })
  );
  await page.goto(transcriptUrl());

  const swimlane = page.getByRole("grid", { name: "Timeline swimlane" });
  await expect(swimlane).toBeVisible();

  // Click the branch marker (diamond icon)
  const branchMarker = swimlane
    .getByRole("button", { name: "Toggle branches" })
    .first();
  await branchMarker.click();

  // Branch row should be visible immediately (parent auto-expanded)
  const branchRow = swimlane.getByRole("row").filter({ hasText: "Branch 1" });
  await expect(branchRow).toBeVisible();

  // Build row should show "Collapse" chevron (expanded state)
  const buildRow = swimlane.getByRole("row").filter({ hasText: "Build" });
  await expect(
    buildRow.getByRole("button", { name: "Collapse" })
  ).toBeVisible();
});

// ---------------------------------------------------------------------------
// P1: Transcript with no timeline data falls back gracefully
// ---------------------------------------------------------------------------

test("transcript without timeline data shows the event list without a swimlane", async ({
  page,
  network,
}) => {
  setupTranscriptWithTimeline(network, {
    messages: [{ role: "user", content: "Hello" }],
    events: [
      createModelEvent({
        uuid: "m1",
        startSec: 0,
        endSec: 2,
        content: "Flat event",
      }),
    ],
    timelines: [],
  });
  await page.goto(transcriptUrl());

  await expect(page.getByText("Flat event")).toBeVisible();
  await expect(
    page.getByRole("grid", { name: "Timeline swimlane" })
  ).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// Characterization: punch-down view stack
// ---------------------------------------------------------------------------

// The branch hangs off the nested Build agent rather than the root, the shape
// `timeline_branch()` produces inside a subagent.
function createNestedBranchScenario(): MessagesEventsResponse {
  const rootEvt = createModelEvent({
    uuid: "evt-root-1",
    startSec: 0,
    endSec: 2,
    tokens: 100,
    content: "Planning the work",
    spanId: "transcript",
  });
  const evt1 = createModelEvent({
    uuid: "evt-explore-1",
    startSec: 2,
    endSec: 5,
    tokens: 200,
    content: "Exploring the codebase",
    spanId: "explore",
  });
  const evt2 = createModelEvent({
    uuid: "evt-build-1",
    startSec: 8,
    endSec: 14,
    tokens: 400,
    content: "Building the feature",
    spanId: "build",
  });
  const anchorEvt = createAnchorEvent({
    anchorId: "fork-1",
    uuid: "evt-anchor-1",
    atSec: 9,
    spanId: "build",
  });
  const branchEvt = createModelEvent({
    uuid: "evt-branch-1",
    startSec: 10,
    endSec: 12,
    tokens: 150,
    content: "Branch attempt",
    spanId: "branch-1",
  });
  // The branch carries an agent span in its event stream so the spliced
  // standalone timeline has swimlane structure (otherwise the header — and
  // with it the back button — would not render).
  const branchSpanBegin = createSpanBeginEvent({
    id: "retry",
    name: "Retry",
    type: "agent",
    uuid: "evt-sb-retry",
    atSec: 11,
    spanId: "branch-1",
  });
  const branchInnerEvt = createModelEvent({
    uuid: "evt-retry-1",
    startSec: 11,
    endSec: 12,
    tokens: 100,
    content: "Retrying the approach",
    spanId: "retry",
  });
  const branchSpanEnd = createSpanEndEvent({
    id: "retry",
    uuid: "evt-se-retry",
    atSec: 12,
    spanId: "branch-1",
  });

  const rootSpan = createTimelineSpan({
    id: "transcript",
    name: "Transcript",
    span_type: "agent",
    content: [
      { type: "event", event: "evt-root-1" },
      createTimelineSpan({
        id: "explore",
        name: "Explore",
        span_type: "agent",
        content: [{ type: "event", event: "evt-explore-1" }],
      }),
      createTimelineSpan({
        id: "build",
        name: "Build",
        span_type: "agent",
        content: [
          { type: "event", event: "evt-build-1" },
          { type: "event", event: "evt-anchor-1" },
        ],
        branches: [
          createTimelineSpan({
            id: "branch-1",
            name: "branch",
            span_type: "branch",
            branched_from: "fork-1",
            content: [
              { type: "event", event: "evt-branch-1" },
              { type: "event", event: "evt-sb-retry" },
              { type: "event", event: "evt-retry-1" },
              { type: "event", event: "evt-se-retry" },
            ],
          }),
        ],
      }),
    ],
  });

  return createMessagesEventsResponse({
    messages: [{ role: "user", content: "Help me refactor this code" }],
    events: [
      rootEvt,
      evt1,
      evt2,
      anchorEvt,
      branchEvt,
      branchSpanBegin,
      branchInnerEvt,
      branchSpanEnd,
    ],
    timelines: [createTimeline(rootSpan)],
  });
}

test("punch-down opens a branch as a standalone timeline and back returns", async ({
  page,
  network,
}) => {
  setupTranscriptWithTimeline(network, createNestedBranchScenario());
  await page.goto(transcriptUrl());

  const swimlane = page.getByRole("grid", { name: "Timeline swimlane" });
  await expect(swimlane).toBeVisible();

  // Reveal the branch row via the Build row's branch marker.
  const branchMarker = swimlane
    .getByRole("button", { name: "Toggle branches" })
    .first();
  await branchMarker.click();
  const branchRow = swimlane.getByRole("row").filter({ hasText: "Branch 1" });
  await expect(branchRow).toBeVisible();

  // Punch down into the branch (button appears on row hover).
  await branchRow.hover();
  await branchRow
    .locator('button[title="Open as standalone timeline"]')
    .click();

  // Standalone view: the back button shows and the sibling agent rows are
  // replaced by the branch's own view.
  const backButton = page.locator('button[title="Back to branch overview"]');
  await expect(backButton).toBeVisible();
  await expect(
    swimlane.getByRole("row").filter({ hasText: "Explore" })
  ).toBeHidden();

  // Pop back to the full timeline.
  await backButton.click();
  await expect(backButton).toBeHidden();
  await expect(
    swimlane.getByRole("row").filter({ hasText: "Explore" })
  ).toBeVisible();
});
