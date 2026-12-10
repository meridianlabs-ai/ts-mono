import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { useAsyncDataFromQuery } from "@tsmono/react/hooks";
import { AsyncData } from "@tsmono/util";

import {
  databaseLogsListingKeyRoot,
  readLogsOverview,
  type LogsOverview,
  type LogsOverviewView,
} from "../../log_data";

import type { LogDataColumns } from "./grid/columns/hooks";

interface UseLogsOverviewParams {
  logDir: string;
  /** Cache identity of the view (see `useDatabaseLogsListingQuery`'s
   *  `universe`) — everything `view` reads beyond the records. `undefined`
   *  while the scope is hydrating (disables the query). */
  universe: string | undefined;
  view: LogsOverviewView;
}

const overviewQuery = ({ logDir, universe, view }: UseLogsOverviewParams) => ({
  queryKey: [...databaseLogsListingKeyRoot, "overview", logDir, universe],
  queryFn: () => readLogsOverview(logDir, view),
  enabled: universe !== undefined,
  staleTime: 0,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
});

/**
 * The page-level aggregates beside the row query (see `readLogsOverview`).
 * Keyed under the listing root so the listing's change listener refreshes
 * it alongside the row queries.
 */
export const useLogsOverview = (
  params: UseLogsOverviewParams
): AsyncData<LogsOverview> => useAsyncDataFromQuery(overviewQuery(params));

const columnFacts = ({
  scorers,
  hasSampleLimits,
}: LogsOverview): LogDataColumns => ({ scorers, hasSampleLimits });

/**
 * The column facts of the same read. Unlike the overview, these stay at the
 * last scope's values while the next scope is read, so a score column, and
 * a sort on it, stays mounted for as long as the panel does. A panel mounted
 * on a scope it has not read has nothing to hold.
 */
export const useLogDataColumns = (
  params: UseLogsOverviewParams
): LogDataColumns | undefined =>
  useQuery({
    ...overviewQuery(params),
    select: columnFacts,
    placeholderData: keepPreviousData,
  }).data;
