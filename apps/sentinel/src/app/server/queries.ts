import { queryOptions } from "@tanstack/react-query";

import { defaultRetry } from "@tsmono/react";

import type { SentinelUiApi } from "../../api/api";
import { UnexpectedResponseError } from "../../api/api-server";

export const STATUS_REFETCH_MS = 5000;

export const statusOptions = (api: SentinelUiApi, live: boolean) =>
  queryOptions({
    queryKey: ["status"] as const,
    queryFn: () => api.getStatus(),
    // The interval is the retry: a failed poll is simply followed by the next.
    retry: false,
    refetchInterval: live ? STATUS_REFETCH_MS : false,
    // Paused freezes the screen, so a focus or reconnect must not refetch.
    refetchOnWindowFocus: live,
    refetchOnReconnect: live,
  });

// One retry, after a second, so a failure shows quickly; the card offers Try
// again. A body of the wrong shape would come back the same, so is not retried.
const retryOnce = (failureCount: number, error: Error): boolean =>
  failureCount < 1 &&
  !(error instanceof UnexpectedResponseError) &&
  defaultRetry(failureCount, error);

// The configuration cannot change while the server runs, so it never goes
// stale (no refetch on mount, focus or reconnect) and is kept however long the
// page sits on another tab.
export const configurationOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["configuration"] as const,
    queryFn: () => api.getConfiguration(),
    retry: retryOnce,
    staleTime: Infinity,
    gcTime: Infinity,
  });
