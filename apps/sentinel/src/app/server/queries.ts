import { queryOptions } from "@tanstack/react-query";

import type { SentinelUiApi } from "../../api/api";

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

// The configuration cannot change while the server runs: one fetch per page
// load, kept across tab switches, and outside Live/Paused.
export const configurationOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["configuration"] as const,
    queryFn: () => api.getConfiguration(),
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
