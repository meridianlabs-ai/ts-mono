import { FC } from "react";
import { useNavigate } from "react-router";

import type { SessionInfo } from "../../types/api-types";
import { ACTIVITY, CLIENTS } from "../list/choices";
import { Figure, ListPage, Name, Time, timeTip } from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { useSessions } from "../server/polled";

import { countColumns } from "./counts";
import { EvalId, SessionName, sessionText } from "./RunName";
import { activity, heldTally, sessionPath } from "./sessions";
import { Activity } from "./State";

const HINT =
  "Evals and agents that have made calls since the server started, and evals that have registered a task. Click a row to open the session.";

const started = (session: SessionInfo): number => Date.parse(session.started);

const active = (session: SessionInfo): number | null =>
  session.last_call === null ? null : Date.parse(session.last_call);

const COLUMNS: ListColumn<SessionInfo>[] = [
  {
    header: "Name",
    help: 'The page names an eval\'s session by its task and an agent\'s session by a short id: "session:" where the agent\'s caller named the session, "opening:" where the server tells it apart by how its conversation opens.',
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
    header: "State",
    help: "active: a sample is in progress or a call is waiting for the model. idle: no sample is in progress and no call is waiting for the model.",
    kind: "text",
    value: activity,
    cell: (session) => <Activity session={session} />,
    choices: ACTIVITY,
    filled: true,
    width: 90,
  },
  {
    header: "Type",
    help: "eval: an eval running a task. agent: an agent that is not part of an eval.",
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
  ...countColumns<SessionInfo>({
    calls: "Calls that ended",
    terminates:
      "Calls where the sentinel ended the sample or session, later calls the sentinel refused because that sample or session had already ended, and calls still open when the eval ended the sample",
  }),
  {
    header: "In progress",
    help: "For an eval, the samples running now. For an agent, or an eval running a task from the tasks folder, the calls waiting for a model reply now.",
    kind: "number",
    value: (session) => session.in_progress,
    cell: (session) => <Figure value={session.in_progress} />,
    width: 110,
  },
  {
    header: "Started",
    help: "When the eval registered its task. For an agent, or an eval running a task from the tasks folder, when its first call finished.",
    kind: "time",
    value: started,
    cell: (session) => <Time at={started(session)} />,
    tip: (session) => timeTip(started(session)),
    width: 130,
  },
  {
    header: "Last call",
    help: "When its latest call finished",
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

/** The Sessions page: the evals and agents the server has judged calls for. */
export const SessionsPage: FC = () => {
  const { data, failing } = useSessions();
  const navigate = useNavigate();
  const open = (session: SessionInfo): void => {
    navigate(sessionPath(session.number));
  };
  return (
    <ListPage
      id="sessions"
      title="Sessions"
      hint={HINT}
      caption="Sessions"
      order="most recently started first"
      rows={data?.sessions}
      columns={COLUMNS}
      rowId={rowId}
      opens={{ href, open }}
      failing={failing}
      unread="Couldn't load the sessions."
      none="No sessions yet. A session appears when an eval registers a task, or when the first call of an agent or of an eval running a task from the tasks folder finishes."
      what="sessions"
      one="session"
      tally={data && heldTally(data.sessions.length, data.total)}
    />
  );
};
