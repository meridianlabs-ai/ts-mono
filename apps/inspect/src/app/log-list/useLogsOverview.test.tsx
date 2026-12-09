// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "vitest";

import {
  testEvalMetric,
  testEvalResults,
  testEvalScore,
} from "@tsmono/inspect-common/testing";

import { testLogDetails } from "../../client/api/testClientApi";
import { OpenDatabase } from "../../client/database";
import { prepareLogDetails } from "../../client/utils/type-utils";
import { atRoute, startTestApp, stopTestApp } from "../../test/testApp";

import type { LogDataColumns } from "./grid/columns/hooks";
import { useLogDataColumns } from "./useLogsOverview";

const scoredBy = (scorer: string) =>
  prepareLogDetails(
    testLogDetails({
      results: testEvalResults({
        scores: [
          testEvalScore({
            name: scorer,
            metrics: { accuracy: testEvalMetric({ name: "accuracy" }) },
          }),
        ],
      }),
    })
  );

beforeEach(async () => {
  const db = await OpenDatabase.open();
  await db.writeLogDetails({
    "/logs/a.eval": scoredBy("match"),
    "/logs/sub/b.eval": scoredBy("includes"),
  });
  db.close();
  startTestApp({ logDir: "/logs", singleFileMode: false });
});

afterEach(async () => {
  cleanup();
  await stopTestApp();
});

const scope = (folderDir?: string) => ({
  logDir: "/logs",
  universe: folderDir ?? "flat",
  view: { folderDir, showRetriedLogs: false, isCandidate: () => true },
});

test("holds a scope's score columns until the next scope's are read", async () => {
  const seen: (LogDataColumns | undefined)[] = [];
  const scorersSeen = () => Object.keys(seen.at(-1)?.scorers ?? {}).sort();
  const { rerender } = renderHook(
    (params: ReturnType<typeof scope>) => {
      seen.push(useLogDataColumns(params));
    },
    { wrapper: atRoute(), initialProps: scope() }
  );
  await waitFor(() =>
    expect(scorersSeen()).toEqual(["includes/accuracy", "match/accuracy"])
  );
  const firstRead = seen.length;

  rerender(scope("/logs/sub"));

  await waitFor(() => expect(scorersSeen()).toEqual(["includes/accuracy"]));
  expect(seen.slice(firstRead)).not.toContain(undefined);
});
