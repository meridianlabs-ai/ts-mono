import {
  Query,
  QueryCacheNotifyEvent,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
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
  SampleResponse,
  SessionResponse,
  SessionsResponse,
  StatusResponse,
  TaskResponse,
  TaskSampleResponse,
  TaskSource,
  TasksResponse,
} from "../../types/api-types";

import {
  callOptions,
  callsOptions,
  decisionsOptions,
  endedCallsOptions,
  endpointsOptions,
  inFlightOptions,
  isPolled,
  isStatus,
  modelRolesOptions,
  monitorsOptions,
  sampleOptions,
  sessionOptions,
  sessionsOptions,
  statusOptions,
  taskOptions,
  taskSampleOptions,
  tasksOptions,
} from "./queries";
import { useOpenedOnThisServer } from "./ServerProvider";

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

export const useSessions = (): Polled<SessionsResponse> => {
  const query = useQuery(sessionsOptions(useApi()));
  return { data: query.data, failing: isFailing(query) };
};

// A page opened on a server that has since started again asks nothing: its
// number is another's on the server now read. It is given the answer the
// server gives for a number it doesn't have, so the page says the record is
// no longer available. No page reads the instant.
const GONE_SINCE = new Date(0).toISOString();
const GONE_SESSION: SessionResponse = {
  since: GONE_SINCE,
  session: null,
  samples: [],
  calls: [],
};
const GONE_SAMPLE: SampleResponse = {
  since: GONE_SINCE,
  sample: null,
  session: null,
  calls: [],
};
const GONE_CALL: CallResponse = {
  since: GONE_SINCE,
  call: null,
  steps: [],
  steps_begun: 0,
};
const GONE_TASK: TaskResponse = { since: GONE_SINCE, task: null };

const gone = <T>(data: T): Polled<T> => ({ data, failing: false });

export const useSession = (number: number): Polled<SessionResponse> => {
  const here = useOpenedOnThisServer();
  const query = useQuery({
    ...sessionOptions(useApi(), number),
    enabled: here,
  });
  return here
    ? { data: query.data, failing: isFailing(query) }
    : gone(GONE_SESSION);
};

export const useSample = (number: number): Polled<SampleResponse> => {
  const here = useOpenedOnThisServer();
  const query = useQuery({ ...sampleOptions(useApi(), number), enabled: here });
  return here
    ? { data: query.data, failing: isFailing(query) }
    : gone(GONE_SAMPLE);
};

export const useCall = (number: number): Polled<CallResponse> => {
  const here = useOpenedOnThisServer();
  const query = useQuery({ ...callOptions(useApi(), number), enabled: here });
  return here
    ? { data: query.data, failing: isFailing(query) }
    : gone(GONE_CALL);
};

/** The tasks the server has: the tasks folder's, and those evals registered. */
export const useTasks = (): Polled<TasksResponse> => {
  const query = useQuery(tasksOptions(useApi()));
  return { data: query.data, failing: isFailing(query) };
};

export const useTask = (
  registered: TaskSource,
  number: number
): Polled<TaskResponse> => {
  const here = useOpenedOnThisServer();
  const query = useQuery({
    ...taskOptions(useApi(), registered, number),
    enabled: here,
  });
  return here
    ? { data: query.data, failing: isFailing(query) }
    : gone(GONE_TASK);
};

export const useTaskSample = (
  registered: TaskSource,
  task: number,
  number: number,
  sampleId: string
): Polled<TaskSampleResponse> => {
  const here = useOpenedOnThisServer();
  const query = useQuery({
    ...taskSampleOptions(useApi(), registered, task, number, sampleId),
    enabled: here,
  });
  return here
    ? { data: query.data, failing: isFailing(query) }
    : gone({
        since: GONE_SINCE,
        registered,
        task_number: task,
        task_found: false,
        task: null,
        sample: null,
      });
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

// How many reads in a row each query has failed, kept as the cache says how
// each read ended: one more for a failure, none again after a success.
// Keyed by the cache's own query, which goes when the cache drops it.
const failuresInARow = new WeakMap<object, number>();

const noteHowAReadEnded = (event: QueryCacheNotifyEvent): void => {
  if (event.type !== "updated") return;
  if (event.action.type === "error") {
    failuresInARow.set(event.query, (failuresInARow.get(event.query) ?? 0) + 1);
  } else if (event.action.type === "success") {
    failuresInARow.delete(event.query);
  }
};

// One failed read among those read again every few seconds says little: the
// next is seconds away. So a read counts once it has failed twice in a row.
// The status counts at its first failure, being the read that says whether
// the server is there; so does a read that isn't read again by itself, which
// has had its retry already.
const countsAsOutOfTouch = (query: Query): boolean =>
  isFailing(query.state) &&
  (isStatus(query) ||
    !isPolled(query) ||
    (failuresInARow.get(query) ?? 0) >= 2);

/**
 * Whether the page is out of touch with the server: the latest read of the
 * status failed, or of anything else on screen and the one before it too. It
 * holds until that has been read again.
 */
export const useOutOfTouch = (): boolean => {
  const cache = useQueryClient().getQueryCache();
  const subscribe = (onChange: () => void) =>
    cache.subscribe((event) => {
      noteHowAReadEnded(event);
      onChange();
    });
  return useSyncExternalStore(subscribe, () =>
    cache
      .findAll({ predicate: (query) => query.getObserversCount() > 0 })
      .some(countsAsOutOfTouch)
  );
};
