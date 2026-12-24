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

// What every query the Live / Paused control governs shares. The footer and
// the Live switch find these queries by their meta.
interface PolledOptions {
  meta: { polled: true };
  retry: false;
  refetchInterval: number | false;
  refetchOnWindowFocus: boolean;
  refetchOnReconnect: boolean;
  refetchOnMount: boolean;
}

const polled = (live: boolean): PolledOptions => ({
  meta: { polled: true },
  // The interval is the retry: a failed poll is simply followed by the next.
  retry: false,
  refetchInterval: live ? POLL_MS : false,
  // Paused freezes the screen, so a focus, reconnect or return to the page
  // must not refetch. A page with nothing to show yet still fetches once.
  refetchOnWindowFocus: live,
  refetchOnReconnect: live,
  refetchOnMount: live,
});

export const isPolled = (query: Query): boolean => query.meta?.polled === true;

export const statusOptions = (api: SentinelUiApi, live: boolean) =>
  queryOptions({
    queryKey: ["status"] as const,
    queryFn: () => api.getStatus(),
    ...polled(live),
  });

export const inFlightOptions = (api: SentinelUiApi, live: boolean) =>
  queryOptions({
    queryKey: ["in-flight"] as const,
    queryFn: () => api.getInFlight(),
    ...polled(live),
  });

export const decisionsOptions = (api: SentinelUiApi, live: boolean) =>
  queryOptions({
    queryKey: ["decisions"] as const,
    queryFn: () => api.getDecisions(),
    ...polled(live),
  });

/**
 * Where the app keeps when the server whose sessions it last listed began
 * keeping them. A server that starts again numbers its sessions, samples and
 * calls from 1 again, so a number means one of them only together with this.
 */
export const SESSIONS_SINCE = ["sessions-since"] as const;

/**
 * Where the app keeps when the server began keeping each other list that
 * gives numbers: the calls that ended, and the recent decisions.
 */
export const LISTS_SINCE = ["lists-since"] as const;

// The calls that ended and the recent decisions give calls' numbers too, and
// each has its own time of beginning, which is not the sessions'. Where a
// list's own changes, the server has started again and the list's numbers are
// the new server's, so the app forgets which server its numbers were of: the
// next page opened by number takes the server it finds.
const ofAList = <Answer extends { since: string }>(
  client: QueryClient,
  list: "calls" | "events",
  answer: Answer
): Answer => {
  const key = [...LISTS_SINCE, list];
  const known = client.getQueryData<string>(key);
  client.setQueryData(key, answer.since);
  if (known !== undefined && Date.parse(known) !== Date.parse(answer.since)) {
    client.removeQueries({ queryKey: SESSIONS_SINCE, exact: true });
  }
  return answer;
};

export const recentEventsOptions = (api: SentinelUiApi, live: boolean) =>
  queryOptions({
    queryKey: ["recent-events"] as const,
    queryFn: async ({ client }) =>
      ofAList(client, "events", await api.getRecentEvents()),
    ...polled(live),
  });

// The list is where a session's number is read from, so it says whose
// numbers the app holds.
export const sessionsOptions = (api: SentinelUiApi, live: boolean) =>
  queryOptions({
    queryKey: ["sessions"] as const,
    queryFn: async ({ client }) => {
      const answer = await api.getSessions();
      client.setQueryData(SESSIONS_SINCE, answer.since);
      return answer;
    },
    ...polled(live),
  });

// An answer for one number is of the server that gave the number only if it
// began when that one did. An answer from a server that began at another
// time is of another session, sample or call, and `none` is given in its
// place: a page left open across a restart, or gone back to, never shows
// another's under an old number. An address opened afresh has nothing to
// compare with, and takes the server it finds.
const ofTheSameServer = <Answer extends { since: string }>(
  client: QueryClient,
  answer: Answer,
  none: (since: string) => Answer
): Answer => {
  const known = client.getQueryData<string>(SESSIONS_SINCE);
  if (known === undefined) {
    client.setQueryData(SESSIONS_SINCE, answer.since);
    return answer;
  }
  return Date.parse(known) === Date.parse(answer.since)
    ? answer
    : none(answer.since);
};

// Keyed by the session's number, so each session's page has its own answer.
export const sessionOptions = (
  api: SentinelUiApi,
  live: boolean,
  number: number
) =>
  queryOptions({
    queryKey: ["sessions", number] as const,
    queryFn: async ({ client }) =>
      ofTheSameServer(client, await api.getSession(number), (since) => ({
        since,
        session: null,
        samples: [],
        calls: [],
      })),
    ...polled(live),
  });

// Keyed by the sample's number, as a session's page is by its session's.
export const sampleOptions = (
  api: SentinelUiApi,
  live: boolean,
  number: number
) =>
  queryOptions({
    queryKey: ["samples", number] as const,
    queryFn: async ({ client }) =>
      ofTheSameServer(client, await api.getSample(number), (since) => ({
        since,
        sample: null,
        session: null,
        calls: [],
      })),
    ...polled(live),
  });

// Keyed by the call's number. A call that ended doesn't change, but it is
// polled all the same, so that the page says when the server has let it go.
export const callOptions = (
  api: SentinelUiApi,
  live: boolean,
  number: number
) =>
  queryOptions({
    queryKey: ["calls", "one", number] as const,
    queryFn: async ({ client }) =>
      ofTheSameServer(client, await api.getCall(number), (since) => ({
        since,
        call: null,
        steps: [],
        steps_begun: 0,
      })),
    ...polled(live),
  });

export const endedCallsOptions = (api: SentinelUiApi, live: boolean) =>
  queryOptions({
    queryKey: ["calls", "recent"] as const,
    queryFn: async ({ client }) =>
      ofAList(client, "calls", await api.getEndedCalls()),
    ...polled(live),
  });

export const monitorsOptions = (api: SentinelUiApi, live: boolean) =>
  queryOptions({
    queryKey: ["monitors"] as const,
    queryFn: () => api.getMonitors(),
    ...polled(live),
  });

export const modelRolesOptions = (api: SentinelUiApi, live: boolean) =>
  queryOptions({
    queryKey: ["model-roles"] as const,
    queryFn: () => api.getModelRoles(),
    ...polled(live),
  });

export const endpointsOptions = (api: SentinelUiApi, live: boolean) =>
  queryOptions({
    queryKey: ["endpoints"] as const,
    queryFn: () => api.getEndpoints(),
    ...polled(live),
  });

// Keyed by window, so a change of window fetches only the calls. Until the new
// window answers, the last window's chart stays (as placeholder data). Each
// window's last answer is kept for the whole visit (there are only four), so
// while Paused, choosing a window shows what it last had, however old, and
// fetches only a window never fetched.
export const callsOptions = (
  api: SentinelUiApi,
  live: boolean,
  window: CallsWindow
) =>
  queryOptions({
    queryKey: ["calls", window] as const,
    queryFn: () => api.getCalls(window),
    placeholderData: keepPreviousData,
    gcTime: Infinity,
    ...polled(live),
    // A change of key refetches a stale query whatever refetchOnMount says,
    // so while Paused nothing counts as stale.
    staleTime: live ? 0 : Infinity,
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
