import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type PropsWithChildren } from "react";

import type { ScoutApiV2 } from "../api/api";
import { apiScoutServer } from "../api/api-scout-server";
import { ApiProvider, createStore, StoreProvider } from "../state/store";

export function createTestWrapper(
  api?: ScoutApiV2
): React.ComponentType<PropsWithChildren> {
  return createTestWrapperWithStore(api).wrapper;
}

export function createTestWrapperWithStore(api = apiScoutServer()): {
  wrapper: React.ComponentType<PropsWithChildren>;
  store: ReturnType<typeof createStore>;
} {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });

  const store = createStore(api);

  const wrapper = function TestWrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={queryClient}>
        <ApiProvider value={api}>
          <StoreProvider value={store}>{children}</StoreProvider>
        </ApiProvider>
      </QueryClientProvider>
    );
  };

  return { wrapper, store };
}
