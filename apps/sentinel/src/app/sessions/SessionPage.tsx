import { FC } from "react";
import { useNavigate, useParams } from "react-router";

import type {
  SeenSample,
  SessionInfo,
  SessionResponse,
} from "../../types/api-types";
import { callColumns, callId, useOpenCall } from "../calls/columns";
import { STATES } from "../list/choices";
import {
  Code,
  CountFigure,
  Detail,
  Instead,
  MarkedFigure,
  NotHeld,
  When,
} from "../list/Detail";
import {
  Figure,
  ListPage,
  Name,
  NotShown,
  Time,
  timeTip,
} from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { latestOfOwn } from "../list/tally";
import marks from "../overview/Marks.module.css";
import { useSession } from "../server/polled";

import { countColumns } from "./counts";
import { EvalId, SessionName, sessionText, UNNAMED } from "./RunName";
import { judgingTotal, pageNumber, samplePath, samplesTally } from "./sessions";
import { State } from "./State";

const first = (sample: SeenSample): number => Date.parse(sample.first_call);
const last = (sample: SeenSample): number => Date.parse(sample.last_call);

const SAMPLE_COLUMNS: ListColumn<SeenSample>[] = [
  {
    header: "Sample",
    help: "The sample's id",
    kind: "text",
    value: (sample) => sample.sample_id,
    cell: (sample) =>
      sample.sample_id === null ? (
        <NotShown what="id" why={UNNAMED} />
      ) : (
        <Name>{sample.sample_id}</Name>
      ),
    tip: (sample) => sample.sample_id ?? undefined,
    width: 160,
    grow: 3,
  },
  {
    header: "State",
    help: "open: the eval is still running the sample. terminated: the sentinel ended the sample. finished: the eval ended the sample.",
    kind: "text",
    value: (sample) => sample.state,
    choices: STATES,
    filled: true,
    cell: (sample) => <State sample={sample} />,
    width: 100,
  },
  {
    header: "Epoch",
    kind: "number",
    value: (sample) => sample.epoch,
    cell: (sample) => <Figure value={sample.epoch} />,
    width: 80,
  },
  {
    header: "Attempt",
    help: "The latest attempt at the sample",
    kind: "number",
    value: (sample) => sample.attempt,
    cell: (sample) => <Figure value={sample.attempt} />,
    width: 90,
  },
  ...countColumns<SeenSample>({
    calls: "Finished calls, across every attempt at the sample",
    terminates: "Calls where the sentinel ended the sample",
  }),
  {
    header: "Judging time",
    help: "How long the sentinel spent judging the sample's calls, added up",
    kind: "duration",
    value: (sample) => sample.judging_time,
    cell: (sample) => <span>{judgingTotal(sample.judging_time)}</span>,
    width: 110,
  },
  {
    header: "Started",
    help: "When the sample's first call finished",
    kind: "time",
    value: first,
    cell: (sample) => <Time at={first(sample)} />,
    tip: (sample) => timeTip(first(sample)),
    width: 130,
  },
  {
    header: "Last call",
    help: "When the sample's latest call finished",
    kind: "time",
    value: last,
    cell: (sample) => <Time at={last(sample)} />,
    tip: (sample) => timeTip(last(sample)),
    width: 130,
  },
];

const CALL_COLUMNS = callColumns("plain");

const sampleId = (sample: SeenSample): string => String(sample.number);

const sampleHref = (sample: SeenSample): string =>
  `#${samplePath(sample.number)}`;

const Gone: FC = () => (
  <NotHeld title="Session" what="session" whats="sessions" />
);

// What the session's calls came to, at the right of its name.
export const CallFigures: FC<{
  of: Pick<SessionInfo, "calls" | "rejected" | "terminated" | "errors">;
}> = ({ of }) => (
  <>
    <CountFigure label="Calls" value={of.calls} />
    <MarkedFigure label="Rejects" series="reject" value={of.rejected} />
    <MarkedFigure label="Terminates" series="terminate" value={of.terminated} />
    <MarkedFigure label="Errors" series="errors" value={of.errors} />
  </>
);

const Samples: FC<{
  session: SessionInfo;
  data: SessionResponse;
  failing: boolean;
}> = ({ session, data, failing }) => {
  const navigate = useNavigate();
  const open = (sample: SeenSample): void => {
    navigate(samplePath(sample.number));
  };
  return (
    <ListPage
      id={`session/${session.number}/samples`}
      title="Samples of the session"
      hint="This eval's samples with at least one finished call, most recently started first. Click a row to open the sample."
      caption="Samples, most recently started first"
      rows={data.samples}
      columns={SAMPLE_COLUMNS}
      rowId={sampleId}
      opens={{ href: sampleHref, open }}
      failing={failing}
      unread="The samples could not be read."
      none={
        session.samples_seen === 0
          ? "None of this eval's calls have finished yet, so there are no samples to list."
          : "This session's samples are no longer available. Only the most recent samples are listed."
      }
      what="samples"
      one="sample"
      tally={samplesTally(data.samples.length, session)}
    />
  );
};

const Calls: FC<{
  session: SessionInfo;
  data: SessionResponse;
  failing: boolean;
}> = ({ session, data, failing }) => {
  const opens = useOpenCall(true);
  return (
    <ListPage
      id={`session/${session.number}/calls`}
      title="Calls of the session"
      hint="This agent's finished calls, newest first. Click a row to open the call."
      caption="Calls, newest first"
      className={marks.marks}
      rows={data.calls}
      columns={CALL_COLUMNS}
      rowId={callId}
      opens={opens}
      failing={failing}
      unread="The calls could not be read."
      none={
        session.calls === 0
          ? "None of this agent's calls have finished yet."
          : "This session's calls are no longer available. Only the most recent calls are listed."
      }
      what="calls"
      one="call"
      tally={latestOfOwn(data.calls.length, session.calls, "session", "call")}
    />
  );
};

const Held: FC<{ number: number }> = ({ number }) => {
  const { data, failing } = useSession(number);
  if (data === undefined) {
    return failing ? (
      <Instead title="Session">
        <p>The session could not be read.</p>
      </Instead>
    ) : (
      <Instead title="Session" busy>
        <p>Loading…</p>
      </Instead>
    );
  }
  const session = data.session;
  if (session === null) return <Gone />;
  return (
    <Detail
      name={<SessionName session={session} />}
      tip={sessionText(session) ?? undefined}
      kind={session.kind === "eval" ? "Eval session" : "Agent session"}
      id={
        session.kind === "eval" ? (
          <Code>
            <EvalId named={session} />
          </Code>
        ) : undefined
      }
      about={[
        <When key="started" label="started" at={session.started} />,
        ...(session.last_call === null
          ? []
          : [<When key="active" label="last active" at={session.last_call} />]),
      ]}
      figures={<CallFigures of={session} />}
    >
      {session.kind === "eval" ? (
        <Samples session={session} data={data} failing={failing} />
      ) : (
        <Calls session={session} data={data} failing={failing} />
      )}
    </Detail>
  );
};

/**
 * One session's page: its name, what it is and what its calls came to, over
 * its samples for an eval, or its calls for an agent. A number the server
 * holds no session for, or an address that is no number, says the session
 * is no longer available.
 */
export const SessionPage: FC = () => {
  const number = pageNumber(useParams().id);
  // Keyed, so one session's rows, sort and filters are never shown as another's.
  return number === null ? <Gone /> : <Held key={number} number={number} />;
};
