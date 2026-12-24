import {
  keepPreviousData,
  Query,
  QueryClient,
  queryOptions,
} from "@tanstack/react-query";

import { defaultRetry } from "@tsmono/react";

import type { SentinelUiApi } from "../../api/api";
import { UnexpectedResponseError } from "../../api/api-server";
import type { CallsWindow } from "../../types/api-types";

export const POLL_MS = 5000;

// What every query read again every few seconds shares. The footer's chip
// tells these queries by their meta.
const POLLED = {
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

export const recentEventsOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["recent-events"] as const,
    queryFn: async ({ client }) =>
      fromAList(client, await api.getRecentEvents()),
    ...POLLED,
  });

/**
 * Where the app keeps when the server whose lists it last read began keeping
 * them. A server that starts again numbers its sessions, samples and calls from
 * 1 again, so a number means one of them only together with this. The server
 * sends the same instant with every list that gives numbers and with every
 * answer for one number.
 */
export const NUMBERS_SINCE = ["numbers-since"] as const;

const sameInstant = (one: string, other: string): boolean =>
  Date.parse(one) === Date.parse(other);

// A list is where a number on screen is read from, so the latest list read
// says whose numbers the app holds: the first to answer, and any from a
// server that began at another time, which is one that started again.
const fromAList = <Answer extends { since: string }>(
  client: QueryClient,
  answer: Answer
): Answer => {
  const known = client.getQueryData<string>(NUMBERS_SINCE);
  if (known === undefined || !sameInstant(known, answer.since)) {
    client.setQueryData(NUMBERS_SINCE, answer.since);
  }
  return answer;
};

// What an answer for one number shares. It is dropped as its page is left,
// so a page arrived at never shows what an earlier visit read, which after a
// restart would be another's under the same number.
const numbered = { gcTime: 0 } as const;

// An answer for one number is of the server that gave the number only if it
// began when that one did. A page that has shown an answer holds to the
// server of that answer for as long as it is open; one that hasn't takes the
// server of the lists last read. An answer from a server that began at
// another time is another's under the same number, and `none` is given in
// its place. An address opened with no list read has nothing to compare
// with, and takes the server it finds.
const ofTheSameServer = <Answer extends { since: string }>(
  client: QueryClient,
  key: readonly unknown[],
  answer: Answer,
  none: (since: string) => Answer
): Answer => {
  const issued =
    client.getQueryData<{ since: string }>(key)?.since ??
    client.getQueryData<string>(NUMBERS_SINCE);
  if (issued === undefined) {
    client.setQueryData(NUMBERS_SINCE, answer.since);
    return answer;
  }
  return sameInstant(issued, answer.since) ? answer : none(issued);
};

export const sessionsOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["sessions"] as const,
    queryFn: async ({ client }) => fromAList(client, await api.getSessions()),
    ...POLLED,
  });

// Keyed by the session's number, so each session's page has its own answer.
export const sessionOptions = (api: SentinelUiApi, number: number) =>
  queryOptions({
    queryKey: ["sessions", number] as const,
    queryFn: async ({ client, queryKey }) =>
      ofTheSameServer(
        client,
        queryKey,
        await api.getSession(number),
        (since) => ({ since, session: null, samples: [], calls: [] })
      ),
    ...POLLED,
    ...numbered,
  });

// Keyed by the sample's number, as a session's page is by its session's.
export const sampleOptions = (api: SentinelUiApi, number: number) =>
  queryOptions({
    queryKey: ["samples", number] as const,
    queryFn: async ({ client, queryKey }) =>
      ofTheSameServer(
        client,
        queryKey,
        await api.getSample(number),
        (since) => ({ since, sample: null, session: null, calls: [] })
      ),
    ...POLLED,
    ...numbered,
  });

// Keyed by the call's number. A call that ended doesn't change, but it is
// polled all the same, so that the page says when the server has let it go.
export const callOptions = (api: SentinelUiApi, number: number) =>
  queryOptions({
    queryKey: ["calls", "one", number] as const,
    queryFn: async ({ client, queryKey }) =>
      ofTheSameServer(client, queryKey, await api.getCall(number), (since) => ({
        since,
        call: null,
        steps: [],
        steps_begun: 0,
      })),
    ...POLLED,
    ...numbered,
  });

export const endedCallsOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["calls", "recent"] as const,
    queryFn: async ({ client }) => fromAList(client, await api.getEndedCalls()),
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
    retry: retryOnce,
    staleTime: Infinity,
    gcTime: Infinity,
  });
