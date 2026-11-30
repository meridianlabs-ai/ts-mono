import { testEvalError, testInfoEvent } from "@tsmono/inspect-common/testing";

import { expect, test } from "./fixtures/app";
import { serveEvalLog } from "./fixtures/serve-log";
import { createEvalLog, createEvalSample } from "./fixtures/test-data";

test("a sample with no events opens on Messages without changing the next sample's tab, or taking another sample's", async ({
  page,
  network,
}) => {
  const messages = [
    { role: "user" as const, content: "Prompt" },
    { role: "assistant" as const, content: "Response" },
  ];
  serveEvalLog(
    network,
    createEvalLog({
      samples: [
        createEvalSample({ id: 1, messages }),
        createEvalSample({
          id: 2,
          messages,
          events: [testInfoEvent({ data: "Second sample event" })],
        }),
      ],
    }),
    "tabs.json"
  );

  await page.goto("/#/logs/tabs.json/samples/sample/1/1");
  await expect(
    page.getByRole("tab", { name: "Messages", exact: true })
  ).toHaveAttribute("aria-selected", "true");

  await page.getByRole("link", { name: "Next sample", exact: true }).click();
  await expect(page).toHaveURL(/sample\/2\/1\/?$/);
  await expect(
    page.getByRole("tab", { name: "Transcript", exact: true })
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Second sample event")).toBeVisible();

  // A tab clicked on another sample doesn't replace the Messages default.
  await page.getByRole("tab", { name: "Info", exact: true }).click();
  await expect(page).toHaveURL(/sample\/2\/1\/info$/);
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/sample\/1\/1\/?$/);
  await expect(
    page.getByRole("tab", { name: "Messages", exact: true })
  ).toHaveAttribute("aria-selected", "true");
});

test("Back to a sample without an Error tab shows its default, not a blank panel", async ({
  page,
  network,
}) => {
  const messages = [
    { role: "user" as const, content: "Prompt" },
    { role: "assistant" as const, content: "Response" },
  ];
  const events = [testInfoEvent({ data: "Sample event" })];
  serveEvalLog(
    network,
    createEvalLog({
      samples: [
        createEvalSample({ id: 1, messages, events }),
        {
          ...createEvalSample({ id: 2, messages, events }),
          error: testEvalError({ message: "Sample two failed" }),
        },
      ],
    }),
    "errors.json"
  );

  await page.goto("/#/logs/errors.json/samples/sample/1/1");
  await page.getByRole("link", { name: "Next sample", exact: true }).click();
  await page.getByRole("tab", { name: "Error", exact: true }).click();
  await expect(page).toHaveURL(/sample\/2\/1\/error$/);
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/sample\/1\/1\/?$/);
  await expect(
    page.getByRole("tab", { name: "Transcript", exact: true })
  ).toHaveAttribute("aria-selected", "true");
});
