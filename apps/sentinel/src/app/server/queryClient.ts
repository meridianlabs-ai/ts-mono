import { QueryCache, QueryClient } from "@tanstack/react-query";

import { defaultRetry } from "@tsmono/react";
import { ApiError } from "@tsmono/util";

import { LISTS_SINCE, SESSIONS_SINCE } from "./queries";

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
  // Nothing observes these, and they must outlast every page that reads them.
  client.setQueryDefaults(SESSIONS_SINCE, { gcTime: Infinity });
  client.setQueryDefaults(LISTS_SINCE, { gcTime: Infinity });
  return client;
};
