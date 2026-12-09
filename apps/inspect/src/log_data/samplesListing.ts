import { keepPreviousData } from "@tanstack/react-query";

import { useAsyncDataFromQuery } from "@tsmono/react/hooks";
import { AsyncData } from "@tsmono/util";

import { EvalLogStatus } from "../@types/extraInspect";
import { Log, SampleDerived, SampleSummary } from "../client/api/types";
import { SampleSummariesScope } from "../client/database";
import { queryClient } from "../state/queryClient";

import { sessionDatabase } from "./databaseInstance";
import { samplesListingKeyRoot } from "./databaseListings";

/**
 * The scoped samples read: sample summaries under a scope (samples mode
 * reads a path prefix; an open log reads its own through `useStoredLog`),
 * each row carrying its log's display context, joined here so consumers
 * never join by name. Db-backed queryFns, refetched after each commit that
 * wrote sample summaries (`sampleRowsChanged`), `keepPreviousData` across
 * refetches, GC-able when unobserved.
 *
 * Paged queryFn shape from day one: `limit`/`cursor` participate in the query
 * key and read, so flipping the listing to pages is a queryFn swap, not a
 * contract change. Phase-2 consumers read one big page.
 */

export type SamplesScope = SampleSummariesScope;

export interface SamplesListingLogContext {
  created?: string;
  task?: string;
  model?: string;
  status?: EvalLogStatus;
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

const rowContext = (row: Log | undefined): SamplesListingLogContext =>
  row === undefined
    ? {}
    : {
        created: row.header?.eval.created,
        task: row.task ?? undefined,
        model: row.model,
        status: row.status,
      };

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
  const files = [...new Set(records.map((record) => record.file_path))];
  const rows = await db.readLogRows(files);
  const contexts = new Map(files.map((file) => [file, rowContext(rows[file])]));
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

/**
 * File scopes must use the LISTED name (the key the store uses) — callers
 * with a route-form file resolve it first (`resolveLogKey`). Prefix scopes
 * are absolute paths.
 */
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
