import { FC } from "react";
import { Link, useParams } from "react-router";

import type { CallResponse, EndedCall } from "../../types/api-types";
import { Monitors, monitorsText } from "../decisions/Monitors";
import { STAGES } from "../list/choices";
import {
  Code,
  Detail,
  Figure as Headline,
  Instead,
  NotHeld,
  When,
} from "../list/Detail";
import { Figure, ListPage, Name } from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { formatDuration } from "../overview/calls";
import { Mark } from "../overview/CallsChart";
import marked from "../overview/Marked.module.css";
import marks from "../overview/Marks.module.css";
import { Missing } from "../overview/OverviewTable";
import { useCall } from "../server/polled";
import { SampleOf, SessionOf } from "../sessions/RunName";
import { pageNumber, samplePath, sessionPath } from "../sessions/sessions";

import { countedText, outcomeText, reasonText } from "./ended";
import {
  DECISIONS,
  decisionText,
  keptTally,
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

/**
 * Whether the figures say what the Calls chart counts the call as: only
 * where that says more than its outcome does. A call the sentinel rejected
 * is counted as a reject, and one it failed to judge as an error, which the
 * outcome already says.
 */
export const countedApart = (call: EndedCall): string | null => {
  const counted = countedText(call);
  if (counted === null || counted === call.outcome) return null;
  return call.outcome === null && counted === "error" ? null : counted;
};

// What the call came to, at the right of its name.
const Figures: FC<{ call: EndedCall }> = ({ call }) => {
  const reason = reasonText(call);
  const counted = countedApart(call);
  return (
    <>
      <Headline label="Outcome">
        {outcomeText(call)}
        {reason !== null && <span className={marked.why}> · {reason}</span>}
      </Headline>
      {counted !== null && call.mark !== null && (
        <Headline label="Counted as">
          <svg aria-hidden="true" width={10} height={10} className={marked.key}>
            <Mark series={call.mark} cx={5} cy={5} />
          </svg>
          {counted}
        </Headline>
      )}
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
    one="step"
    tally={keptTally(data.steps.length, data.steps_begun)}
  />
);

const Held: FC<{ number: number }> = ({ number }) => {
  const { data, failing } = useCall(number);
  if (data === undefined) {
    return failing ? (
      <Instead title="Call">
        <p>The call could not be read.</p>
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
      <Steps data={data} failing={failing} />
    </Detail>
  );
};

/**
 * One call's page: its name, whose it was and what it came to, over each
 * step the sentinel judged of it. A number the server holds no call for, or
 * an address that is no number, says the call is no longer available.
 */
export const CallPage: FC = () => {
  const number = pageNumber(useParams().id);
  // Keyed, so one call's steps, sort and filters are never shown as another's.
  return number === null ? <Gone /> : <Held key={number} number={number} />;
};
