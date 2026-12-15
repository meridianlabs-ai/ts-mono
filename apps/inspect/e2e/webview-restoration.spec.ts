import type { Page } from "@playwright/test";
import JSON5 from "json5";
import { http, HttpResponse } from "msw";

import {
  installWebviewHost,
  withWebviewBootstrap,
} from "@tsmono/react/testing";

import { expect, test } from "./fixtures/app";
import { pathParam } from "./fixtures/handlers";
import { columnHeader } from "./fixtures/log-list-scenario";
import { createEvalLog, createEvalSample } from "./fixtures/test-data";

test("webview recreation restores sample identity and accepts a different host command", async ({
  page,
  network,
}) => {
  const launch = {
    type: "updateState",
    url: "file:///logs/multi.json",
    sample_id: "same-id",
    sample_epoch: "1",
  };
  const sample = (epoch: number, content: string) =>
    createEvalSample({
      id: "same-id",
      epoch,
      messages: [
        { role: "user", content: "Prompt" },
        { role: "assistant", content },
      ],
    });
  const multi = createEvalLog({
    samples: [sample(1, "First epoch"), sample(2, "Restored second epoch")],
  });
  const single = createEvalLog({ samples: [sample(1, "Other log content")] });
  network.use(
    http.get("*/api/logs/:file", ({ params }) =>
      HttpResponse.json(
        pathParam(params.file).endsWith("single.json") ? single : multi
      )
    )
  );
  await openInWebview(page, launch);
  await page.getByRole("tab", { name: "Messages", exact: true }).click();
  await expect(page.getByText("First epoch", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Next sample", exact: true }).click();
  await expect(
    page.getByText("Restored second epoch", { exact: true })
  ).toBeVisible();

  // VS Code recreates the document without its hash, retaining only getState().
  await page.goto("/");
  await expect(page).toHaveURL(/same-id\/2\/messages/);
  await expect(
    page.getByText("Restored second epoch", { exact: true })
  ).toBeVisible();
  await page.evaluate((data) => window.postMessage(data, "*"), launch);
  await expect(page).toHaveURL(/same-id\/2\/messages/);

  await page.evaluate(() => {
    window.postMessage(
      { type: "updateState", url: "file:///logs/single.json" },
      "*"
    );
  });
  await page.getByRole("tab", { name: "Messages", exact: true }).click();
  await expect(
    page.getByText("Other log content", { exact: true })
  ).toBeVisible();
  await expect(
    page.getByText("Restored second epoch", { exact: true })
  ).toHaveCount(0);
  await page.goto("/");
  await expect(
    page.getByText("Other log content", { exact: true })
  ).toBeVisible();

  // An explicit deep link takes priority over this panel's saved route.
  await page.goto("/#/logs/multi.json/samples/sample/same-id/1/messages");
  await expect(page.getByText("First epoch", { exact: true })).toBeVisible();
});

// The samples tab's column view persists per log in webview state, which VS
// Code reloads on every tab switch. A view saved for each log merely opened
// would grow that state without bound.
test("the samples tab saves its column view once the user changes it, and restores it", async ({
  page,
  network,
}) => {
  const messages = [
    { role: "user" as const, content: "Prompt" },
    { role: "assistant" as const, content: "Response" },
  ];
  network.use(
    http.get("*/api/logs/:file", () =>
      HttpResponse.json(
        createEvalLog({
          samples: [
            createEvalSample({ id: "first", messages, target: "Expected" }),
            createEvalSample({ id: "second", messages, target: "Expected" }),
          ],
        })
      )
    )
  );
  await openInWebview(page, {
    type: "updateState",
    url: "file:///logs/columns.json",
  });
  await expect(columnHeader(page, "Target")).toBeVisible();

  // The filter is saved too, so once it shows up the debounced save has run.
  const filter = page.getByRole("textbox");
  await filter.click();
  await page.keyboard.type('id == "first"');
  await expect
    .poll(async () => (await savedLogState(page))?.log.filter)
    .toBe('id == "first"');
  expect((await savedLogState(page))?.logs.samplesListState.byLog).toEqual({});

  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("checkbox", { name: "Target" }).uncheck();
  await expect(columnHeader(page, "Target")).toHaveCount(0);
  await expect
    .poll(async () =>
      Object.values(
        (await savedLogState(page))?.logs.samplesListState.byLog ?? {}
      ).flatMap((view) => view.columns)
    )
    .toContainEqual({ id: "target", visible: false });

  await page.goto("/");
  await expect(columnHeader(page, "Input")).toBeVisible();
  await expect(columnHeader(page, "Target")).toHaveCount(0);
});

async function openInWebview(page: Page, launch: Record<string, unknown>) {
  await page.addInitScript(installWebviewHost);
  await page.route("http://localhost:5175/", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: withWebviewBootstrap(await response.text(), {
        "inspect-host-capabilities": ["http_request"],
        "logview-state": launch,
      }),
    });
  });
  await page.goto("/");
}

interface SavedLogState {
  log: { filter: string };
  logs: {
    samplesListState: {
      byLog: Record<string, { columns: { id: string; visible: boolean }[] }>;
    };
  };
}

async function savedLogState(page: Page): Promise<SavedLogState | undefined> {
  const saved = await page.evaluate(() => {
    const state: unknown = window.acquireVsCodeApi?.().getState();
    return typeof state === "object" && state !== null && "app-storage" in state
      ? state["app-storage"]
      : undefined;
  });
  if (typeof saved !== "string") return undefined;
  return JSON5.parse<{ state: SavedLogState }>(saved).state;
}
