import { useMemo } from "react";

import {
  AsyncData,
  data as asyncData,
  compose,
  map as mapAsyncData,
} from "@tsmono/util";

import { SampleSummary } from "../client/api/types";

import { useStoredLog } from "./log";
import { resolveLogKey } from "./logsContent";
import { getPendingSamples, usePendingSamples } from "./pendingSamples";
import { readSettledSummaries } from "./samplesListing";

const NO_LOG: AsyncData<SampleSummary[]> = asyncData([]);

// Merge a log's completed summaries with its pending-buffer samples
// (exported for tests; consumers use useSampleSummaries / getSampleSummaries)
export const mergeSampleSummaries = (
  logSamples: SampleSummary[],
  pendingSamples: SampleSummary[]
) => {
  // Create a map of existing sample IDs to avoid duplicates
  const existingSampleIds = new Set(
    logSamples.map((sample) => `${sample.id}-${sample.epoch}`)
  );

  // Filter out any pending samples that already exist in the log
  const uniquePendingSamples = pendingSamples
    .filter((sample) => !existingSampleIds.has(`${sample.id}-${sample.epoch}`))
    .map((sample) => {
      // Terminal-with-error pending samples are rendered from the summary
      // by the sample queries' error-summary fallback.
      const isTerminalErrored = sample.completed === true && !!sample.error;
      if (isTerminalErrored) {
        return { ...sample };
      }

      // Pending-buffer samples are not necessarily in the .eval ZIP yet,
      // even if their work has completed. Keep them on the streaming path
      // until they appear in the log summaries.
      return { ...sample, completed: false };
    });

  // Combine and return all samples
  return [...logSamples, ...uniquePendingSamples];
};

/**
 * The live sample-summary list for a log: the settled summaries (the
 * stored log's, which arrive in the same read as its status) merged with
 * the pending-buffer samples. How the list is assembled (two sources, dedup,
 * streaming-path normalization) is subsystem-private — consumers just get
 * all of a log's samples, kept current. Empty until a log is given.
 */
export const useSampleSummaries = (
  logDir: string,
  logFile: string | undefined
): AsyncData<SampleSummary[]> => {
  const stored = useStoredLog(
    logDir,
    logFile === undefined ? undefined : resolveLogKey(logDir, logFile)
  );
  const pending = usePendingSamples(logDir, logFile);
  return useMemo(
    () =>
      logFile === undefined
        ? NO_LOG
        : mapAsyncData(compose({ stored, pending }), (settled) =>
            mergeSampleSummaries(
              settled.stored.summaries,
              settled.pending?.samples ?? []
            )
          ),
    [stored, pending, logFile]
  );
};

/**
 * Non-React snapshot of {@link useSampleSummaries} (for the running-sample
 * query's tick decisions). Empty when there's no resolved dir.
 */
export const getSampleSummaries = async (
  logDir: string | undefined,
  logFile: string
): Promise<SampleSummary[]> =>
  logDir === undefined
    ? []
    : mergeSampleSummaries(
        await readSettledSummaries(resolveLogKey(logDir, logFile)),
        getPendingSamples(logDir, logFile)?.samples ?? []
      );
