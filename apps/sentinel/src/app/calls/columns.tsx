import { FC } from "react";
import { Link, useNavigate } from "react-router";

import type { EndedCall } from "../../types/api-types";
import { CLIENTS } from "../list/choices";
import { Name, Time, timeTip } from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { formatDuration } from "../overview/calls";
import { Mark } from "../overview/CallsChart";
import marked from "../overview/Marked.module.css";
import { formatScore } from "../overview/monitors";
import { Missing } from "../overview/OverviewTable";
import { client, RunName, runText } from "../sessions/RunName";
import { sessionPath } from "../sessions/sessions";
import { arrivedFrom, From } from "../shell/where";

import {
  callPath,
  outcomeOf,
  outcomeOrder,
  OUTCOMES,
  OUTCOMES_HELP,
  outcomeText,
  outcomeTip,
  REASONS,
  reasonShown,
  reasonText,
  STAGE_NAMES,
  stageText,
  stepOf,
} from "./ended";

// How the call ended, with the Calls chart's mark for it where it has one.
const Outcome: FC<{ call: EndedCall }> = ({ call }) =>
  call.mark === null ? (
    <span>{outcomeText(call)}</span>
  ) : (
    <span data-mark={call.mark}>
      <svg aria-hidden="true" width={10} height={10} className={marked.key}>
        <Mark series={call.mark} cx={5} cy={5} />
      </svg>
      <span className={marked.marked}>{outcomeText(call)}</span>
    </span>
  );

const Reason: FC<{ call: EndedCall }> = ({ call }) => {
  const reason = reasonShown(call);
  return reason === null ? (
    <Missing />
  ) : (
    <span className={call.failure ? marked.failed : marked.reason}>
      {reason}
    </span>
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

const UNKNOWN_CALLER = "The server couldn't tell who made this call";

// Whose the call was: left out of a list of one sample's calls.
const whose = (linked: boolean): ListColumn<EndedCall>[] => [
  {
    header: "Type",
    help: "eval: a call in an eval's sample. agent: a call from an agent that is not part of an eval.",
    kind: "text",
    value: client,
    cell: (call) => client(call) ?? <Missing />,
    tip: (call) => (client(call) === null ? UNKNOWN_CALLER : undefined),
    choices: CLIENTS,
    width: 80,
  },
  {
    header: "Session",
    help: linked
      ? "Who made the call. The page shows an eval's call by its task, sample id and epoch, and an agent's call by its session's short id. Where the server still has the session, click the name to open it."
      : "Who made the call: the agent's session, by its short id.",
    kind: "text",
    value: runText,
    cell: (call) => <Whose call={call} linked={linked} />,
    tip: (call) => runText(call) ?? UNKNOWN_CALLER,
    width: 170,
    grow: 2,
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
    header: "Outcome",
    help: OUTCOMES_HELP,
    kind: "text",
    value: outcomeOf,
    order: outcomeOrder,
    cell: (call) => <Outcome call={call} />,
    tip: outcomeTip,
    choices: OUTCOMES,
    filled: true,
    width: 150,
  },
  {
    header: "Stage",
    help: "The stage of the check where the sentinel stopped the run, or else of the first check the sentinel rejected. For an error or a call the sentinel didn't finish judging, the stage of the last check it started.",
    kind: "text",
    value: (call) => stageText(stepOf(call)),
    cell: (call) => stageText(stepOf(call)) ?? <Missing />,
    choices: STAGE_NAMES,
    width: 115,
  },
  {
    header: "Protocol",
    help: "The protocol that stopped the run or rejected that check, by its name in the sentinel configuration.",
    kind: "text",
    value: (call) => call.decided_by,
    cell: (call) =>
      call.decided_by === null ? <Missing /> : <Name>{call.decided_by}</Name>,
    tip: (call) => call.decided_by ?? undefined,
    width: 120,
    grow: 1,
  },
  {
    header: "Top score",
    help: "The highest score a configured monitor gave a check in this call, the checks of a replaced reply included.",
    kind: "number",
    value: (call) => call.top_score,
    cell: (call) =>
      call.top_score === null ? (
        <Missing />
      ) : (
        <span>{formatScore(call.top_score)}</span>
      ),
    width: 110,
  },
  {
    header: "Reason",
    help: "Why the sentinel didn't judge the call, when the server gives a reason. For a call the server couldn't read, what it couldn't read. The filter picks by the kind of reason.",
    kind: "text",
    value: reasonText,
    cell: (call) => <Reason call={call} />,
    tip: (call) => reasonShown(call) ?? undefined,
    choices: REASONS,
    width: 220,
    grow: 4,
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
    width: 110,
  },
  {
    header: "Call",
    help: "The call's id in the record log",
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
