import { expect, test } from "./fixtures/app";
import { serveEvalLog } from "./fixtures/serve-log";
import { createEvalLog, createEvalSample } from "./fixtures/test-data";

// The highlighter crashed while the bundle held two copies of @lezer/common
// (#767), so this checks the bundle the app ships. A crash leaves the filter
// working but unhighlighted.
test("the sample filter highlights a typed string", async ({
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
        createEvalSample({ id: "first", messages }),
        createEvalSample({ id: "second", messages }),
      ],
    }),
    "filter.json"
  );
  await page.goto("/#/logs/filter.json/samples");

  const filter = page.getByRole("textbox");
  await filter.click();
  await page.keyboard.type('id == "first"');

  await expect(filter).toHaveText('id == "first"');
  // The filter's highlight style marks a string with these two classes.
  await expect(filter.getByText('"first"', { exact: true })).toContainClass(
    "token string"
  );
});

test("a filter that fails on every sample is underlined and not applied", async ({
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
        createEvalSample({ id: "first", messages }),
        createEvalSample({ id: "second", messages }),
      ],
    }),
    "filter.json"
  );
  await page.goto("/#/logs/filter.json/samples");
  const rows = page.getByRole("grid").getByRole("row");
  await expect(rows.filter({ hasText: "second" })).toBeVisible();

  const filter = page.getByRole("textbox");
  await filter.click();
  await page.keyboard.type('i == "first"');

  const underline = filter.locator(".cm-lintRange-warning");
  await expect(underline).toHaveText("i");
  await expect(rows.filter({ hasText: "first" })).toBeVisible();
  await expect(rows.filter({ hasText: "second" })).toBeVisible();

  // Typing after the underlined name keeps its old underline until the next
  // lint pass, so the underline only goes away if the error clears.
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("d");

  await expect(filter).toHaveText('id == "first"');
  await expect(rows.filter({ hasText: "second" })).toHaveCount(0);
  await expect(rows.filter({ hasText: "first" })).toBeVisible();
  await expect(underline).toHaveCount(0);
});
