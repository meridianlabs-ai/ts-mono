import type { QueryClient } from "@tanstack/react-query";

import type { SentinelUiApi } from "../../api/api";

/**
 * A request's answer is not this server's: either the answer showed that the
 * server started again, or the request was made before another answer did.
 */
export class AnotherServerError extends Error {
  constructor() {
    super("The server started again");
    this.name = "AnotherServerError";
  }
}

// What an answer says of when its server began. Answers of one kind give the
// same instant for as long as one server runs: `started` is the process's,
// `numbers` is when the server began numbering sessions, samples, calls and
// tasks, and each count is from when its own counting began.
type Kind =
  | "started"
  | "numbers"
  | "calls"
  | "decisions"
  | "monitors"
  | "model-roles"
  | "endpoints";

interface Serving {
  /** Which server this is among those the page has read: 1, then 2, and on. */
  visit: number;
  /** Everything read from this server, and nothing read from another. */
  client: QueryClient;
}

export interface Server {
  /** The API, with every answer checked against the server last read. */
  api: SentinelUiApi;
  serving: () => Serving;
  subscribe: (onChange: () => void) => () => void;
  /**
   * What the router should carry at a place in the browser's history so that
   * the place says which server it was opened on, given what it carries now.
   * Null where it says so already.
   */
  marked: (carried: unknown) => unknown;
  /**
   * Which server a place in the browser's history was opened on, read from
   * what the router carries there. Null where it doesn't say, as for an
   * address typed, pasted or reloaded, which is read from the server now.
   */
  openedOn: (carried: unknown) => number | null;
}

// Two answers give the same instant where they are written alike or read as
// the same time. One that doesn't read as a time says nothing either way, so
// it is no sign of another server.
const sameInstant = (one: string, other: string): boolean => {
  if (one === other) return true;
  const first = Date.parse(one);
  const second = Date.parse(other);
  return Number.isNaN(first) || Number.isNaN(second) || first === second;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/**
 * The one place that knows which server the page reads. The first answer
 * that says when its server began is believed. An answer of the same kind
 * that gives another instant is of a server that started again: everything
 * read so far is put aside with its query client, a new client begins, and
 * the answer itself is refused, as is every answer to a request made before.
 *
 * Each place in the browser's history is marked with the server it was
 * opened on, in what the router carries there, so that a numbered page of an
 * earlier server is known as one however it is come back to.
 */
export const createServer = (
  api: SentinelUiApi,
  newClient: () => QueryClient
): Server => {
  let serving: Serving = { visit: 1, client: newClient() };
  let began = new Map<Kind, string>();
  // This page load, which a mark made before a reload doesn't share: the
  // servers are counted from 1 again then.
  const load = `${Date.now()}-${Math.random()}`;
  const listeners = new Set<() => void>();

  const startedAgain = (kind: Kind, at: string): void => {
    began = new Map([[kind, at]]);
    serving = { visit: serving.visit + 1, client: newClient() };
    for (const listener of [...listeners]) listener();
  };

  const checked =
    <Args extends unknown[], Answer>(
      request: (...args: Args) => Promise<Answer>,
      kind?: Kind,
      at?: (answer: Answer) => string
    ) =>
    async (...args: Args): Promise<Answer> => {
      const asked = serving.visit;
      const answer = await request(...args);
      if (serving.visit !== asked) throw new AnotherServerError();
      if (kind === undefined || at === undefined) return answer;
      const known = began.get(kind);
      const said = at(answer);
      if (known === undefined) {
        began.set(kind, said);
      } else if (!sameInstant(known, said)) {
        startedAgain(kind, said);
        throw new AnotherServerError();
      }
      return answer;
    };

  const since = (answer: { since: string }): string => answer.since;

  const openedOn = (carried: unknown): number | null => {
    if (!isRecord(carried) || !isRecord(carried.opened)) return null;
    const { load: markedIn, visit } = carried.opened;
    return markedIn === load && typeof visit === "number" ? visit : null;
  };

  return {
    api: {
      getStatus: checked(
        () => api.getStatus(),
        "started",
        (status) => status.started
      ),
      getConfiguration: checked(
        () => api.getConfiguration(),
        "started",
        (configuration) => configuration.process.started
      ),
      getInFlight: checked(() => api.getInFlight()),
      getCalls: checked((window) => api.getCalls(window), "calls", since),
      getDecisions: checked(() => api.getDecisions(), "decisions", since),
      getSessions: checked(() => api.getSessions(), "numbers", since),
      getSession: checked((number) => api.getSession(number), "numbers", since),
      getSample: checked((number) => api.getSample(number), "numbers", since),
      getCall: checked((number) => api.getCall(number), "numbers", since),
      getEndedCalls: checked(() => api.getEndedCalls(), "numbers", since),
      getMonitors: checked(() => api.getMonitors(), "monitors", since),
      getModelRoles: checked(() => api.getModelRoles(), "model-roles", since),
      getEndpoints: checked(() => api.getEndpoints(), "endpoints", since),
      getTasks: checked(() => api.getTasks(), "numbers", since),
      getTask: checked(
        (registered, number) => api.getTask(registered, number),
        "numbers",
        since
      ),
      getTaskSample: checked(
        (registered, task, number) =>
          api.getTaskSample(registered, task, number),
        "numbers",
        since
      ),
    },
    serving: () => serving,
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
    marked: (carried) => {
      if (openedOn(carried) !== null) return null;
      return {
        ...(isRecord(carried) ? carried : {}),
        opened: { load, visit: serving.visit },
      };
    },
    openedOn,
  };
};
