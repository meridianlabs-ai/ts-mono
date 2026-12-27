import type {
  CallResponse,
  SampleResponse,
  SessionInfo,
  SessionResponse,
  TaskResponse,
} from "../../types/api-types";
import { sampleLabel, sessionLabel, sessionOfLabel } from "../sessions/RunName";
import { samplePath, sessionPath } from "../sessions/sessions";
import { HIDDEN_TASK } from "../tasks/tasks";

import { TABS } from "./tabs";

/** One part of the trail: what it is called, and where it leads. */
export interface Part {
  label: string;
  /** Where the part leads; none for the last, which is the page in view. */
  to?: string;
}

/** Where the page in view is: under which tab, and the trail to it. */
export interface Where {
  /** The tab's path; null for a page under no tab. */
  tab: string | null;
  /** The trail after "Sentinel", the page in view last. */
  parts: Part[];
}

type Tab = (typeof TABS)[number];

const SESSIONS: Tab = TABS[1];
const CALLS: Tab = TABS[2];
const TASKS: Tab = TABS[3];

const under = (tab: Tab, ...parts: Part[]): Where => ({
  tab: tab.path,
  parts: [{ label: tab.label, to: tab.path }, ...parts],
});

/** A tab's own page: the tab is the page in view. */
export const tabWhere = (path: string): Where => {
  const tab = TABS.find((candidate) => candidate.path === path);
  return tab
    ? { tab: tab.path, parts: [{ label: tab.label }] }
    : { tab: null, parts: [] };
};

/** One session's page, by its name once the server has answered. */
export const sessionWhere = (data: SessionResponse | undefined): Where =>
  under(SESSIONS, {
    label: data?.session ? sessionLabel(data.session) : "Session",
  });

/** One sample's page, under its session where the server still holds it. */
export const sampleWhere = (data: SampleResponse | undefined): Where =>
  under(
    SESSIONS,
    ...(data?.session
      ? [
          {
            label: sessionLabel(data.session),
            to: sessionPath(data.session.number),
          },
        ]
      : []),
    { label: data?.sample ? sampleLabel(data.sample) : "Sample" }
  );

/** The list a call's page was opened from, where it was one of these. */
export type From = "calls";

/** What a list's row passes on as it opens a call's page. */
export const arrivedFrom = (from: From): { state: { from: From } } => ({
  state: { from },
});

/**
 * Reads how a call's page was arrived at from what the router carried there.
 * Null for an address opened afresh, which carries nothing.
 */
export const fromOf = (state: unknown): From | null =>
  typeof state === "object" &&
  state !== null &&
  "from" in state &&
  state.from === "calls"
    ? state.from
    : null;

/**
 * One call's page. Opened from the Calls list, it is under that list.
 * Otherwise it is under its session, and its sample for an eval's, where the
 * server still holds the session; and under Calls where it doesn't, or the
 * call is nobody's. The server keeps a call's session number after it lets
 * the session go, so `held` (the sessions it lists, once read) says which; it is null
 * where that list couldn't be read, and the session is then not linked.
 */
export const callWhere = (
  data: CallResponse | undefined,
  from: From | null,
  held: readonly SessionInfo[] | null | undefined
): Where => {
  const call = data?.call ?? null;
  const last: Part = { label: "Call" };
  const session = call?.session_number ?? null;
  if (
    from === "calls" ||
    call === null ||
    session === null ||
    held === null ||
    held?.some((one) => one.number === session) === false
  ) {
    return under(CALLS, last);
  }
  return under(
    SESSIONS,
    { label: sessionOfLabel(call), to: sessionPath(session) },
    ...(call.sample_number === null
      ? []
      : [{ label: sampleLabel(call), to: samplePath(call.sample_number) }]),
    last
  );
};

/** One task's page, by its name once the server has answered. */
export const taskWhere = (data: TaskResponse | undefined): Where =>
  under(TASKS, {
    label: data?.task ? (data.task.task ?? HIDDEN_TASK) : "Task",
  });

/** A page whose address holds no number the server could have given. */
export const nowhere = (at: "session" | "sample" | "call" | "task"): Where =>
  at === "call"
    ? under(CALLS, { label: "Call" })
    : at === "task"
      ? under(TASKS, { label: "Task" })
      : under(SESSIONS, { label: at === "session" ? "Session" : "Sample" });
