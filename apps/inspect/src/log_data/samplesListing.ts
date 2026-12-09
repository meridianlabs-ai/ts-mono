import { keepPreviousData } from "@tanstack/react-query";

import { useAsyncDataFromQuery } from "@tsmono/react/hooks";
import { AsyncData } from "@tsmono/util";

import { EvalLogStatus } from "../@types/extraInspect";
import { SampleDerived, SampleSummary } from "../client/api/types";
import { LogScope } from "../client/database";
import { queryClient } from "../state/queryClient";

import { sessionDatabase } from "./databaseInstance";
import { samplesListingKeyRoot } from "./databaseListings";
import { computeLogsWithRetried, LogListingRow } from "./logListing";

/**
 * The scoped samples read: the sample summaries under a path prefix (an
 * open log reads its own through `useStoredLog`), each row carrying its
 * log's display context, joined here so consumers never join by name.
 * Db-backed queryFns, refetched after each commit that wrote sample
 * summaries (`sampleRowsChanged`), `keepPreviousData` across refetches,
 * GC-able when unobserved.
 *
 * Paged queryFn shape from day one: `limit`/`cursor` participate in the query
 * key and read, so flipping the listing to pages is a queryFn swap, not a
 * contract change. Phase-2 consumers read one big page.
 */

export type SamplesScope = LogScope;

export interface SamplesListingLogContext {
  created?: string;
  task?: string;
  model?: string;
  status?: EvalLogStatus;
  /** A newer run of the same task sits beside this log. */
  retried?: boolean;
}

export interface SamplesListingRow {
  logFile: string;
  summary: SampleSummary;
  derived: SampleDerived;
  log: SamplesListingLogContext;
}

export interface SamplesListingParams {
  logDir: string;
  scope: SamplesScope;
  limit?: number;
  cursor?: string;
}

/** The whole key family for a dir. */
export const samplesListingDirKey = (logDir: string) =>
  [...samplesListingKeyRoot, logDir] as const;

export const samplesListingKey = (params: SamplesListingParams) =>
  [
    ...samplesListingDirKey(params.logDir),
    params.scope,
    params.limit ?? null,
    params.cursor ?? null,
  ] as const;

const rowContext = (row: LogListingRow): SamplesListingLogContext => ({
  created: row.header?.eval.created,
  task: row.task ?? undefined,
  model: row.model,
  status: row.status,
  retried: row.retried,
});

const pageOf = (
  rows: SamplesListingRow[],
  params: SamplesListingParams
): SamplesListingRow[] => {
  const start = params.cursor === undefined ? 0 : Number(params.cursor);
  return params.limit === undefined && start === 0
    ? rows
    : rows.slice(
        start,
        params.limit === undefined ? undefined : start + params.limit
      );
};

export const readSamplesListing = async (
  params: SamplesListingParams
): Promise<SamplesListingRow[]> => {
  const db = await sessionDatabase();
  const records = await db.readSampleSummaries(params.scope);
  // Every log under the prefix, not only those with samples: which runs
  // were retried depends on their neighbours.
  const logs = await db.readLogs(params.scope);
  if (logs === null) {
    throw new Error(`Could not read the logs in ${params.scope.prefix}`);
  }
  const contexts = new Map(
    computeLogsWithRetried(logs).map((row) => [row.name, rowContext(row)])
  );
  return pageOf(
    records.map((record) => ({
      logFile: record.file_path,
      summary: record.summary,
      derived: record.derived,
      log: contexts.get(record.file_path) ?? {},
    })),
    params
  );
};

export const useSamplesListing = (
  params: SamplesListingParams
): AsyncData<SamplesListingRow[]> =>
  useAsyncDataFromQuery({
    queryKey: samplesListingKey(params),
    queryFn: () => readSamplesListing(params),
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });

/**
 * Non-React snapshot of a file's settled summaries (no pending merge) — for
 * the running-sample tick/finalize decisions. `logFile` must be the listed
 * name.
 */
export const readSettledSummaries = async (
  logFile: string
): Promise<SampleSummary[]> => {
  const db = await sessionDatabase();
  const records = await db.readSampleSummaries({ file: logFile });
  return records.map((record) => record.summary);
};

/** Whether one settled sample is complete, without materializing its file's
 *  full summary list. */
export const hasCompletedSettledSummary = async (
  logFile: string,
  id: string | number,
  epoch: number
): Promise<boolean> => {
  const db = await sessionDatabase();
  return db.hasCompletedSampleSummary(logFile, id, epoch);
};

/** Drop every samples listing entry under the dir (clear-all path). */
export const removeSamplesListings = (logDir: string): void => {
  queryClient.removeQueries({ queryKey: samplesListingDirKey(logDir) });
};
