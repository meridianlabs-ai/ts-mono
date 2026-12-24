import { FC } from "react";
import { useParams } from "react-router";

import type {
  SampleResponse,
  SeenSample,
  SessionInfo,
} from "../../types/api-types";
import { callColumns, callId, useOpenCall } from "../calls/columns";
import { Back, Code, Detail, Fact, Instead, NotHeld } from "../list/Detail";
import { ListPage, NotShown, Time } from "../list/ListPage";
import { formatCount } from "../overview/calls";
import marks from "../overview/Marks.module.css";
import { useSample } from "../server/polled";

import { SessionName, UNNAMED } from "./RunName";
import {
  judgingTotal,
  ofSampleNote,
  pageNumber,
  sessionPath,
} from "./sessions";
import { State } from "./State";

// Every call listed is the sample's, so the list doesn't say whose each is.
const COLUMNS = callColumns("left out");

const SESSIONS = <Back to="/sessions">Sessions</Back>;

// Back to the eval's session, where the server still holds it.
const back = (session: SessionInfo | null) =>
  session === null ? (
    SESSIONS
  ) : (
    <Back to={sessionPath(session.number)}>
      <SessionName session={session} />
    </Back>
  );

const Gone: FC = () => (
  <NotHeld title="Sample" back={SESSIONS} what="sample" whats="samples" />
);

const SampleId: FC<{ sample: SeenSample }> = ({ sample }) =>
  sample.sample_id === null ? (
    <NotShown what="id" why={UNNAMED} />
  ) : (
    sample.sample_id
  );

// What the sample is, and what its calls came to.
const Facts: FC<{ sample: SeenSample }> = ({ sample }) => (
  <>
    <Fact label="Epoch">{formatCount(sample.epoch)}</Fact>
    <Fact label="Attempt">{formatCount(sample.attempt)}</Fact>
    <Fact label="State">
      <State sample={sample} />
    </Fact>
    <Fact label="Calls">{formatCount(sample.calls)}</Fact>
    <Fact label="Rejects">{formatCount(sample.rejected)}</Fact>
    <Fact label="Terminates">{formatCount(sample.terminated)}</Fact>
    <Fact label="Errors">{formatCount(sample.errors)}</Fact>
    <Fact label="Judging time">{judgingTotal(sample.judging_time)}</Fact>
    <Fact label="Started">
      <Time at={Date.parse(sample.first_call)} />
    </Fact>
    <Fact label="Last call">
      <Time at={Date.parse(sample.last_call)} />
    </Fact>
  </>
);

const Calls: FC<{
  sample: SeenSample;
  data: SampleResponse;
  failing: boolean;
}> = ({ sample, data, failing }) => {
  const opens = useOpenCall(true);
  return (
    <ListPage
      title="Calls of the sample"
      hint="The calls of this sample that ended, every attempt at it together, newest first. A row opens the call's own page."
      caption="Calls of the sample, newest first"
      className={marks.marks}
      rows={data.calls}
      columns={COLUMNS}
      rowId={callId}
      opens={opens}
      failing={failing}
      unread="The calls could not be read."
      none="The server no longer holds any of this sample's calls. It keeps the latest calls of all sessions together."
      what="calls"
      note={ofSampleNote(data.calls.length, sample.calls)}
    />
  );
};

const Held: FC<{ number: number }> = ({ number }) => {
  const { data, failing } = useSample(number);
  if (data === undefined) {
    return failing ? (
      <Instead title="Sample" back={SESSIONS}>
        <p>The sample could not be read.</p>
      </Instead>
    ) : (
      <Instead title="Sample" back={SESSIONS} busy>
        <p>Loading…</p>
      </Instead>
    );
  }
  const sample = data.sample;
  if (sample === null) return <Gone />;
  return (
    <Detail
      back={back(data.session)}
      name={
        <>
          Sample{" "}
          <Code>
            <SampleId sample={sample} />
          </Code>
        </>
      }
      facts={<Facts sample={sample} />}
    >
      <Calls sample={sample} data={data} failing={failing} />
    </Detail>
  );
};

/**
 * One sample's page: what it is and what its calls came to, over its calls
 * that ended. A number the server holds no sample for, or an address that is
 * no number, says the sample is not held any more.
 */
export const SamplePage: FC = () => {
  const number = pageNumber(useParams().id);
  // Keyed, so one sample's rows, sort and filters are never shown as another's.
  return number === null ? <Gone /> : <Held key={number} number={number} />;
};
