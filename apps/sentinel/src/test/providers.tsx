import { QueryClient } from "@tanstack/react-query";
import { FC, ReactNode } from "react";

import type { SentinelUiApi } from "../api/api";
import { createServer } from "../app/server/server";
import { ServerProvider } from "../app/server/ServerProvider";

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

const plainClient = (): QueryClient =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

/**
 * The app's providers around a test's page. `client` is the query client the
 * page starts on; a server that starts again in the test gets a new one, as
 * it does in the app.
 */
export const withProviders = (
  api: SentinelUiApi,
  client: QueryClient = plainClient()
): FC<{ children: ReactNode }> => {
  let first: QueryClient | null = client;
  const server = createServer(api, () => {
    const next = first ?? plainClient();
    first = null;
    return next;
  });
  const Wrapper: FC<{ children: ReactNode }> = ({ children }) => (
    <ServerProvider server={server}>{children}</ServerProvider>
  );
  return Wrapper;
};
