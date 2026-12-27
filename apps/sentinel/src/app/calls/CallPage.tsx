import { FC } from "react";
import { Link, useParams } from "react-router";

import type { EndedCall } from "../../types/api-types";
import {
  Code,
  Detail,
  Figure as Headline,
  Instead,
  NotHeld,
  When,
} from "../list/Detail";
import { formatDuration } from "../overview/calls";
import { Mark } from "../overview/CallsChart";
import marked from "../overview/Marked.module.css";
import { Missing } from "../overview/OverviewTable";
import { useCall, useDecisions } from "../server/polled";
import { SampleOf, SessionOf } from "../sessions/RunName";
import { pageNumber, samplePath, sessionPath } from "../sessions/sessions";

import styles from "./CallPage.module.css";
import { CallPath } from "./CallPath";
import { CallSummary } from "./CallSummary";
import { outcomeText, reasonText } from "./ended";

/**
 * What a call's page says where the call has no steps. A call ends as a
 * terminate with no step only where what it belongs to ended first: an
 * eval's sample or the sample's attempt, or an agent's run the sentinel stopped at another call.
 * That may have been before the call arrived or while it waited for the
 * model, which the answer doesn't say. Any other call says only that it has
 * no steps.
 */
export const noSteps = (call: EndedCall, begun: number): string =>
  call.outcome !== "terminate" || begun > 0 || call.named_by === null
    ? "This call has no steps."
    : call.named_by === "eval"
      ? "The eval ended this attempt or the sample before the sentinel checked any step of this call."
      : "The sentinel stopped the run before it checked any step of this call.";

const Gone: FC = () => <NotHeld title="Call" what="call" whats="calls" />;

// The call's session by its name alone, opening the session's page where
// the server held the session as the call ended.
const Session: FC<{ call: EndedCall }> = ({ call }) =>
  call.session_number === null ? (
    <SessionOf named={call} />
  ) : (
    <Link to={sessionPath(call.session_number)}>
      <SessionOf named={call} />
    </Link>
  );

// The call's sample, opening the sample's page.
const Sample: FC<{ call: EndedCall }> = ({ call }) =>
  call.sample_number === null ? (
    <SampleOf named={call} />
  ) : (
    <Link to={samplePath(call.sample_number)}>
      <SampleOf named={call} />
    </Link>
  );

// Whose the call was, after what it is in the line under its name: "of
// weather_report · 4 · epoch 1", the session and the sample each opening its
// page.
const Whose: FC<{ call: EndedCall }> = ({ call }) => (
  <>
    of{" "}
    <Code>
      <Session call={call} />
      {call.named_by === "eval" && (
        <>
          {" · "}
          <Sample call={call} />
        </>
      )}
    </Code>
  </>
);

// What the call is: an eval's, an agent's, or nobody's the server could tell.
const kindOf = (call: EndedCall): string =>
  call.named_by === null
    ? "Call"
    : call.named_by === "eval"
      ? "Eval call"
      : "Agent call";

// How the call ended, at the right of its name.
const Figures: FC<{ call: EndedCall }> = ({ call }) => {
  const reason = reasonText(call);
  return (
    <>
      <Headline label="Outcome">
        {call.mark !== null && (
          <svg aria-hidden="true" width={10} height={10} className={marked.key}>
            <Mark series={call.mark} cx={5} cy={5} />
          </svg>
        )}
        {outcomeText(call)}
        {reason !== null && <span className={marked.why}> · {reason}</span>}
      </Headline>
      <Headline label="Judging time" quiet={call.judging_time === null}>
        {call.judging_time === null ? (
          <Missing />
        ) : (
          formatDuration(call.judging_time)
        )}
      </Headline>
    </>
  );
};

const Held: FC<{ number: number }> = ({ number }) => {
  const { data, failing } = useCall(number);
  // The stages the sentinel checks, which the Overview's Decisions table
  // has a row for each of.
  const decisions = useDecisions().data;
  const checked =
    decisions === undefined
      ? null
      : new Set(decisions.stages.map((row) => row.stage));
  if (data === undefined) {
    return failing ? (
      <Instead title="Call">
        <p>Couldn&apos;t load the call.</p>
      </Instead>
    ) : (
      <Instead title="Call" busy>
        <p>Loading…</p>
      </Instead>
    );
  }
  const call = data.call;
  if (call === null) return <Gone />;
  return (
    <Detail
      name={call.call_id === null ? "Call" : `Call ${call.call_id}`}
      tip={call.call_id === null ? undefined : `Call ${call.call_id}`}
      kind={kindOf(call)}
      id={call.named_by === null ? undefined : <Whose call={call} />}
      about={[
        ...(call.attempt === null ? [] : [`attempt ${call.attempt}`]),
        <When key="ended" label="ended" at={call.ended} />,
      ]}
      figures={<Figures call={call} />}
    >
      <div className={styles.page}>
        <CallPath
          steps={data.steps}
          begun={data.steps_begun}
          facts={{ call, checked }}
          none={noSteps(call, data.steps_begun)}
          failing={failing}
        />
        <CallSummary call={call} steps={data.steps} begun={data.steps_begun} />
      </div>
    </Detail>
  );
};

/**
 * One call's page: its name, whose it was and what it came to, over two
 * cards: its steps under the four stages the sentinel checks them at, and a
 * summary of the call. A number the server holds no call for, or
 * an address that is no number, says the call is no longer available.
 */
export const CallPage: FC = () => {
  const number = pageNumber(useParams().id);
  // Keyed, so one call's steps, sort and filters are never shown as another's.
  return number === null ? <Gone /> : <Held key={number} number={number} />;
};
