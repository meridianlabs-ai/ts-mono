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
   * Which server the page at one place in the browser's history was opened
   * on: the one serving as it is first asked, and that one from then on.
   */
  openedOn: (historyKey: string) => number;
}

const sameInstant = (one: string, other: string): boolean =>
  Date.parse(one) === Date.parse(other);

/**
 * The one place that knows which server the page reads. The first answer
 * that says when its server began is believed. An answer of the same kind
 * that gives another instant is of a server that started again: everything
 * read so far is put aside with its query client, a new client begins, and
 * the answer itself is refused, as is every answer to a request made before.
 */
export const createServer = (
  api: SentinelUiApi,
  newClient: () => QueryClient
): Server => {
  let serving: Serving = { visit: 1, client: newClient() };
  let began = new Map<Kind, string>();
  const opened = new Map<string, number>();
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
    openedOn: (historyKey) => {
      const known = opened.get(historyKey);
      if (known !== undefined) return known;
      opened.set(historyKey, serving.visit);
      return serving.visit;
    },
  };
};
