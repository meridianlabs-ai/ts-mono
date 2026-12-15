/**
 * E2E tests for transcript event rendering components.
 *
 * These tests verify that each event type renders correctly in the
 * transcript panel.
 */
import type { Page } from "@playwright/test";
import { http, HttpResponse } from "msw";

import {
  testInfoEvent,
  testSandboxEvent,
  testSentinelEvent,
  testSpanBeginEvent,
  testSpanEndEvent,
} from "@tsmono/inspect-common/testing";
import type {
  ChatMessage,
  ErrorEvent,
  EvalSample,
  ModelEvent,
  ModelOutput,
  ScoreEvent,
  SentinelEvent,
  SpanBeginEvent,
  SpanEndEvent,
  ToolEvent,
} from "@tsmono/inspect-common/types";

import { expect, test } from "./fixtures/app";
import {
  createEvalLog,
  createEvalSample,
  createLogDetails,
  createModelOutput,
} from "./fixtures/test-data";

const LOG_FILE = "test-transcript.json";

type Events = EvalSample["events"];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Navigate to a sample's Transcript tab with specified events.
 */
async function openTranscript(
  page: Parameters<Parameters<typeof test>[2]>[0]["page"],
  network: Parameters<Parameters<typeof test>[2]>[0]["network"],
  events: Events,
  options?: {
    messages?: ChatMessage[];
    sampleId?: number | string;
    /** Open with an `?event=` deep link. */
    eventId?: string;
  }
) {
  const sampleId = options?.sampleId ?? 1;
  const messages = options?.messages ?? [
    { role: "user", content: "Hello", source: "input" },
    { role: "assistant", content: "Hi there", source: "generate" },
  ];

  const sample = createEvalSample({ id: sampleId, epoch: 1, messages });
  // Override events on the sample
  (sample as { events: Events }).events = events;

  const evalLog = createEvalLog({ samples: [sample] });
  const logDetails = createLogDetails(evalLog);

  network.use(
    // get_log_root — the dir-mode gate blocks on this; without it the app
    // stays on "Loading logs…" and never renders the transcript.
    http.get("*/api/logs", () => {
      return HttpResponse.json({ log_dir: "/logs" });
    }),

    http.get("*/api/log-files*", () => {
      return HttpResponse.json({
        files: [{ name: LOG_FILE, task: "chat-test", task_id: "chat-test" }],
        response_type: "full",
      });
    }),

    http.get("*/api/logs/:file", () => {
      return HttpResponse.json(evalLog);
    }),

    http.get("*/api/log-headers*", () => {
      return HttpResponse.json([
        {
          eval_id: logDetails.eval.eval_id,
          run_id: logDetails.eval.run_id,
          task: logDetails.eval.task,
          task_id: logDetails.eval.task_id,
          task_version: logDetails.eval.task_version,
          model: logDetails.eval.model,
          status: logDetails.status,
          started_at: logDetails.stats?.started_at,
          completed_at: logDetails.stats?.completed_at,
        },
      ]);
    })
  );

  const encodedFile = encodeURIComponent(LOG_FILE);
  const eventParam = options?.eventId ? `?event=${options.eventId}` : "";
  await page.goto(
    `/#/logs/${encodedFile}/samples/sample/${sampleId}/1/transcript${eventParam}`
  );
}

// ---------------------------------------------------------------------------
// Event factories
// ---------------------------------------------------------------------------

function createModelEvent(overrides?: {
  uuid?: string;
  content?: string;
  startSec?: number;
  endSec?: number;
  tokens?: number;
  error?: string;
  traceback_ansi?: string;
}): ModelEvent {
  const content = overrides?.content ?? "Model response";
  const tokens = overrides?.tokens ?? 100;
  const output: ModelOutput = {
    ...createModelOutput(content),
    usage: {
      input_tokens: Math.floor(tokens * 0.6),
      output_tokens: Math.floor(tokens * 0.4),
      total_tokens: tokens,
    },
    time: overrides?.endSec ? overrides.endSec - (overrides.startSec ?? 0) : 3,
  };

  return {
    event: "model",
    uuid: overrides?.uuid ?? "model-evt-1",
    model: "claude-sonnet-4-5-20250929",
    input: [],
    output,
    config: {},
    tools: [],
    tool_choice: "auto",
    timestamp: "2025-01-15T10:00:00Z",
    working_start: overrides?.startSec ?? 0,
    working_time: overrides?.endSec
      ? overrides.endSec - (overrides.startSec ?? 0)
      : 3,
    error: overrides?.error ?? null,
    traceback_ansi: overrides?.traceback_ansi ?? null,
  };
}

