import { expect, test } from "./fixtures/app";
import { serveEvalLog } from "./fixtures/serve-log";
import { createEvalLog, createEvalSample } from "./fixtures/test-data";

test("an errored sample's header shows its error on one line above its fields", async ({
  page,
  network,
}) => {
  const detail = "boom ".repeat(200).trim();
  const sample = {
    ...createEvalSample({
      id: 1,
      messages: [{ role: "user", content: "input 1", source: "input" }],
    }),
    error: {
      message: `RuntimeError('${detail}')`,
      traceback: "Traceback (most recent call last):\nRuntimeError: boom",
      traceback_ansi: "RuntimeError: boom",
    },
    total_time: 12.5,
  };
  serveEvalLog(network, createEvalLog({ samples: [sample] }), "errored.json");

  await page.goto("/#/logs/errored.json/samples/sample/1/1");

  const header = page.locator("[id^='sample-heading-']");
  const epoch = header.getByText("Epoch 1", { exact: true });
  const error = header.getByText(`RuntimeError: ${detail}`, { exact: true });
  await expect(epoch).toBeVisible();
  await expect(error).toBeVisible();
  await expect(header.getByText("12.5 sec", { exact: true })).toBeVisible();

  const headerBox = await header.boundingBox();
  const errorBox = await error.boundingBox();
  const epochBox = await epoch.boundingBox();
  // The message is far wider than the header, so one line means truncated.
  expect(errorBox!.height).toBeLessThan(epochBox!.height * 1.5);
  expect(errorBox!.width).toBeGreaterThan(headerBox!.width * 0.9);
  expect(errorBox!.x + errorBox!.width).toBeLessThanOrEqual(
    headerBox!.x + headerBox!.width
  );
  expect(errorBox!.y + errorBox!.height).toBeLessThanOrEqual(epochBox!.y);
});
