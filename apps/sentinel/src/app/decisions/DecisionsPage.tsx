import { FC } from "react";
import { useNavigate } from "react-router";

import type { RecentEvent } from "../../types/api-types";
import { callPath } from "../calls/ended";
import { DETAILS, EVENT_REASONS, STAGES } from "../list/choices";
import { ListPage, Name, Opens, Time, timeTip } from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { formatDuration } from "../overview/calls";
import { Mark } from "../overview/CallsChart";
import marked from "../overview/Marked.module.css";
import marks from "../overview/Marks.module.css";
import { Missing } from "../overview/OverviewTable";
import { useRecentEvents } from "../server/polled";
import { arrivedFrom } from "../shell/where";

import { Monitors, monitorsText } from "./Monitors";
import { heldTally, KINDS, reasonText, SERIES } from "./recent";

const HINT =
  "The latest steps the sentinel rejected or ended a run at, and calls it failed to judge, since the server started. A row whose Details reads view opens its call's page.";

const at = (event: RecentEvent): number => Date.parse(event.at);

const Type: FC<{ event: RecentEvent }> = ({ event }) => (
  <span>
    <svg aria-hidden="true" width={10} height={10} className={marked.key}>
      <Mark series={SERIES[event.kind]} cx={5} cy={5} />
    </svg>
    <span className={marked.marked}>{event.kind}</span>
  </span>
);

const Reason: FC<{ event: RecentEvent }> = ({ event }) => {
  const reason = reasonText(event);
  return reason === null ? (
    <Missing />
  ) : (
    <span className={marked.reason}>{reason}</span>
  );
};

const NO_DETAILS =
  "The call is still in progress, or the server no longer keeps it.";

const details = (event: RecentEvent): string =>
  event.call_number === null ? "not available" : "view";

const COLUMNS: ListColumn<RecentEvent>[] = [
  {
    header: "Time",
    kind: "time",
    value: at,
    cell: (event) => <Time at={at(event)} />,
    tip: (event) => timeTip(at(event)),
    width: 130,
  },
  {
    header: "Type",
    help: "reject and terminate are what the sentinel decided of a step. error is a call it failed to judge.",
    kind: "text",
    value: (event) => event.kind,
    cell: (event) => <Type event={event} />,
    choices: KINDS,
    filled: true,
    width: 120,
  },
  {
    header: "Reason",
    help: "Why a call wasn't judged, where the server says more than that it failed",
    kind: "text",
    value: reasonText,
    cell: (event) => <Reason event={event} />,
    tip: (event) => reasonText(event) ?? undefined,
    choices: EVENT_REASONS,
    width: 140,
    grow: 1,
  },
  {
    header: "Stage",
    kind: "text",
    value: (event) => event.stage,
    cell: (event) =>
      event.stage === null ? <Missing /> : <Name>{event.stage}</Name>,
    tip: (event) => event.stage ?? undefined,
    choices: STAGES,
    width: 110,
    grow: 1,
  },
  {
    header: "Decided by",
    help: "The protocol that first returned the decision",
    kind: "text",
    value: (event) => event.decided_by,
    cell: (event) =>
      event.decided_by === null ? <Missing /> : <Name>{event.decided_by}</Name>,
    tip: (event) => event.decided_by ?? undefined,
    width: 120,
    grow: 1,
  },
  {
    header: "Monitors",
    help: "Each monitor that reported on the step, with its score",
    kind: "text",
    value: (event) => monitorsText(event.monitors),
    cell: (event) => <Monitors monitors={event.monitors} />,
    tip: (event) => monitorsText(event.monitors) ?? undefined,
    width: 220,
    grow: 3,
  },
  {
    header: "Judging time",
    help: "How long the sentinel took to judge the step",
    kind: "duration",
    value: (event) => event.judging_time,
    cell: (event) =>
      event.judging_time === null ? (
        <Missing />
      ) : (
        <span>{formatDuration(event.judging_time)}</span>
      ),
    width: 130,
  },
  {
    header: "Call",
    help: "The id the record log names the call by. The explanation is there.",
    kind: "text",
    value: (event) => event.call_id,
    cell: (event) =>
      event.call_id === null ? <Missing /> : <Name>{event.call_id}</Name>,
    tip: (event) => event.call_id ?? undefined,
    width: 110,
    grow: 1,
  },
  {
    header: "Details",
    help: "view: the row opens the call's page, with its steps and the monitors' scores. not available: the call is still in progress, or the server no longer keeps it.",
    kind: "text",
    value: details,
    cell: (event) => <Opens page={event.call_number !== null} />,
    tip: (event) => (event.call_number === null ? NO_DETAILS : undefined),
    choices: DETAILS,
    filled: true,
    width: 120,
  },
];

const rowId = (event: RecentEvent): string => String(event.number);

// Where the event's call has a page: once it has ended, while the server
// holds it.
const href = (event: RecentEvent): string | undefined =>
  event.call_number === null ? undefined : `#${callPath(event.call_number)}`;

/**
 * The Decisions page: the latest steps the sentinel rejected or ended a run
 * at, and the latest calls it failed to judge, newest first.
 */
export const DecisionsPage: FC = () => {
  const { data, failing } = useRecentEvents();
  const navigate = useNavigate();
  const open = (event: RecentEvent): void => {
    if (event.call_number !== null) {
      navigate(callPath(event.call_number), arrivedFrom("decisions"));
    }
  };
  return (
    <ListPage
      title="Recent decisions"
      hint={HINT}
      caption="Recent decisions, newest first"
      className={marks.marks}
      rows={data?.events}
      columns={COLUMNS}
      rowId={rowId}
      opens={{ href, open }}
      failing={failing}
      unread="The recent decisions could not be read."
      none="No rejects, terminates or errors since the server started."
      what="events"
      one="event"
      tally={data && heldTally(data.events.length, data.total)}
    />
  );
};
