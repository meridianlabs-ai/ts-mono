import { keepPreviousData, Query, queryOptions } from "@tanstack/react-query";

import { defaultRetry } from "@tsmono/react";

import type { SentinelUiApi } from "../../api/api";
import { UnexpectedResponseError } from "../../api/api-server";
import type { CallsWindow, TaskSource } from "../../types/api-types";

export const POLL_MS = 5000;

// What every query read again every few seconds shares. The footer's chip
// tells these queries by their meta.
// The page is served from the machine it reads, so a browser that says it
// is offline can still reach it: nothing waits for the browser to say
// otherwise.
const ALWAYS = { networkMode: "always", refetchOnReconnect: true } as const;

const POLLED = {
  ...ALWAYS,
  meta: { polled: true },
  // The interval is the retry: a failed poll is simply followed by the next.
  retry: false,
  refetchInterval: POLL_MS,
} as const;

export const isPolled = (query: Query): boolean => query.meta?.polled === true;

const STATUS_KEY = ["status"] as const;

export const isStatus = (query: Query): boolean =>
  query.queryKey.length === 1 && query.queryKey[0] === STATUS_KEY[0];

export const statusOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: STATUS_KEY,
    queryFn: () => api.getStatus(),
    ...POLLED,
  });

export const inFlightOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["in-flight"] as const,
    queryFn: () => api.getInFlight(),
    ...POLLED,
  });

export const decisionsOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["decisions"] as const,
    queryFn: () => api.getDecisions(),
    ...POLLED,
  });

export const sessionsOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["sessions"] as const,
    queryFn: () => api.getSessions(),
    ...POLLED,
  });

// Keyed by the session's number, so each session's page has its own answer.
export const sessionOptions = (api: SentinelUiApi, number: number) =>
  queryOptions({
    queryKey: ["sessions", number] as const,
    queryFn: () => api.getSession(number),
    ...POLLED,
  });

// Keyed by the sample's number, as a session's page is by its session's.
export const sampleOptions = (api: SentinelUiApi, number: number) =>
  queryOptions({
    queryKey: ["samples", number] as const,
    queryFn: () => api.getSample(number),
    ...POLLED,
  });

// Keyed by the call's number. A call that ended doesn't change, but it is
// polled all the same, so that the page says when the server has let it go.
export const callOptions = (api: SentinelUiApi, number: number) =>
  queryOptions({
    queryKey: ["calls", "one", number] as const,
    queryFn: () => api.getCall(number),
    ...POLLED,
  });

export const endedCallsOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["calls", "recent"] as const,
    queryFn: () => api.getEndedCalls(),
    ...POLLED,
  });

export const monitorsOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["monitors"] as const,
    queryFn: () => api.getMonitors(),
    ...POLLED,
  });

export const modelRolesOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["model-roles"] as const,
    queryFn: () => api.getModelRoles(),
    ...POLLED,
  });

export const endpointsOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["endpoints"] as const,
    queryFn: () => api.getEndpoints(),
    ...POLLED,
  });

// Keyed by window, so a change of window fetches only the calls. Until the new
// window answers, the last window's chart stays (as placeholder data). Each
// window's last answer is kept for the whole visit (there are only four).
export const callsOptions = (api: SentinelUiApi, window: CallsWindow) =>
  queryOptions({
    queryKey: ["calls", window] as const,
    queryFn: () => api.getCalls(window),
    placeholderData: keepPreviousData,
    gcTime: Infinity,
    ...POLLED,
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
    ...ALWAYS,
    retry: retryOnce,
    staleTime: Infinity,
    gcTime: Infinity,
  });

// A task from the tasks folder can't change while the server runs, so its
// pages are read once. Until the first answer arrives the request is made
// again every few seconds, as a failed poll is. A task an eval registered
// comes and goes, and its samples' details with it, so its pages are polled.
const READ_ONCE = {
  ...ALWAYS,
  // Read again every few seconds until it answers, so the footer's chip
  // counts its failures as it does a poll's.
  meta: { polled: true },
  retry: false,
  staleTime: Infinity,
  refetchInterval: (query: { state: { data: unknown } }) =>
    query.state.data === undefined ? POLL_MS : false,
} as const;

const read = (registered: TaskSource) =>
  registered === "eval" ? POLLED : READ_ONCE;

// The tasks are a list that gives numbers, as the sessions are: those evals
// registered come and go, so it is read again every few seconds.
export const tasksOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["tasks"] as const,
    queryFn: () => api.getTasks(),
    ...POLLED,
  });

// Keyed by where the task was registered and its number.
export const taskOptions = (
  api: SentinelUiApi,
  registered: TaskSource,
  number: number
) =>
  queryOptions({
    queryKey: ["tasks", registered, number] as const,
    queryFn: () => api.getTask(registered, number),
    ...read(registered),
  });

/** The server's answer for a place in a task's samples was another sample's. */
export class AnotherSampleError extends Error {
  constructor() {
    super("The server answered with another sample");
    this.name = "AnotherSampleError";
  }
}

// Keyed by the sample's place and its id, as the row asking has them. An
// answer for the place that holds another sample's details is a failed read:
// the row says it couldn't load, and the read is made again.
export const taskSampleOptions = (
  api: SentinelUiApi,
  registered: TaskSource,
  task: number,
  number: number,
  sampleId: string
) =>
  queryOptions({
    queryKey: ["tasks", registered, task, "samples", number, sampleId] as const,
    queryFn: async () => {
      const answer = await api.getTaskSample(registered, task, number);
      if (answer.sample !== null && answer.sample.sample_id !== sampleId) {
        throw new AnotherSampleError();
      }
      return answer;
    },
    ...read(registered),
  });
