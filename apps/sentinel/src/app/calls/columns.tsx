import { FC } from "react";
import { Link, useNavigate } from "react-router";

import type { EndedCall } from "../../types/api-types";
import { CALL_REASONS, CLIENTS, STAGES } from "../list/choices";
import { Figure, Name, Time, timeTip } from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { formatDuration } from "../overview/calls";
import { Mark } from "../overview/CallsChart";
import marked from "../overview/Marked.module.css";
import { Missing } from "../overview/OverviewTable";
import { client, RunName, runText } from "../sessions/RunName";
import { sessionPath } from "../sessions/sessions";
import { arrivedFrom, From } from "../shell/where";

import {
  callPath,
  COUNTED,
  countedText,
  OUTCOMES,
  outcomeText,
  reasonText,
} from "./ended";

// What the Calls chart counts the call as, after the chart's mark for it.
const Counted: FC<{ call: EndedCall }> = ({ call }) =>
  call.mark === null ? (
    <Missing />
  ) : (
    <span data-mark={call.mark}>
      <svg aria-hidden="true" width={10} height={10} className={marked.key}>
        <Mark series={call.mark} cx={5} cy={5} />
      </svg>
      <span className={marked.marked}>{countedText(call)}</span>
    </span>
  );

const Reason: FC<{ call: EndedCall }> = ({ call }) => {
  const reason = reasonText(call);
  return reason === null ? (
    <Missing />
  ) : (
    <span className={marked.reason}>{reason}</span>
  );
};

// Whose the call was, opening the session's page where the server says which.
const Whose: FC<{ call: EndedCall; linked: boolean }> = ({ call, linked }) => (
  <Name>
    {linked && call.session_number !== null ? (
      <Link to={sessionPath(call.session_number)}>
        <RunName named={call} />
      </Link>
    ) : (
      <RunName named={call} />
    )}
  </Name>
);

const ended = (call: EndedCall): number => Date.parse(call.ended);

const WHEN: ListColumn<EndedCall> = {
  header: "Ended",
  kind: "time",
  value: ended,
  cell: (call) => <Time at={ended(call)} />,
  tip: (call) => timeTip(ended(call)),
  width: 130,
};

// Whose the call was: left out of a list of one sample's calls.
const whose = (linked: boolean): ListColumn<EndedCall>[] => [
  {
    header: "Type",
    help: "eval: a call of an eval's sample. agent: a call of an agent no eval names.",
    kind: "text",
    value: client,
    cell: (call) => client(call) ?? <Missing />,
    choices: CLIENTS,
    width: 80,
  },
  {
    header: "Session",
    help: linked
      ? "Whose call it was. An eval's by its task, the sample's id and its epoch. An agent's by the 8 digits the server knows it by. The name opens the session's page."
      : "Whose call it was: the agent's session, by the 8 digits the server knows it by.",
    kind: "text",
    value: runText,
    cell: (call) => <Whose call={call} linked={linked} />,
    tip: (call) => runText(call) ?? undefined,
    width: 200,
    grow: 3,
  },
];

/**
 * The columns of a list of calls that ended. `whose` says how the list tells
 * whose each call was: `linked`, by its session, which opens the session's
 * page where the server still held the session as the call ended; `plain`,
 * by its session with no link, on that session's own page; and `left out`,
 * on the page of the one sample they are all of.
 */
export const callColumns = (
  whoseCalls: "linked" | "plain" | "left out"
): ListColumn<EndedCall>[] => [
  WHEN,
  ...(whoseCalls === "left out" ? [] : whose(whoseCalls === "linked")),
  {
    header: "Attempt",
    help: "The number of the attempt at the sample the call was made in",
    kind: "number",
    value: (call) => call.attempt,
    cell: (call) => <Figure value={call.attempt} />,
    width: 90,
  },
  {
    header: "Stage",
    help: "The last step of the call the sentinel began",
    kind: "text",
    value: (call) => call.stage,
    cell: (call) =>
      call.stage === null ? <Missing /> : <Name>{call.stage}</Name>,
    tip: (call) => call.stage ?? undefined,
    choices: STAGES,
    width: 110,
    grow: 1,
  },
  {
    header: "Outcome",
    help: "What the call came to",
    kind: "text",
    value: outcomeText,
    cell: (call) => <span>{outcomeText(call)}</span>,
    choices: OUTCOMES,
    filled: true,
    width: 120,
  },
  {
    header: "Reason",
    help: "Why a call wasn't judged, where the server has a word for it",
    kind: "text",
    value: reasonText,
    cell: (call) => <Reason call={call} />,
    tip: (call) => reasonText(call) ?? undefined,
    choices: CALL_REASONS,
    width: 140,
    grow: 1,
  },
  {
    header: "Counted as",
    help: "What the Calls chart counts the call as, where it marks it. A call that went on with one of its tool calls rejected is counted as a reject.",
    kind: "text",
    value: countedText,
    cell: (call) => <Counted call={call} />,
    choices: COUNTED,
    width: 130,
  },
  {
    header: "Judging time",
    help: "How long the sentinel spent judging the call",
    kind: "duration",
    value: (call) => call.judging_time,
    cell: (call) =>
      call.judging_time === null ? (
        <Missing />
      ) : (
        <span>{formatDuration(call.judging_time)}</span>
      ),
    width: 130,
  },
  {
    header: "Call",
    help: "The id the record log names the call by",
    kind: "text",
    value: (call) => call.call_id,
    cell: (call) =>
      call.call_id === null ? <Missing /> : <Name>{call.call_id}</Name>,
    tip: (call) => call.call_id ?? undefined,
    width: 110,
    grow: 1,
  },
];

/** What tells one call from another. */
export const callId = (call: EndedCall): string => String(call.number);

const callHref = (call: EndedCall): string => `#${callPath(call.number)}`;

/**
 * How a list of calls opens a call's page from its row. The row is a link
 * where `linked`, which a list whose cells hold links of their own can't be.
 * `from` says which list it is, for the call's page to say it is under it.
 */
export const useOpenCall = (
  linked: boolean,
  from?: From
): { href?: (call: EndedCall) => string; open: (call: EndedCall) => void } => {
  const navigate = useNavigate();
  const open = (call: EndedCall): void => {
    navigate(callPath(call.number), from && arrivedFrom(from));
  };
  return linked ? { href: callHref, open } : { open };
};
