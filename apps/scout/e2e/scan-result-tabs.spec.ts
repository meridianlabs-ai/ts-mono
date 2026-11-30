import { from } from "arquero";
import { http, HttpResponse } from "msw";

import { encodeBase64Url } from "@tsmono/util";

import type { Status } from "../src/types/api-types";

import { expect, test } from "./fixtures/app";
import { createStatus } from "./fixtures/test-data";

const scanRoute = `/#/scan/${encodeBase64Url("/home/test/project/.scans")}/scan_id=aBcDeFgHiJkLmNoPqRsTuV?scanner=tabs`;

test("a result with an error opens on Error after another result's Result tab was clicked", async ({
  page,
  network,
}) => {
  const row = (uuid: string, scanError: string | null) => ({
    uuid,
    identifier: uuid,
    transcript_id: `transcript-${uuid}`,
    value: true,
    value_type: "boolean",
    explanation: `${uuid} explanation`,
    metadata: "{}",
    transcript_metadata: "{}",
    message_references: "[]",
    event_references: "[]",
    scan_error: scanError,
  });
  const rows = from([row("passed", null), row("failed", "Scanner crashed")]);
  network.use(
    http.get("*/api/v2/scans/:dir/:scanPath", () =>
      HttpResponse.json<Status>(
        createStatus({
          summary: {
            complete: true,
            scanners: {
              tabs: {
                scans: 2,
                results: 2,
                tokens: 0,
                unscored: 0,
                errors: 1,
                model_usage: {},
              },
            },
          },
        })
      )
    ),
    http.get("*/api/v2/scans/:dir/:scanPath/tabs", () =>
      HttpResponse.arrayBuffer(Uint8Array.from(rows.toArrowIPC()).buffer)
    ),
    http.get("*/api/v2/scans/:dir/:scanPath/tabs/:uuid", () =>
      HttpResponse.json({
        input_type: "message",
        input: { id: "m-1", role: "assistant", content: "Scanned message" },
      })
    )
  );

  await page.goto(scanRoute);
  await page.getByText("passed explanation").first().click();
  await expect(page).toHaveURL(/\/passed\?/);
  await page.getByRole("tab", { name: "Info", exact: true }).click();
  await page.getByRole("tab", { name: "Result", exact: true }).click();
  await page.getByRole("link", { name: "Back", exact: true }).click();

  await page.getByText("Scanner crashed").first().click();
  await expect(page).toHaveURL(/\/failed\?/);
  await expect(
    page.getByRole("tab", { name: "Error", exact: true })
  ).toHaveAttribute("aria-selected", "true");
});
