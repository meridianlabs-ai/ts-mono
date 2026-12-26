import { FC } from "react";

import type { EndedCall, SessionInfo } from "../../types/api-types";
import { NotShown } from "../list/ListPage";
import { formatCount } from "../overview/calls";
import { Breakable, Missing } from "../overview/OverviewTable";

import styles from "./RunName.module.css";

/** What the server sends to say whose a call is: a sample's or an agent's session's. */
export type Named = Pick<
  EndedCall,
  "named_by" | "session" | "eval_id" | "task" | "sample_id" | "epoch"
>;

/** Why the server left out a task name or an id an eval sent. */
export const unnamedWhy = (what: "task" | "id"): string =>
  `The server doesn't show this ${what === "task" ? "task name" : "id"}: it is too long, or has characters the server doesn't accept.`;

/** Said in place of a task name or an id the server left out. */
export const Unnamed: FC<{ what: "task" | "id" }> = ({ what }) => (
  <NotShown what={what} why={unnamedWhy(what)} />
);

const Dot: FC = () => <span className={styles.dot}> · </span>;

// An agent's session as the pages name it: "opening:997d1260", "session:4be19c02".
const sessionName = (named: Pick<Named, "named_by" | "session">): string =>
  `${named.named_by === "opening" ? "opening" : "session"}:${named.session ?? ""}`;

/**
 * Whose a row is, as text: what `RunName` shows, to sort and filter by.
 * Null where the server could not tell.
 */
export const runText = (named: Named): string | null => {
  if (named.named_by === null) return null;
  if (named.named_by !== "eval") return sessionName(named);
  return [
    named.task ?? "task not shown",
    named.sample_id ?? "id not shown",
    ...(named.epoch === null ? [] : [`epoch ${formatCount(named.epoch)}`]),
  ].join(" · ");
};

/** `eval` for a sample, `agent` for a session, nothing where neither is known. */
export const client = (named: Named): string | null =>
  named.named_by === null ? null : named.named_by === "eval" ? "eval" : "agent";

/**
 * Whose a row is. A sample: "weather_report · 4 · epoch 1", each part said to
 * be not shown where the server left it out. A session: "opening:997d1260".
 * A dash where the server could not tell.
 */
export const RunName: FC<{ named: Named }> = ({ named }) => {
  if (named.named_by === null) return <Missing />;
  if (named.named_by !== "eval") return sessionName(named);
  return (
    <>
      <SessionOf named={named} />
      <Dot />
      <SampleOf named={named} />
    </>
  );
};

/**
 * The session a call is of, by the call alone: an eval's task, said to be
 * not shown where the server left it out, or "opening:997d1260" for an
 * agent's. A dash where the server could not tell.
 */
export const SessionOf: FC<{ named: Named }> = ({ named }) => {
  if (named.named_by === null) return <Missing />;
  if (named.named_by !== "eval") return sessionName(named);
  return named.task === null ? (
    <Unnamed what="task" />
  ) : (
    <Breakable text={named.task} />
  );
};

/** A call's sample within its session: "4 · epoch 1", the id said to be not shown where the server left it out. */
export const SampleOf: FC<{ named: Named }> = ({ named }) => (
  <>
    {named.sample_id === null ? (
      <Unnamed what="id" />
    ) : (
      <Breakable text={named.sample_id} />
    )}
    {named.epoch !== null && (
      <>
        <Dot />
        epoch {formatCount(named.epoch)}
      </>
    )}
  </>
);

/** The id of a sample's eval: a dash for a session, and said to be not shown where the server left it out. */
export const EvalId: FC<{ named: Pick<Named, "named_by" | "eval_id"> }> = ({
  named,
}) =>
  named.eval_id !== null ? (
    named.eval_id
  ) : named.named_by === "eval" ? (
    <Unnamed what="id" />
  ) : (
    <Missing />
  );

/**
 * A session's name, as text: its task for an eval's, "opening:997d1260" for
 * an agent's. Null where the eval's task is not shown.
 */
export const sessionText = (session: SessionInfo): string | null =>
  session.kind === "eval" ? session.task : sessionName(session);

/** A session's name: its task, said to be not shown where the server left it out. */
export const SessionName: FC<{ session: SessionInfo }> = ({ session }) =>
  session.kind !== "eval" ? (
    sessionName(session)
  ) : session.task === null ? (
    <Unnamed what="task" />
  ) : (
    <Breakable text={session.task} />
  );

const HIDDEN_TASK = "task not shown";

/** A session's name for the trail: its task, or that the task is not shown. */
export const sessionLabel = (session: SessionInfo): string =>
  sessionText(session) ?? HIDDEN_TASK;

/** The name, for the trail, of the session a call is of, by the call alone. */
export const sessionOfLabel = (named: Named): string =>
  named.named_by === "eval"
    ? (named.task ?? HIDDEN_TASK)
    : named.named_by === null
      ? "Session"
      : sessionName(named);

/** A sample's name for the trail and its page: "Sample 4". */
export const sampleLabel = (sample: { sample_id: string | null }): string =>
  sample.sample_id === null ? "Sample" : `Sample ${sample.sample_id}`;
