import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FC, ReactNode } from "react";

import type { SentinelUiApi } from "../api/api";
import { ApiProvider } from "../state/api";

import {
  calls,
  CONFIGURATION,
  DECISIONS,
  ENDED_CALLS,
  ENDPOINTS,
  IN_FLIGHT,
  MODEL_ROLES,
  MONITORS,
  NO_CALL,
  NO_SAMPLE,
  NO_SESSION,
  NO_TASK,
  NO_TASK_SAMPLE,
  SESSIONS,
  STATUS,
  TASKS,
} from "./fixtures";

export const fakeApi = (
  overrides: Partial<SentinelUiApi> = {}
): SentinelUiApi => ({
  getStatus: () => Promise.resolve(STATUS),
  getConfiguration: () => Promise.resolve(CONFIGURATION),
  getInFlight: () => Promise.resolve(IN_FLIGHT),
  getCalls: (window) => Promise.resolve(calls(window)),
  getDecisions: () => Promise.resolve(DECISIONS),
  getSessions: () => Promise.resolve(SESSIONS),
  getSession: () => Promise.resolve(NO_SESSION),
  getSample: () => Promise.resolve(NO_SAMPLE),
  getCall: () => Promise.resolve(NO_CALL),
  getEndedCalls: () => Promise.resolve(ENDED_CALLS),
  getMonitors: () => Promise.resolve(MONITORS),
  getModelRoles: () => Promise.resolve(MODEL_ROLES),
  getEndpoints: () => Promise.resolve(ENDPOINTS),
  getTasks: () => Promise.resolve(TASKS),
  getTask: () => Promise.resolve(NO_TASK),
  getTaskSample: () => Promise.resolve(NO_TASK_SAMPLE),
  ...overrides,
});

export const withProviders = (
  api: SentinelUiApi,
  client: QueryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
): FC<{ children: ReactNode }> => {
  const Wrapper: FC<{ children: ReactNode }> = ({ children }) => (
    <QueryClientProvider client={client}>
      <ApiProvider api={api}>{children}</ApiProvider>
    </QueryClientProvider>
  );
  return Wrapper;
};
