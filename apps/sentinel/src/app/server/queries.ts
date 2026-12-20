import { queryOptions } from "@tanstack/react-query";

import type { SentinelUiApi } from "../../api/api";

export const STATUS_REFETCH_MS = 5000;

export const statusOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["status"] as const,
    queryFn: () => api.getStatus(),
    // The interval is the retry: a failed poll is simply followed by the next.
    retry: false,
    refetchInterval: STATUS_REFETCH_MS,
  });
