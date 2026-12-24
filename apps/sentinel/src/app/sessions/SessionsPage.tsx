import { FC, useState } from "react";
import { useNavigate } from "react-router";

import type { SessionInfo } from "../../types/api-types";
import { CLIENTS } from "../list/choices";
import { Figure, ListPage, Name, Time, timeTip } from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { useSessions } from "../server/polled";
import { Choice } from "../shell/Choice";

import { EvalId, SessionName, sessionText } from "./RunName";
import { heldNote, isActive, sessionPath } from "./sessions";

const HINT =
  "The evals and agents this server has judged calls for since it started, the one that started latest first. A row opens the session's own page.";

const SHOWN = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
];

const started = (session: SessionInfo): number => Date.parse(session.started);

const active = (session: SessionInfo): number | null =>
  session.last_call === null ? null : Date.parse(session.last_call);

const COLUMNS: ListColumn<SessionInfo>[] = [
  {
    header: "Name",
    help: "An eval by the task it runs. An agent by 8 digits that tell it apart: of the name its caller sent, or of how its conversation opens.",
    kind: "text",
    value: sessionText,
    cell: (session) => (
      <Name>
        <SessionName session={session} />
      </Name>
    ),
    tip: (session) => sessionText(session) ?? undefined,
    width: 200,
    grow: 3,
  },
  {
    header: "Type",
    help: "eval: an eval running a task. agent: an agent no eval names.",
    kind: "text",
    value: (session) => session.kind,
    cell: (session) => session.kind,
    choices: CLIENTS,
    filled: true,
    width: 80,
  },
  {
    header: "Eval",
    help: "The eval's id",
    kind: "text",
    value: (session) => session.eval_id,
    cell: (session) => (
      <Name>
        <EvalId named={session} />
      </Name>
    ),
    tip: (session) => session.eval_id ?? undefined,
    width: 120,
    grow: 1,
  },
  {
    header: "Samples",
    help: "How many samples the eval's task has",
    kind: "number",
    value: (session) => session.samples,
    cell: (session) => <Figure value={session.samples} />,
    width: 95,
  },
  {
    header: "Calls",
    help: "Calls that ended",
    kind: "number",
    value: (session) => session.calls,
    cell: (session) => <Figure value={session.calls} />,
    width: 80,
  },
  {
    header: "Rejects",
    help: "Calls the sentinel rejected, or rejected a step of",
    kind: "number",
    value: (session) => session.rejected,
    cell: (session) => <Figure value={session.rejected} />,
    width: 90,
  },
  {
    header: "Terminates",
    help: "Calls the sentinel ended its sample or session at",
    kind: "number",
    value: (session) => session.terminated,
    cell: (session) => <Figure value={session.terminated} />,
    width: 110,
  },
  {
    header: "Errors",
    help: "Calls the sentinel failed to judge: it raised, ran out of time or was busy",
    kind: "number",
    value: (session) => session.errors,
    cell: (session) => <Figure value={session.errors} />,
    width: 80,
  },
  {
    header: "In progress",
    help: "For an eval, the samples it is running now. For an agent, its calls waiting for the model's reply now.",
    kind: "number",
    value: (session) => session.in_progress,
    cell: (session) => <Figure value={session.in_progress} />,
    width: 110,
  },
  {
    header: "Started",
    help: "When the eval registered its task, or the agent's first call ended",
    kind: "time",
    value: started,
    cell: (session) => <Time at={started(session)} />,
    tip: (session) => timeTip(started(session)),
    width: 130,
  },
  {
    header: "Last active",
    help: "When a call of it last ended",
    kind: "time",
    value: active,
    cell: (session) => <Time at={active(session)} />,
    tip: (session) => timeTip(active(session)),
    width: 130,
  },
];

const rowId = (session: SessionInfo): string => String(session.number);

const href = (session: SessionInfo): string =>
  `#${sessionPath(session.number)}`;

const everySession = (): boolean => true;

/** The Sessions page: the evals and agents the server has judged calls for. */
export const SessionsPage: FC = () => {
  const { data, failing } = useSessions();
  const navigate = useNavigate();
  const [shown, setShown] = useState("all");
  const open = (session: SessionInfo): void => {
    navigate(sessionPath(session.number));
  };
  return (
    <ListPage
      title="Sessions"
      hint={HINT}
      caption="Sessions, the one that started latest first"
      rows={data?.sessions}
      columns={COLUMNS}
      rowId={rowId}
      pick={shown === "active" ? isActive : everySession}
      picking={shown}
      nonePicked={
        shown === "active"
          ? "No session has anything in progress now."
          : undefined
      }
      control={
        <Choice
          label="Sessions shown"
          options={SHOWN}
          selected={shown}
          onChange={setShown}
          size="small"
        />
      }
      opens={{ href, open }}
      failing={failing}
      unread="The sessions could not be read."
      none="No eval has registered a task and no call has ended since the server started, so there is no session to list yet."
      what="sessions"
      note={data && heldNote(data.sessions.length, data.total)}
    />
  );
};
