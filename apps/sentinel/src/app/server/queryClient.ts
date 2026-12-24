import { QueryCache, QueryClient } from "@tanstack/react-query";

import { defaultRetry } from "@tsmono/react";
import { ApiError } from "@tsmono/util";

import { SESSIONS_SINCE } from "./queries";

export const createQueryClient = (onUnauthorized: () => void): QueryClient => {
  const client = new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        if (error instanceof ApiError && error.status === 401) {
          onUnauthorized();
        }
      },
    }),
    defaultOptions: { queries: { retry: defaultRetry } },
  });
  // Nothing observes it, and it must outlast every page that reads it.
  client.setQueryDefaults(SESSIONS_SINCE, { gcTime: Infinity });
  return client;
};
