import clsx from "clsx";
import { FC, ReactNode } from "react";
import { Link, useParams } from "react-router";

import type {
  SeenSample,
  SessionInfo,
  SessionResponse,
} from "../../types/api-types";
import { callColumns, callId } from "../calls/columns";
import { STATES } from "../list/choices";
import {
  Figure,
  ListPage,
  Name,
  NotShown,
  Time,
  timeTip,
} from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { clock, formatCount, shortDay } from "../overview/calls";
import marks from "../overview/Marks.module.css";
import { useSession } from "../server/polled";

import { EvalId, SessionName } from "./RunName";
import styles from "./SessionPage.module.css";
import { judgingTotal, ofSessionNote, sessionNumber } from "./sessions";
import state from "./State.module.css";

const UNNAMED = "What the eval sent doesn't look like what it should be";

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
  {
    header: "Calls",
    help: "Calls that ended, every attempt at the sample counted together",
    kind: "number",
    value: (sample) => sample.calls,
    cell: (sample) => <Figure value={sample.calls} />,
    width: 80,
  },
  {
    header: "Rejects",
    help: "Calls the sentinel rejected, or rejected a step of",
    kind: "number",
    value: (sample) => sample.rejected,
    cell: (sample) => <Figure value={sample.rejected} />,
    width: 90,
  },
  {
    header: "Terminates",
    help: "Calls the sentinel ended the sample at",
    kind: "number",
    value: (sample) => sample.terminated,
    cell: (sample) => <Figure value={sample.terminated} />,
    width: 110,
  },
  {
    header: "Errors",
    help: "Calls the sentinel failed to judge: it raised, ran out of time or was busy",
    kind: "number",
    value: (sample) => sample.errors,
    cell: (sample) => <Figure value={sample.errors} />,
    width: 80,
  },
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
    cell: (sample) => (
      <span
        className={clsx(
          sample.state === "terminated" && state.terminated,
          sample.state === "finished" && state.finished
        )}
      >
        {sample.state}
      </span>
    ),
    width: 100,
  },
];

const CALL_COLUMNS = callColumns(false);

const sampleId = (sample: SeenSample): string => String(sample.number);

const Back: FC = () => (
  <Link to="/sessions" className={styles.back}>
    ← Sessions
  </Link>
);

// Said in place of a session's page, under the way back.
const Instead: FC<{ busy?: boolean; children: ReactNode }> = ({
  busy,
  children,
}) => (
  <section className={styles.page} aria-label="Session" aria-busy={busy}>
    <div className={styles.header}>
      <Back />
    </div>
    <div className={styles.instead}>{children}</div>
  </section>
);

const NotHeld: FC = () => (
  <Instead>
    <h1 className={styles.gone}>This session is not held any more</h1>
    <p>
      The server keeps the latest sessions since it started. This one has made
      way for newer ones, or the server has restarted since.
    </p>
  </Instead>
);

const Fact: FC<{ label: string; children: ReactNode }> = ({
  label,
  children,
}) => (
  <div className={styles.fact}>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

const when = (at: string | null): string => {
  if (at === null) return "–";
  const time = Date.parse(at);
  return `${shortDay(time)} ${clock(time, true)}`;
};

// The session's name, what it is, and what its calls came to.
const Header: FC<{ session: SessionInfo }> = ({ session }) => (
  <div className={styles.header}>
    <Back />
    <h1 className={styles.name}>
      <SessionName session={session} />
    </h1>
    <dl className={styles.facts}>
      <Fact label="Type">{session.kind}</Fact>
      {session.kind === "eval" && (
        <Fact label="Eval">
          <span className={styles.mono}>
            <EvalId named={session} />
          </span>
        </Fact>
      )}
      {session.kind === "eval" && (
        <Fact label="Samples">
          {session.samples === null
            ? formatCount(session.samples_seen)
            : `${formatCount(session.samples_seen)} of ${formatCount(session.samples)}`}
        </Fact>
      )}
      <Fact label="Calls">{formatCount(session.calls)}</Fact>
      <Fact label="Rejects">{formatCount(session.rejected)}</Fact>
      <Fact label="Terminates">{formatCount(session.terminated)}</Fact>
      <Fact label="Errors">{formatCount(session.errors)}</Fact>
      {session.in_progress !== null && (
        <Fact label="In progress">{formatCount(session.in_progress)}</Fact>
      )}
      <Fact label="Started">{when(session.started)}</Fact>
      <Fact label="Last active">{when(session.last_call)}</Fact>
    </dl>
  </div>
);

const Rows: FC<{
  session: SessionInfo;
  data: SessionResponse;
  failing: boolean;
}> = ({ session, data, failing }) =>
  session.kind === "eval" ? (
    <ListPage
      title="Samples of the session"
      hint="The samples of this eval that have had a call end, the one that started latest first."
      caption="Samples of the session, the one that started latest first"
      rows={data.samples}
      columns={SAMPLE_COLUMNS}
      rowId={sampleId}
      failing={failing}
      unread="The samples could not be read."
      none={
        session.samples_seen === 0
          ? "No call of this eval has ended yet, so there is no sample to list."
          : "The server no longer holds any of this session's samples. It keeps the latest samples of all sessions together."
      }
      what="samples"
      note={ofSessionNote(data.samples.length, session.samples_seen, "sample")}
    />
  ) : (
    <ListPage
      title="Calls of the session"
      hint="The calls of this agent that ended, newest first."
      caption="Calls of the session, newest first"
      className={marks.marks}
      rows={data.calls}
      columns={CALL_COLUMNS}
      rowId={callId}
      failing={failing}
      unread="The calls could not be read."
      none="The server no longer holds any of this session's calls. It keeps the latest calls of all sessions together."
      what="calls"
      note={ofSessionNote(data.calls.length, session.calls, "call")}
    />
  );

const Held: FC<{ number: number }> = ({ number }) => {
  const { data, failing } = useSession(number);
  if (data === undefined) {
    return failing ? (
      <Instead>
        <p>The session could not be read.</p>
      </Instead>
    ) : (
      <Instead busy>
        <p>Loading…</p>
      </Instead>
    );
  }
  if (data.session === null) return <NotHeld />;
  return (
    <div className={styles.page}>
      <Header session={data.session} />
      <div className={styles.rows}>
        <Rows session={data.session} data={data} failing={failing} />
      </div>
    </div>
  );
};

/**
 * One session's page: what it is and what its calls came to, over its
 * samples for an eval, or its calls for an agent. A number the server holds
 * no session for, or an address that is no number, says the session is not
 * held any more.
 */
export const SessionPage: FC = () => {
  const number = sessionNumber(useParams().id);
  // Keyed, so one session's rows, sort and filters are never shown as another's.
  return number === null ? <NotHeld /> : <Held key={number} number={number} />;
};
