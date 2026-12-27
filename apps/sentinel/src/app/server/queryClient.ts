import { QueryCache, QueryClient } from "@tanstack/react-query";

import { defaultRetry } from "@tsmono/react";
import { ApiError } from "@tsmono/util";

export const createQueryClient = (onUnauthorized: () => void): QueryClient => {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        if (error instanceof ApiError && error.status === 401) {
          onUnauthorized();
        }
      },
    }),
    defaultOptions: { queries: { retry: defaultRetry } },
  });
};
