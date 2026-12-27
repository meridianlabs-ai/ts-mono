import { expect, test } from "vitest";

import { testEvalError } from "@tsmono/inspect-common/testing";

import { testLogHeader } from "../../../client/api/testClientApi";
import type { LogListingRow } from "../../../log_data";

import { buildLogListRow } from "./logListRow";

const fileRow = (log: LogListingRow) =>
  buildLogListRow({ type: "file", id: log.name, name: log.name, log });

test("shows the full log error before details arrive", () => {
  const error = testEvalError({ message: "Run failed\nModel unavailable" });
  const row = fileRow({
    name: "run.eval",
    depth: "previewed",
    status: "error",
    error,
  });

  expect(row.errorMessage).toBe(error.message);
});

test("a late preview cannot restore an error absent from the full header", () => {
  const row = fileRow({
    name: "run.eval",
    depth: "detailed",
    error: testEvalError(),
    header: testLogHeader({ error: null }),
  });

  expect(row.errorMessage).toBeUndefined();
});