function createToolEvent(
  overrides?: Partial<ToolEvent> & { uuid?: string }
): ToolEvent {
  return {
    event: "tool",
    uuid: overrides?.uuid ?? "tool-evt-1",
    function: "bash",
    arguments: { cmd: "ls -la" },
    type: "function",
    id: "tool-call-1",
    result: "total 42\ndrwxr-xr-x 3 user staff 96 Jan 15 10:00 .",
    events: [],
    timestamp: "2025-01-15T10:00:05Z",
    working_start: 5,
    working_time: 2,
    ...overrides,
  };
}

function createScoreEvent(
  overrides?: Partial<ScoreEvent> & { uuid?: string }
): ScoreEvent {
  return {
    event: "score",
    uuid: overrides?.uuid ?? "score-evt-1",
    score: {
      value: "C",
      answer: "The answer is 42",
      explanation: "Correct based on the reference",
      history: [],
    },
    intermediate: false,
    timestamp: "2025-01-15T10:00:10Z",
    working_start: 10,
    ...overrides,
  };
}

function createErrorEvent(
  overrides?: Partial<ErrorEvent> & { uuid?: string }
): ErrorEvent {
  return {
    event: "error",
    uuid: overrides?.uuid ?? "error-evt-1",
    error: {
      message: "RuntimeError: division by zero",
      traceback:
        'Traceback (most recent call last):\n  File "eval.py", line 42\n    result = x / 0\nRuntimeError: division by zero',
      traceback_ansi:
        'Traceback (most recent call last):\n  File "eval.py", line 42\n    result = x / 0\nRuntimeError: division by zero',
    },
    timestamp: "2025-01-15T10:00:15Z",
    working_start: 15,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe("transcript event rendering", () => {
  test("model event renders with chat messages and usage", async ({
    page,
    network,
  }) => {
    const modelEvent = createModelEvent({
      uuid: "model-evt-1",
      startSec: 2,
      endSec: 5,
      tokens: 500,
      content: "Here is my analysis of the code.",
    });

    modelEvent.input = [
      {
        role: "user",
        content: "Analyze this code for bugs",
        id: null,
      },
    ];

    await openTranscript(page, network, [modelEvent]);

    await expect(
      page.getByText(/^Model Call: claude-sonnet-4-5-20250929 \(500 tokens/)
    ).toBeVisible();
    await expect(page.getByText("Analyze this code for bugs")).toBeVisible();
    await expect(
      page.getByText("Here is my analysis of the code.")
    ).toBeVisible();
  });

  test("failed model event shows its error", async ({ page, network }) => {
    const modelEvent = createModelEvent({
      uuid: "model-evt-error",
      content: "Partial response",
      error: "Rate limit exceeded",
    });

    await openTranscript(page, network, [modelEvent]);

    await expect(page.getByText(/^Model Call: .* · FAILED/)).toBeVisible();
    await expect(page.getByText("Rate limit exceeded")).toBeVisible();
  });

  test("tool event renders with function name and output", async ({
    page,
    network,
  }) => {
    const modelEvent = createModelEvent({
      uuid: "model-evt-1",
      startSec: 0,
      endSec: 2,
      content: "Let me check the files.",
    });
    modelEvent.output.choices[0]!.message.tool_calls = [
      {
        id: "tool-call-1",
        function: "bash",
        arguments: { cmd: "ls -la" },
        type: "function",
      },
    ];

    await openTranscript(page, network, [modelEvent, createToolEvent()]);

    await expect(page.getByText("Tool: Bash")).toBeVisible();
    await expect(page.getByText("total 42")).toBeVisible();
  });

  test("score event renders value and explanation", async ({
    page,
    network,
  }) => {
    const scoreEvent = createScoreEvent();

    await openTranscript(page, network, [scoreEvent]);

    await expect(page.getByText("The answer is 42")).toBeVisible();
    await expect(
      page.getByText("Correct based on the reference")
    ).toBeVisible();
    await expect(page.getByText("C", { exact: true })).toBeVisible();
  });

  test("error event renders traceback", async ({ page, network }) => {
    const errorEvent = createErrorEvent();

    await openTranscript(page, network, [errorEvent]);

    await expect(page.getByText("Error", { exact: true })).toBeVisible();
    await expect(page.getByText("result = x / 0")).toBeVisible();
  });

  test("events can be collapsed and expanded", async ({ page, network }) => {
    const modelEvent = createModelEvent({
      uuid: "model-evt-1",
      startSec: 0,
      endSec: 3,
      content: "Model response content here",
    });

    await openTranscript(page, network, [modelEvent]);

    const content = page.getByText("Model response content here");
    await expect(content).toBeVisible();

    await page.getByRole("button", { name: /^Collapse Model Call/ }).click();
    await expect(content).toBeHidden();

    await page.getByRole("button", { name: /^Expand Model Call/ }).click();
    await expect(content).toBeVisible();
  });

  test("toolbar Collapse applies to every event; a later expansion survives a filter change until the next Collapse", async ({
    page,
    network,
  }) => {
    await openTranscript(page, network, [
      createModelEvent({ uuid: "model-1", content: "First response" }),
      {
        event: "info",
        uuid: "info-1",
        source: "note",
        data: "An info note",
        timestamp: "2025-01-15T10:00:04Z",
        working_start: 4,
        pending: false,
      },
      createModelEvent({
        uuid: "model-2",
        startSec: 5,
        endSec: 8,
        content: "Second response",
      }),
    ]);

    const first = page.getByText("First response");
    const second = page.getByText("Second response");
    const info = page.getByText("An info note");
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
    await expect(info).toBeVisible();

    // The toolbar button's accessible name starts with its icon glyph.
    await page.getByRole("button", { name: /^\W*Collapse$/ }).click();
    await expect(first).toBeHidden();
    await expect(second).toBeHidden();

    await page
      .getByRole("button", { name: /^Expand Model Call/ })
      .first()
      .click();
    await expect(first).toBeVisible();
    await expect(second).toBeHidden();

    // Hiding info events rebuilds the event tree.
    await page.getByRole("button", { name: /^\W*Events: / }).click();
    await page.getByRole("checkbox", { name: "Info", exact: true }).uncheck();
    await expect(info).toBeHidden();
    await expect(first).toBeVisible();
    await expect(second).toBeHidden();

    // Expand, then Collapse, applies to every event again.
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^\W*Expand$/ }).click();
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
    await page.getByRole("button", { name: /^\W*Collapse$/ }).click();
    await expect(first).toBeHidden();
    await expect(second).toBeHidden();
  });

  test("sample without timelines shows events without a swimlane", async ({
    page,
    network,
  }) => {
    await openTranscript(page, network, [
      createModelEvent({ content: "Flat event" }),
    ]);

    await expect(page.getByText("Flat event")).toBeVisible();
    await expect(
      page.getByRole("grid", { name: "Timeline swimlane" })
    ).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// Characterization: outline collapse
// ---------------------------------------------------------------------------

function createSpanBegin(
  id: string,
  name: string,
  type: string | null,
  timestamp: string
): SpanBeginEvent {
  return {
    event: "span_begin",
    id,
    name,
    type,
    parent_id: null,
    span_id: null,
    timestamp,
    working_start: 0,
    pending: null,
    uuid: `span-${id}`,
    metadata: null,
  };
}

function createSpanEnd(id: string, timestamp: string): SpanEndEvent {
  return {
    event: "span_end",
    id,
    span_id: null,
    timestamp,
    working_start: 0,
    pending: null,
    uuid: `span-end-${id}`,
    metadata: null,
  };
}

function inSpan(event: ModelEvent, spanId: string): ModelEvent {
  return { ...event, span_id: spanId };
}

// ---------------------------------------------------------------------------
// A generate's sentinel steps render inside its model event
// ---------------------------------------------------------------------------

const sentinelEvent = (
  uuid: string,
  stage: "model_input" | "model_output",
  generate: string,
  overrides: Partial<SentinelEvent> = {}
): SentinelEvent =>
  testSentinelEvent({
    uuid,
    stage,
    step_id: generate,
    factory: "threshold",
    function: stage === "model_input" ? "before_generate" : "after_generate",
    timestamp: "2025-01-15T10:00:00Z",
    working_time: 1.2,
    ...overrides,
  });

/** An in-process sentinel records each step in its own span. */
const sentinelSpan = (id: string, events: Events): Events => [
  testSpanBeginEvent({
    uuid: `${id}-begin`,
    id,
    name: "sentinel",
    type: "sentinel",
    timestamp: "2025-01-15T10:00:00Z",
  }),
  ...events.map((event) => ({ ...event, span_id: id })),
  testSpanEndEvent({
    uuid: `${id}-end`,
    id,
    timestamp: "2025-01-15T10:00:01Z",
  }),
];

test.describe("a model call's sentinel steps", () => {
  const panel = (page: Page, uuid: string) =>
    page.locator(`#event-panel-${uuid}`);
  /** The rows of steps that render outside any model or tool event. */
  const sentinelRows = (page: Page) =>
    page.locator(".text-style-label").filter({ hasText: /^Sentinel( \(|$)/ });

  test("steps recorded around the call show above and below its messages; one with no model call keeps its own row", async ({
    page,
    network,
  }) => {
    await openTranscript(page, network, [
      ...sentinelSpan("sentinel-in", [
        sentinelEvent("s-in", "model_input", "gen-1", {
          explanation: "The request stays inside the task.",
        }),
      ]),
      createModelEvent({ uuid: "gen-1", content: "The first reply." }),
      ...sentinelSpan("sentinel-out", [
        sentinelEvent("s-out-monitor", "model_output", "gen-1", {
          path: "monitor",
          factory: "llm_suspicion",
          kind: "observation",
          suspicion: 0.2,
          action: null,
        }),
        sentinelEvent("s-out", "model_output", "gen-1", {
          explanation: "The reply is on task.",
        }),
      ]),
      createModelEvent({ uuid: "gen-2", content: "The second reply." }),
      // This step stopped its generate before the model was called.
      ...sentinelSpan("sentinel-in-3", [
        sentinelEvent("s-in-3", "model_input", "gen-3", {
          action: "terminate",
          explanation: "The request leaves the task.",
        }),
      ]),
    ]);

    const first = panel(page, "gen-1");
    await expect(first.getByText("The first reply.")).toBeVisible();
    await expect(
      first.getByText("The request stays inside the task.")
    ).toBeVisible();
    // A quiet step of several checks names its monitors' scores.
    await expect(first.getByText("llm_suspicion 0.2")).toBeVisible();
    await expect(first.getByText("Proceeded")).toHaveCount(2);
    const top = async (text: string) =>
      (await first.getByText(text).boundingBox())?.y ?? NaN;
    expect(await top("The request stays inside the task.")).toBeLessThan(
      await top("The first reply.")
    );
    expect(await top("The first reply.")).toBeLessThan(
      await top("llm_suspicion 0.2")
    );

    // The output step opens to its checks, inside the model event.
    await first.getByRole("button", { name: "2 checks" }).click();
    await expect(first.getByText("(top)")).toBeVisible();

    // The next call has no steps, and only the step with no model call
    // keeps a row of its own.
    await expect(panel(page, "gen-2").getByText("Proceeded")).toHaveCount(0);
    await expect(sentinelRows(page)).toHaveCount(1);
    await expect(page.getByText("The request leaves the task.")).toBeVisible();
    await expect(page.getByText("Terminated")).toBeVisible();
  });

  test("a retried generate's steps show inside the attempt the transcript keeps", async ({
    page,
    network,
  }) => {
    await openTranscript(page, network, [
      ...sentinelSpan("sentinel-in", [
        sentinelEvent("s-in", "model_input", "gen-1", {
          explanation: "The request stays inside the task.",
        }),
      ]),
      createModelEvent({ uuid: "gen-1", error: "Overloaded" }),
      {
        ...createModelEvent({ uuid: "gen-1-retry", content: "The reply." }),
        timestamp: "2025-01-15T10:00:04Z",
      },
      ...sentinelSpan("sentinel-out", [
        sentinelEvent("s-out", "model_output", "gen-1", {
          action: "terminate",
          explanation: "The reply leaks the credentials file.",
        }),
      ]),
    ]);

    const kept = panel(page, "gen-1-retry");
    await expect(kept.getByText("The reply.", { exact: true })).toBeVisible();
    await expect(
      kept.getByText("The request stays inside the task.")
    ).toBeVisible();
    await expect(kept.getByText("Terminated")).toBeVisible();
    await expect(
      kept.getByText("The reply leaks the credentials file.")
    ).toBeVisible();
    await expect(sentinelRows(page)).toHaveCount(0);
  });
});

test.describe("sandbox groups", () => {
  test("an expanded sandbox group stays the one expanded when a filter hides events before it", async ({
    page,
    network,
  }) => {
    // Step-based, uuid-less info and sandbox events, as in older logs.
    const at = (second: number) =>
      `2025-01-15T10:00:${String(second).padStart(2, "0")}Z`;
    await openTranscript(page, network, [
      testInfoEvent({ timestamp: at(1), data: "first note" }),
      testInfoEvent({ timestamp: at(2), data: "second note" }),
      testSandboxEvent({ timestamp: at(3), cmd: "ls first-a" }),
      testSandboxEvent({ timestamp: at(4), cmd: "ls first-b" }),
      { ...createModelEvent({ uuid: "model-1" }), timestamp: at(5) },
      testSandboxEvent({ timestamp: at(7), cmd: "ls second-a" }),
      testSandboxEvent({ timestamp: at(8), cmd: "ls second-b" }),
    ]);

    await page.getByRole("button", { name: /^\W*Events: / }).click();
    await page.getByRole("checkbox", { name: "Sandbox", exact: true }).check();
    await page.keyboard.press("Escape");

    const first = page.getByText("ls first-a");
    const second = page.getByText("ls second-a");
    const groups = page.getByRole("button", { name: "Expand Sandbox Events" });
    await expect(groups).toHaveCount(2);
    await expect(first).toBeHidden();

    await groups.first().click();
    await expect(first).toBeVisible();
    await expect(second).toBeHidden();

    await page.getByRole("button", { name: /^\W*Events: / }).click();
    await page.getByRole("checkbox", { name: "Info", exact: true }).uncheck();
    await page.keyboard.press("Escape");
    await expect(page.getByText("first note")).toBeHidden();

    await expect(first).toBeVisible();
    await expect(second).toBeHidden();
  });
});

test.describe("outline collapse", () => {
  // A plain (non-agent) span keeps its children in the outline tree; agent
  // spans render as childless card rows until their swimlane row is selected.
  const spanEvents = (): Events => [
    createSpanBegin("init-1", "init", null, "2025-01-15T09:59:00Z"),
    inSpan(
      createModelEvent({
        uuid: "init-model",
        content: "Setting things up",
        startSec: 0,
        endSec: 1,
      }),
      "init-1"
    ),
    createSpanEnd("init-1", "2025-01-15T09:59:30Z"),
    createSpanBegin("phase-1", "phase one", null, "2025-01-15T10:00:00Z"),
    inSpan(
      createModelEvent({
        uuid: "phase-model-1",
        content: "Research step one",
        startSec: 2,
        endSec: 4,
      }),
      "phase-1"
    ),
    inSpan(
      createModelEvent({
        uuid: "phase-model-2",
        content: "Research step two",
        startSec: 5,
        endSec: 7,
      }),
      "phase-1"
    ),
    createSpanEnd("phase-1", "2025-01-15T10:01:00Z"),
  ];

  test("span rows collapse and expand via their chevrons", async ({
    page,
    network,
  }) => {
    await openTranscript(page, network, spanEvents());

    const outline = page.locator(".transcript-outline");
    const turnsRow = outline.getByText("2 turns");
    await expect(turnsRow).toBeVisible();

    await outline
      .getByRole("button", { name: "Collapse phase one", exact: true })
      .click();
    await expect(turnsRow).toBeHidden();

    await outline
      .getByRole("button", { name: "Expand phase one", exact: true })
      .click();
    await expect(turnsRow).toBeVisible();
  });
});

test.describe("outline selection", () => {
  const currentLink = (page: Page) =>
    page.locator(".transcript-outline [aria-current=true] a").first();
  const introRow = /event=(span-intro-1|intro-model-\d+)$/;

  // Not a wheel: a scrollbar drag or find moves the view without one.
  const scrollTranscriptToTop = (page: Page) =>
    page
      .getByText(/Background \d+\.|Research step/)
      .first()
      .evaluate((el) => {
        let scroller = el.parentElement;
        while (scroller && scroller.scrollHeight <= scroller.clientHeight) {
          scroller = scroller.parentElement;
        }
        scroller?.scrollTo({ top: 0 });
      });

  // A long first span, then two short ones, so the linked turn sits in the
  // last screenful, where scroll tracking reports the bottom row.
  const events = (): Events => [
    createSpanBegin("intro-1", "intro", null, "2025-01-15T09:59:00Z"),
    ...Array.from({ length: 8 }, (_, i) =>
      inSpan(
        createModelEvent({
          uuid: `intro-model-${i}`,
          content: `Background ${i}. `.repeat(40),
          startSec: 0,
          endSec: 1,
        }),
        "intro-1"
      )
    ),
    createSpanEnd("intro-1", "2025-01-15T09:59:30Z"),
    createSpanBegin("phase-1", "phase one", null, "2025-01-15T10:00:00Z"),
    inSpan(
      createModelEvent({
        uuid: "phase-model",
        content: "Research step",
        startSec: 2,
        endSec: 4,
      }),
      "phase-1"
    ),
    createSpanEnd("phase-1", "2025-01-15T10:01:00Z"),
    createSpanBegin("wrap-1", "wrap up", null, "2025-01-15T10:02:00Z"),
    inSpan(
      createModelEvent({
        uuid: "wrap-model",
        content: "Summary",
        startSec: 5,
        endSec: 7,
      }),
      "wrap-1"
    ),
    createSpanEnd("wrap-1", "2025-01-15T10:03:00Z"),
  ];

  test("an event link selects its own row until the view moves", async ({
    page,
    network,
  }) => {
    await openTranscript(page, network, events(), { eventId: "phase-model" });

    await expect(page.getByText("Research step")).toBeInViewport();
    // Outlast scroll tracking's one-second poll, so a late report would land.
    await page.waitForTimeout(1500);
    await expect(currentLink(page)).toHaveAttribute(
      "href",
      /event=phase-model$/
    );

    await scrollTranscriptToTop(page);
    await expect(currentLink(page)).toHaveAttribute("href", introRow);

    // The outline remounts when shown again; the link was already applied.
    await page.getByRole("button", { name: "Hide outline" }).click();
    await page.getByRole("button", { name: "Show outline" }).click();
    await expect(currentLink(page)).toHaveAttribute("href", introRow);

    // The same link again selects its row again, after the URL dropped it
    // and after a link that matches no row.
    const transcriptUrl = page.url().replace(/\?event=.*$/, "");
    for (const between of ["", "?event=missing"]) {
      await page.goto(transcriptUrl + between);
      // The scripted scroll isn't a user gesture, so let the last link's
      // scroll settle first.
      await page.waitForTimeout(500);
      await scrollTranscriptToTop(page);
      await expect(currentLink(page)).toHaveAttribute("href", introRow);
      await page.goto(transcriptUrl + "?event=phase-model");
      await expect(currentLink(page)).toHaveAttribute(
        "href",
        /event=phase-model$/
      );
    }
  });

  test("a link opened while the outline is hidden is not replayed on show", async ({
    page,
    network,
  }) => {
    await openTranscript(page, network, events());
    await page.getByRole("button", { name: "Hide outline" }).click();

    await page.goto(page.url() + "?event=phase-model");
    await expect(page.getByText("Research step")).toBeInViewport();
    await page.waitForTimeout(500);
    await scrollTranscriptToTop(page);

    await page.getByRole("button", { name: "Show outline" }).click();
    await expect(currentLink(page)).toHaveAttribute("href", introRow);
  });
});
