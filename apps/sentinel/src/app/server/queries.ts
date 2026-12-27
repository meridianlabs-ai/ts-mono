import {
  keepPreviousData,
  Query,
  QueryClient,
  queryOptions,
} from "@tanstack/react-query";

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

// What the server says of itself as a whole, which holds for as long as it
// runs and no longer. None of these answers says when its server began, so
// each is dropped when another answer shows the server started again.
const OF_ONE_SERVER: ReadonlySet<unknown> = new Set([
  "configuration",
  "decisions",
  "monitors",
  "model-roles",
  "endpoints",
  "in-flight",
]);

const dropTheOldServers = (client: QueryClient): void => {
  client
    .resetQueries({
      predicate: (query) => OF_ONE_SERVER.has(query.queryKey[0]),
    })
    .catch(() => undefined);
};

export const statusOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: STATUS_KEY,
    queryFn: async ({ client }) => {
      const before = client.getQueryData<{ started: string }>(STATUS_KEY);
      const status = await api.getStatus();
      if (
        before !== undefined &&
        !sameInstant(before.started, status.started)
      ) {
        dropTheOldServers(client);
      }
      return status;
    },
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

// The lists that give numbers. Each keeps its last answer while another page
// is open, so a row of one can be on screen after another has been read again.
const LISTS = [["sessions"], ["calls", "recent"], ["tasks"]] as const;

// The other lists' answers from a server that began at another time are
// dropped, so that no row of theirs can be opened as the new server's.
const dropOtherServers = (
  client: QueryClient,
  own: readonly unknown[],
  since: string
): void => {
  for (const queryKey of LISTS) {
    if (queryKey.join("/") === own.join("/")) continue;
    const held = client.getQueryData<{ since: string }>(queryKey);
    if (held !== undefined && !sameInstant(held.since, since)) {
      client.resetQueries({ queryKey, exact: true }).catch(() => undefined);
    }
  }
};

// A list is where a number on screen is read from, so the latest list read
// says whose numbers the app holds: the first to answer, and any from a
// server that began at another time, which is one that started again.
const fromAList = <Answer extends { since: string }>(
  client: QueryClient,
  own: readonly unknown[],
  answer: Answer
): Answer => {
  const known = client.getQueryData<string>(NUMBERS_SINCE);
  if (known === undefined || !sameInstant(known, answer.since)) {
    client.setQueryData(NUMBERS_SINCE, answer.since);
  }
  if (known !== undefined && !sameInstant(known, answer.since)) {
    dropTheOldServers(client);
  }
  dropOtherServers(client, own, answer.since);
  return answer;
};

// What an answer for one number shares. It is dropped as its page is left,
// so a page arrived at never shows what an earlier visit read, which after a
// restart would be another's under the same number.
const numbered = { gcTime: 0 } as const;

// The server whose lists were on screen when each page for one number began
// reading, by the cache's own query, which goes when the page is left. A
// list read while the page waits can be another server's, so the page holds
// to what it began with, however its reads end.
const BEGAN_WITH = new WeakMap<object, { since: string | undefined }>();

const beganWith = (
  client: QueryClient,
  key: readonly unknown[]
): { since: string | undefined } => {
  const fresh = { since: client.getQueryData<string>(NUMBERS_SINCE) };
  const query = client.getQueryCache().find({ queryKey: key, exact: true });
  if (query === undefined) return fresh;
  const held = BEGAN_WITH.get(query);
  if (held !== undefined) return held;
  BEGAN_WITH.set(query, fresh);
  return fresh;
};

// An answer for one number is of the server that gave the number only if it
// began when that one did: the server of the lists on screen as the page
// opened, read before the request is made. An answer from a server that
// began at another time is another's under the same number, and `none` is
// given in its place. An address opened with no list read has nothing to
// compare with, and holds to the server it first finds.
const ofTheSameServer = async <Answer extends { since: string }>(
  client: QueryClient,
  key: readonly unknown[],
  request: () => Promise<Answer>,
  none: (since: string) => Answer
): Promise<Answer> => {
  const began = beganWith(client, key);
  const answer = await request();
  if (began.since === undefined) {
    began.since = answer.since;
    if (client.getQueryData<string>(NUMBERS_SINCE) === undefined) {
      client.setQueryData(NUMBERS_SINCE, answer.since);
    }
    return answer;
  }
  return sameInstant(began.since, answer.since) ? answer : none(began.since);
};

export const sessionsOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["sessions"] as const,
    queryFn: async ({ client, queryKey }) =>
      fromAList(client, queryKey, await api.getSessions()),
    ...POLLED,
  });

// Keyed by the session's number, so each session's page has its own answer.
export const sessionOptions = (api: SentinelUiApi, number: number) =>
  queryOptions({
    queryKey: ["sessions", number] as const,
    queryFn: ({ client, queryKey }) =>
      ofTheSameServer(
        client,
        queryKey,
        () => api.getSession(number),
        (since) => ({ since, session: null, samples: [], calls: [] })
      ),
    ...POLLED,
    ...numbered,
  });

// Keyed by the sample's number, as a session's page is by its session's.
export const sampleOptions = (api: SentinelUiApi, number: number) =>
  queryOptions({
    queryKey: ["samples", number] as const,
    queryFn: ({ client, queryKey }) =>
      ofTheSameServer(
        client,
        queryKey,
        () => api.getSample(number),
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
    queryFn: ({ client, queryKey }) =>
      ofTheSameServer(
        client,
        queryKey,
        () => api.getCall(number),
        (since) => ({
          since,
          call: null,
          steps: [],
          steps_begun: 0,
        })
      ),
    ...POLLED,
    ...numbered,
  });

export const endedCallsOptions = (api: SentinelUiApi) =>
  queryOptions({
    queryKey: ["calls", "recent"] as const,
    queryFn: async ({ client, queryKey }) =>
      fromAList(client, queryKey, await api.getEndedCalls()),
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
    queryFn: async ({ client, queryKey }) =>
      fromAList(client, queryKey, await api.getTasks()),
    ...POLLED,
  });

// Keyed by where the task was registered and its number. A server that
// starts again may give the number to another task, so an answer is held to
// the server that gave the number, as a session's is.
export const taskOptions = (
  api: SentinelUiApi,
  registered: TaskSource,
  number: number
) =>
  queryOptions({
    queryKey: ["tasks", registered, number] as const,
    queryFn: ({ client, queryKey }) =>
      ofTheSameServer(
        client,
        queryKey,
        () => api.getTask(registered, number),
        (since) => ({ since, task: null })
      ),
    ...read(registered),
    ...numbered,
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
    queryFn: async ({ client, queryKey }) => {
      const answer = await ofTheSameServer(
        client,
        queryKey,
        () => api.getTaskSample(registered, task, number),
        (since) => ({
          since,
          registered,
          task_number: task,
          task_found: false,
          task: null,
          sample: null,
        })
      );
      if (answer.sample !== null && answer.sample.sample_id !== sampleId) {
        throw new AnotherSampleError();
      }
      return answer;
    },
    ...read(registered),
    ...numbered,
  });
