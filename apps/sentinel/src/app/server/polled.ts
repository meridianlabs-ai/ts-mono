import { Query, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";

import { ApiError } from "@tsmono/util";

import { UnexpectedResponseError } from "../../api/api-server";
import { useApi } from "../../state/api";
import type {
  CallResponse,
  CallsResponse,
  CallsWindow,
  DecisionsResponse,
  EndedCallsResponse,
  EndpointsResponse,
  InFlightResponse,
  ModelRolesResponse,
  MonitorsResponse,
  RecentEventsResponse,
  SampleResponse,
  SessionResponse,
  SessionsResponse,
  StatusResponse,
} from "../../types/api-types";

import { useLive } from "./live";
import {
  callOptions,
  callsOptions,
  decisionsOptions,
  endedCallsOptions,
  endpointsOptions,
  inFlightOptions,
  isPolled,
  modelRolesOptions,
  monitorsOptions,
  recentEventsOptions,
  sampleOptions,
  sessionOptions,
  sessionsOptions,
  statusOptions,
} from "./queries";

export interface Polled<T> {
  data: T | undefined;
  /** The last fetch failed; `data`, if any, is from before it. */
  failing: boolean;
}

interface QueryTimes {
  dataUpdatedAt: number;
  errorUpdatedAt: number;
}

// react-query clears `error` when a refetch starts with no data, but keeps
// when it last failed, so this holds until a fetch succeeds.
const isFailing = (state: QueryTimes): boolean =>
  state.errorUpdatedAt > state.dataUpdatedAt;

export const useStatus = (live: boolean): Polled<StatusResponse> => {
  const query = useQuery(statusOptions(useApi(), live));
  return { data: query.data, failing: isFailing(query) };
};

export const useInFlight = (): Polled<InFlightResponse> => {
  const query = useQuery(inFlightOptions(useApi(), useLive()));
  return { data: query.data, failing: isFailing(query) };
};

export const useDecisions = (): Polled<DecisionsResponse> => {
  const query = useQuery(decisionsOptions(useApi(), useLive()));
  return { data: query.data, failing: isFailing(query) };
};

export const useRecentEvents = (): Polled<RecentEventsResponse> => {
  const query = useQuery(recentEventsOptions(useApi(), useLive()));
  return { data: query.data, failing: isFailing(query) };
};

export const useSessions = (): Polled<SessionsResponse> => {
  const query = useQuery(sessionsOptions(useApi(), useLive()));
  return { data: query.data, failing: isFailing(query) };
};

export const useSession = (number: number): Polled<SessionResponse> => {
  const query = useQuery(sessionOptions(useApi(), useLive(), number));
  return { data: query.data, failing: isFailing(query) };
};

export const useSample = (number: number): Polled<SampleResponse> => {
  const query = useQuery(sampleOptions(useApi(), useLive(), number));
  return { data: query.data, failing: isFailing(query) };
};

export const useCall = (number: number): Polled<CallResponse> => {
  const query = useQuery(callOptions(useApi(), useLive(), number));
  return { data: query.data, failing: isFailing(query) };
};

export const useEndedCalls = (): Polled<EndedCallsResponse> => {
  const query = useQuery(endedCallsOptions(useApi(), useLive()));
  return { data: query.data, failing: isFailing(query) };
};

export const useMonitors = (): Polled<MonitorsResponse> => {
  const query = useQuery(monitorsOptions(useApi(), useLive()));
  return { data: query.data, failing: isFailing(query) };
};

export const useModelRoles = (): Polled<ModelRolesResponse> => {
  const query = useQuery(modelRolesOptions(useApi(), useLive()));
  return { data: query.data, failing: isFailing(query) };
};

export const useEndpoints = (): Polled<EndpointsResponse> => {
  const query = useQuery(endpointsOptions(useApi(), useLive()));
  return { data: query.data, failing: isFailing(query) };
};

export interface PolledCalls extends Polled<CallsResponse> {
  /** `data` is another window's, shown while the chosen one loads. */
  previous: boolean;
}

export const useCalls = (window: CallsWindow): PolledCalls => {
  const query = useQuery(callsOptions(useApi(), useLive(), window));
  return {
    data: query.data,
    failing: isFailing(query),
    previous: query.isPlaceholderData,
  };
};

/** Refetches, at once, every polled query on screen. */
export const useRefetchPolled = (): (() => void) => {
  const client = useQueryClient();
  return () => {
    // A failed refetch lands in its query's error; this never rejects.
    client
      .refetchQueries({ predicate: isPolled, type: "active" })
      .catch(() => undefined);
  };
};

export type PollFailure = "unreachable" | "failed" | null;

export interface PollHealth {
  /** When the oldest data on screen was fetched, if any has been. */
  updatedAt: number | undefined;
  /** The status getting no answer means the server can't be reached; a
   * wrong answer to it, or any other polled query failing, means only that
   * data could not be read. */
  failure: PollFailure;
}

const isStatus = (query: Query): boolean => query.queryKey[0] === "status";

// Whether any polled query on screen is failing: the status, with its error
// (null while it refetches), or only others.
type Failing = "none" | "other" | "status" | Error;

// An error status or a body that doesn't parse is still an answer.
const answered = (error: unknown): boolean =>
  error instanceof ApiError || error instanceof UnexpectedResponseError;

/** How fresh the polled data on screen is, across the shell and the page. */
export const usePollHealth = (): PollHealth => {
  const cache = useQueryClient().getQueryCache();
  const onScreen = () =>
    cache.findAll({
      predicate: (query) => isPolled(query) && query.getObserversCount() > 0,
    });
  const subscribe = (onChange: () => void) => cache.subscribe(onChange);

  // Until the status has answered there is nothing to say the data is "of";
  // after that, a page query still awaiting its first answer is not older.
  const updatedAt = useSyncExternalStore(subscribe, () => {
    const queries = onScreen();
    const status = queries.find(isStatus);
    if (!status || status.state.dataUpdatedAt === 0) return undefined;
    const times = queries
      .map((query) => query.state.dataUpdatedAt)
      .filter((at) => at > 0);
    return Math.min(...times);
  });
  const failing = useSyncExternalStore(subscribe, (): Failing => {
    const queries = onScreen().filter((query) => isFailing(query.state));
    const status = queries.find(isStatus);
    if (!status) return queries.length > 0 ? "other" : "none";
    return status.state.error === null ? "status" : status.state.error;
  });
  // react-query clears the error while a query that never answered refetches,
  // so the last error's verdict holds until the next error.
  const [lastAnswered, setLastAnswered] = useState(false);
  const statusAnswered =
    failing instanceof Error ? answered(failing) : lastAnswered;
  if (statusAnswered !== lastAnswered) setLastAnswered(statusAnswered);
  const failure: PollFailure =
    failing === "none"
      ? null
      : failing === "other" || statusAnswered
        ? "failed"
        : "unreachable";
  return { updatedAt, failure };
};
