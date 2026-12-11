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
