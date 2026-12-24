import { FC } from "react";
import { useNavigate, useParams } from "react-router";

import type {
  SeenSample,
  SessionInfo,
  SessionResponse,
} from "../../types/api-types";
import { callColumns, callId, useOpenCall } from "../calls/columns";
import { STATES } from "../list/choices";
import { Back, Code, Detail, Fact, Instead, NotHeld } from "../list/Detail";
import {
  Figure,
  ListPage,
  Name,
  NotShown,
  Time,
  timeTip,
} from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { formatCount } from "../overview/calls";
import marks from "../overview/Marks.module.css";
import { useSession } from "../server/polled";

import { countColumns } from "./counts";
import { EvalId, SessionName, UNNAMED } from "./RunName";
import {
  judgingTotal,
  ofSessionNote,
  pageNumber,
  samplePath,
  sampleRuns,
} from "./sessions";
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
    header: "Epoch",
    kind: "number",
    value: (sample) => sample.epoch,
    cell: (sample) => <Figure value={sample.epoch} />,
    width: 80,
  },
  {
    header: "Attempt",
    help: "The number of the latest attempt at the sample",
    kind: "number",
    value: (sample) => sample.attempt,
    cell: (sample) => <Figure value={sample.attempt} />,
    width: 90,
  },
  ...countColumns<SeenSample>({
    calls: "Calls that ended, every attempt at the sample counted together",
    terminates: "Calls the sentinel ended the sample at",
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
    help: "When the first of the sample's calls ended",
    kind: "time",
    value: first,
    cell: (sample) => <Time at={first(sample)} />,
    tip: (sample) => timeTip(first(sample)),
    width: 130,
  },
  {
    header: "Last call",
    help: "When a call of the sample last ended",
    kind: "time",
    value: last,
    cell: (sample) => <Time at={last(sample)} />,
    tip: (sample) => timeTip(last(sample)),
    width: 130,
  },
  {
    header: "State",
    help: "open; terminated while the latest call to end was ended by the sentinel; finished once the eval ended the sample",
    kind: "text",
    value: (sample) => sample.state,
    choices: STATES,
    filled: true,
    cell: (sample) => <State sample={sample} />,
    width: 100,
  },
];

const CALL_COLUMNS = callColumns("plain");

const sampleId = (sample: SeenSample): string => String(sample.number);

const sampleHref = (sample: SeenSample): string =>
  `#${samplePath(sample.number)}`;

const BACK = <Back to="/sessions">Sessions</Back>;

const Gone: FC = () => (
  <NotHeld title="Session" back={BACK} what="session" whats="sessions" />
);

// What the session is, and what its calls came to.
const Facts: FC<{ session: SessionInfo }> = ({ session }) => (
  <>
    <Fact label="Type">{session.kind}</Fact>
    {session.kind === "eval" && (
      <Fact label="Eval">
        <Code>
          <EvalId named={session} />
        </Code>
      </Fact>
    )}
    {session.kind === "eval" && (
      <Fact label="Sample runs">{sampleRuns(session)}</Fact>
    )}
    <Fact label="Calls">{formatCount(session.calls)}</Fact>
    <Fact label="Rejects">{formatCount(session.rejected)}</Fact>
    <Fact label="Terminates">{formatCount(session.terminated)}</Fact>
    <Fact label="Errors">{formatCount(session.errors)}</Fact>
    <Fact label="In progress">{formatCount(session.in_progress)}</Fact>
    <Fact label="Started">
      <Time at={Date.parse(session.started)} />
    </Fact>
    <Fact label="Last active">
      <Time
        at={session.last_call === null ? null : Date.parse(session.last_call)}
      />
    </Fact>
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
      title="Samples of the session"
      hint="The samples of this eval that have had a call end, the one that started latest first. A row opens the sample's own page."
      caption="Samples of the session, the one that started latest first"
      rows={data.samples}
      columns={SAMPLE_COLUMNS}
      rowId={sampleId}
      opens={{ href: sampleHref, open }}
      failing={failing}
      unread="The samples could not be read."
      none={
        session.samples_seen === 0
          ? "No call of this eval has ended yet, so there is no sample to list."
          : "The server no longer holds any of this session's samples. It keeps the latest samples of all sessions together."
      }
      what="samples"
      note={ofSessionNote(
        data.samples.length,
        session.samples_seen,
        "sample",
        !session.recounted
      )}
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
      title="Calls of the session"
      hint="The calls of this agent that ended, newest first. A row opens the call's own page."
      caption="Calls of the session, newest first"
      className={marks.marks}
      rows={data.calls}
      columns={CALL_COLUMNS}
      rowId={callId}
      opens={opens}
      failing={failing}
      unread="The calls could not be read."
      none="The server no longer holds any of this session's calls. It keeps the latest calls of all sessions together."
      what="calls"
      note={ofSessionNote(data.calls.length, session.calls, "call")}
    />
  );
};

const Held: FC<{ number: number }> = ({ number }) => {
  const { data, failing } = useSession(number);
  if (data === undefined) {
    return failing ? (
      <Instead title="Session" back={BACK}>
        <p>The session could not be read.</p>
      </Instead>
    ) : (
      <Instead title="Session" back={BACK} busy>
        <p>Loading…</p>
      </Instead>
    );
  }
  const session = data.session;
  if (session === null) return <Gone />;
  return (
    <Detail
      back={BACK}
      name={<SessionName session={session} />}
      facts={<Facts session={session} />}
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
 * One session's page: what it is and what its calls came to, over its
 * samples for an eval, or its calls for an agent. A number the server holds
 * no session for, or an address that is no number, says the session is not
 * held any more.
 */
export const SessionPage: FC = () => {
  const number = pageNumber(useParams().id);
  // Keyed, so one session's rows, sort and filters are never shown as another's.
  return number === null ? <Gone /> : <Held key={number} number={number} />;
};
