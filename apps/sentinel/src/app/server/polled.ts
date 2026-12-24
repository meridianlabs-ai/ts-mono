import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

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

export const useStatus = (): Polled<StatusResponse> => {
  const query = useQuery(statusOptions(useApi()));
  return { data: query.data, failing: isFailing(query) };
};

export const useInFlight = (): Polled<InFlightResponse> => {
  const query = useQuery(inFlightOptions(useApi()));
  return { data: query.data, failing: isFailing(query) };
};

export const useDecisions = (): Polled<DecisionsResponse> => {
  const query = useQuery(decisionsOptions(useApi()));
  return { data: query.data, failing: isFailing(query) };
};

export const useRecentEvents = (): Polled<RecentEventsResponse> => {
  const query = useQuery(recentEventsOptions(useApi()));
  return { data: query.data, failing: isFailing(query) };
};

export const useSessions = (): Polled<SessionsResponse> => {
  const query = useQuery(sessionsOptions(useApi()));
  return { data: query.data, failing: isFailing(query) };
};

export const useSession = (number: number): Polled<SessionResponse> => {
  const query = useQuery(sessionOptions(useApi(), number));
  return { data: query.data, failing: isFailing(query) };
};

export const useSample = (number: number): Polled<SampleResponse> => {
  const query = useQuery(sampleOptions(useApi(), number));
  return { data: query.data, failing: isFailing(query) };
};

export const useCall = (number: number): Polled<CallResponse> => {
  const query = useQuery(callOptions(useApi(), number));
  return { data: query.data, failing: isFailing(query) };
};

export const useEndedCalls = (): Polled<EndedCallsResponse> => {
  const query = useQuery(endedCallsOptions(useApi()));
  return { data: query.data, failing: isFailing(query) };
};

export const useMonitors = (): Polled<MonitorsResponse> => {
  const query = useQuery(monitorsOptions(useApi()));
  return { data: query.data, failing: isFailing(query) };
};

export const useModelRoles = (): Polled<ModelRolesResponse> => {
  const query = useQuery(modelRolesOptions(useApi()));
  return { data: query.data, failing: isFailing(query) };
};

export const useEndpoints = (): Polled<EndpointsResponse> => {
  const query = useQuery(endpointsOptions(useApi()));
  return { data: query.data, failing: isFailing(query) };
};

export interface PolledCalls extends Polled<CallsResponse> {
  /** `data` is another window's, shown while the chosen one loads. */
  previous: boolean;
}

export const useCalls = (window: CallsWindow): PolledCalls => {
  const query = useQuery(callsOptions(useApi(), window));
  return {
    data: query.data,
    failing: isFailing(query),
    previous: query.isPlaceholderData,
  };
};

/**
 * Whether the page is out of touch with the server: the latest read of
 * something on screen failed, the status among them. It holds until each has
 * been read again.
 */
export const useOutOfTouch = (): boolean => {
  const cache = useQueryClient().getQueryCache();
  const subscribe = (onChange: () => void) => cache.subscribe(onChange);
  return useSyncExternalStore(subscribe, () =>
    cache
      .findAll({
        predicate: (query) => isPolled(query) && query.getObserversCount() > 0,
      })
      .some((query) => isFailing(query.state))
  );
};
