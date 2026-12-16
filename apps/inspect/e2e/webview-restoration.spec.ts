import type { Page } from "@playwright/test";
import JSON5 from "json5";
import { http, HttpResponse } from "msw";

import {
  installWebviewHost,
  withWebviewBootstrap,
} from "@tsmono/react/testing";
import { isRecord } from "@tsmono/util";

import { expect, test } from "./fixtures/app";
import { pathParam } from "./fixtures/handlers";
import { columnHeader } from "./fixtures/log-list-scenario";
import { createEvalLog, createEvalSample } from "./fixtures/test-data";

test("webview recreation restores sample identity and accepts host commands for another log and another directory", async ({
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
  const moved = createEvalLog({ samples: [sample(1, "Other dir content")] });
  network.use(
    http.get("*/api/logs/:file", ({ params }) => {
      const file = pathParam(params.file);
      if (file === "file:///elsewhere/moved.json") {
        return HttpResponse.json(moved);
      }
      return HttpResponse.json(file.endsWith("single.json") ? single : multi);
    })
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

  await page.evaluate(() => {
    window.postMessage(
      { type: "updateState", url: "file:///elsewhere/moved.json" },
      "*"
    );
  });
  await page.getByRole("tab", { name: "Messages", exact: true }).click();
  await expect(
    page.getByText("Other dir content", { exact: true })
  ).toBeVisible();
});

test("host commands that leave a directory and return to another of its logs before a render show that log's failed fetch", async ({
  page,
  network,
}) => {
  const sample = (id: string) =>
    createEvalSample({
      id,
      messages: [{ role: "user", content: "Prompt" }],
      target: "Expected",
    });
  const log = createEvalLog({ samples: [sample("first"), sample("second")] });
  network.use(
    http.get("*/api/logs/:file", ({ params }) =>
      pathParam(params.file) === "file:///logs/broken.json"
        ? new HttpResponse(null, { status: 500 })
        : HttpResponse.json(log)
    )
  );
  await openInWebview(page, {
    type: "updateState",
    url: "file:///logs/first.json",
  });
  await expect(columnHeader(page, "Target")).toBeVisible();

  // Dispatched, not posted: two posted messages are two tasks, and a render
  // could run between them.
  await page.evaluate(() => {
    for (const url of [
      "file:///elsewhere/moved.json",
      "file:///logs/broken.json",
    ]) {
      window.dispatchEvent(
        new MessageEvent("message", { data: { type: "updateState", url } })
      );
    }
  });

  await expect(page.getByTestId("error-panel")).toContainText("500");
});

// VS Code reloads webview state on every tab switch, so it must not grow per log viewed.
test("the samples tab saves no column list until the user picks columns, and restores the pick", async ({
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
    .poll(() => savedState(page, "log", "filter"))
    .toBe('id == "first"');
  expect(await savedViews(page)).toEqual([]);

  // A sort leaves the unlisted columns to their defaults.
  await columnHeader(page, "Id").click();
  await expect
    .poll(() => savedViews(page))
    .toEqual([
      expect.objectContaining({ columns: [], sort: [expect.anything()] }),
    ]);

  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("checkbox", { name: "Target" }).uncheck();
  await expect(columnHeader(page, "Target")).toHaveCount(0);
  await expect
    .poll(() => savedViews(page))
    .toEqual([
      expect.objectContaining({
        columns: expect.arrayContaining([{ id: "target", visible: false }]),
      }),
    ]);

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

/** The inspect store's persisted state in the fake host, read down `path`. */
async function savedState(page: Page, ...path: string[]): Promise<unknown> {
  const saved = await page.evaluate(() => {
    const state: unknown = window.acquireVsCodeApi?.().getState();
    return typeof state === "object" && state !== null && "app-storage" in state
      ? state["app-storage"]
      : undefined;
  });
  if (typeof saved !== "string") return undefined;
  let value: unknown = JSON5.parse<unknown>(saved);
  for (const key of ["state", ...path]) {
    value = isRecord(value) ? value[key] : undefined;
  }
  return value;
}

async function savedViews(page: Page): Promise<unknown[]> {
  const byLog = await savedState(page, "logs", "samplesListState", "byLog");
  return isRecord(byLog) ? Object.values(byLog) : [];
}
