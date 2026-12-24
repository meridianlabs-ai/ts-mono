import { FC } from "react";
import { Link, useParams } from "react-router";

import type { CallResponse, EndedCall } from "../../types/api-types";
import { Monitors, monitorsText } from "../decisions/Monitors";
import { STAGES } from "../list/choices";
import { Back, Code, Detail, Fact, Instead, NotHeld } from "../list/Detail";
import { Figure, ListPage, Name, Time } from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { formatDuration } from "../overview/calls";
import { Mark } from "../overview/CallsChart";
import marked from "../overview/Marked.module.css";
import marks from "../overview/Marks.module.css";
import { Missing } from "../overview/OverviewTable";
import { useCall } from "../server/polled";
import { client, RunName } from "../sessions/RunName";
import { pageNumber, samplePath, sessionPath } from "../sessions/sessions";

import { countedText, outcomeText, reasonText } from "./ended";
import {
  DECISIONS,
  decisionText,
  keptNote,
  numbered,
  NumberedStep,
} from "./steps";

// What the sentinel decided of the step, a reject or a terminate after the
// Calls chart's mark for it.
const Decision: FC<{ step: NumberedStep }> = ({ step }) =>
  step.action === "reject" || step.action === "terminate" ? (
    <span>
      <svg aria-hidden="true" width={10} height={10} className={marked.key}>
        <Mark series={step.action} cx={5} cy={5} />
      </svg>
      <span className={marked.marked}>{step.action}</span>
    </span>
  ) : step.judged && step.action !== null ? (
    <span>{step.action}</span>
  ) : (
    <span className={marked.reason}>{decisionText(step)}</span>
  );

const COLUMNS: ListColumn<NumberedStep>[] = [
  {
    header: "Step",
    help: "Where the step comes among those listed: the steps the sentinel judged, in the order it judged them, and then any it began and didn't judge",
    kind: "number",
    value: (step) => step.order,
    cell: (step) => <Figure value={step.order} />,
    width: 70,
  },
  {
    header: "Stage",
    kind: "text",
    value: (step) => step.stage,
    cell: (step) => <Name>{step.stage}</Name>,
    choices: STAGES,
    filled: true,
    width: 120,
    grow: 1,
  },
  {
    header: "Decision",
    help: "What the sentinel decided of the step. no decision: it judged the step and no protocol decided. not judged: it began the step and the call ended first.",
    kind: "text",
    value: decisionText,
    cell: (step) => <Decision step={step} />,
    choices: DECISIONS,
    filled: true,
    width: 130,
  },
  {
    header: "Decided by",
    help: "The protocol that first returned the decision",
    kind: "text",
    value: (step) => step.decided_by,
    cell: (step) =>
      step.decided_by === null ? <Missing /> : <Name>{step.decided_by}</Name>,
    tip: (step) => step.decided_by ?? undefined,
    width: 140,
    grow: 1,
  },
  {
    header: "Monitors",
    help: "Each monitor that reported on the step, with its score",
    kind: "text",
    value: (step) => monitorsText(step.monitors),
    cell: (step) => <Monitors monitors={step.monitors} />,
    tip: (step) => monitorsText(step.monitors) ?? undefined,
    width: 260,
    grow: 3,
  },
  {
    header: "Judging time",
    help: "How long the sentinel took to judge the step",
    kind: "duration",
    value: (step) => step.judging_time,
    cell: (step) =>
      step.judging_time === null ? (
        <Missing />
      ) : (
        <span>{formatDuration(step.judging_time)}</span>
      ),
    width: 130,
  },
];

const stepId = (step: NumberedStep): string => String(step.order);

const BACK = <Back to="/calls">Calls</Back>;

const Gone: FC = () => (
  <NotHeld title="Call" back={BACK} what="call" whats="calls" />
);

// Whose the call was, opening the session's page where the server held the
// session as the call ended.
const Session: FC<{ call: EndedCall }> = ({ call }) =>
  call.session_number === null ? (
    <RunName named={call} />
  ) : (
    <Link to={sessionPath(call.session_number)}>
      {call.named_by === "eval" ? (
        (call.task ?? "session")
      ) : (
        <RunName named={call} />
      )}
    </Link>
  );

// The call's sample, opening the sample's page.
const Sample: FC<{ call: EndedCall }> = ({ call }) => {
  const name = `${call.sample_id ?? "id not shown"} · epoch ${call.epoch ?? ""}`;
  return call.sample_number === null ? (
    name
  ) : (
    <Link to={samplePath(call.sample_number)}>{name}</Link>
  );
};

// Whose the call was, how far it got and what it came to.
const Facts: FC<{ call: EndedCall }> = ({ call }) => {
  const reason = reasonText(call);
  const counted = countedText(call);
  return (
    <>
      <Fact label="Type">{client(call) ?? <Missing />}</Fact>
      <Fact label="Session">
        <Code>
          <Session call={call} />
        </Code>
      </Fact>
      {call.named_by === "eval" && (
        <Fact label="Sample">
          <Code>
            <Sample call={call} />
          </Code>
        </Fact>
      )}
      {call.attempt !== null && <Fact label="Attempt">{call.attempt}</Fact>}
      <Fact label="Ended">
        <Time at={Date.parse(call.ended)} />
      </Fact>
      <Fact label="Last stage">
        {call.stage === null ? <Missing /> : <Code>{call.stage}</Code>}
      </Fact>
      <Fact label="Outcome">{outcomeText(call)}</Fact>
      {reason !== null && (
        <Fact label="Reason">
          <Code>{reason}</Code>
        </Fact>
      )}
      {counted !== null && <Fact label="Counted as">{counted}</Fact>}
      <Fact label="Judging time">
        {call.judging_time === null ? (
          <Missing />
        ) : (
          formatDuration(call.judging_time)
        )}
      </Fact>
    </>
  );
};

const Steps: FC<{ data: CallResponse; failing: boolean }> = ({
  data,
  failing,
}) => (
  <ListPage
    title="Steps of the call"
    hint="Each step of the call the sentinel judged, in the order it judged them: what it decided, which protocol decided, and what each monitor scored. What was said is in the record log, found by the call's id."
    caption="Steps of the call, in the order the sentinel judged them"
    className={marks.marks}
    rows={numbered(data.steps)}
    columns={COLUMNS}
    rowId={stepId}
    failing={failing}
    unread="The steps could not be read."
    none="The sentinel began no step of this call."
    what="steps"
    note={keptNote(data.steps.length, data.steps_begun)}
  />
);

const Held: FC<{ number: number }> = ({ number }) => {
  const { data, failing } = useCall(number);
  if (data === undefined) {
    return failing ? (
      <Instead title="Call" back={BACK}>
        <p>The call could not be read.</p>
      </Instead>
    ) : (
      <Instead title="Call" back={BACK} busy>
        <p>Loading…</p>
      </Instead>
    );
  }
  const call = data.call;
  if (call === null) return <Gone />;
  return (
    <Detail
      back={BACK}
      name={<>Call {call.call_id !== null && <Code>{call.call_id}</Code>}</>}
      facts={<Facts call={call} />}
    >
      <Steps data={data} failing={failing} />
    </Detail>
  );
};

/**
 * One call's page: whose it was, how far it got and what it came to, over
 * each step the sentinel judged of it. A number the server holds no call
 * for, or an address that is no number, says the call is not held any more.
 */
export const CallPage: FC = () => {
  const number = pageNumber(useParams().id);
  // Keyed, so one call's steps, sort and filters are never shown as another's.
  return number === null ? <Gone /> : <Held key={number} number={number} />;
};
