import { FC, useState } from "react";

import type { RecentEvent } from "../../types/api-types";
import { ListPage, Name, Time, timeTip } from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { formatDuration } from "../overview/calls";
import { Mark } from "../overview/CallsChart";
import marked from "../overview/Marked.module.css";
import marks from "../overview/Marks.module.css";
import { Missing } from "../overview/OverviewTable";
import { useRecentEvents } from "../server/polled";
import { Choice } from "../shell/Choice";

import styles from "./DecisionsPage.module.css";
import {
  Filter,
  filterLabel,
  FILTERS,
  formatScore,
  heldNote,
  isFilter,
  monitorsText,
  noneOf,
  SERIES,
  whatText,
} from "./recent";

const HINT =
  "The latest steps the sentinel rejected or ended a run at, and calls it failed to judge, since the server started.";

const at = (event: RecentEvent): number => Date.parse(event.at);

const What: FC<{ event: RecentEvent }> = ({ event }) => (
  <span>
    <svg aria-hidden="true" width={10} height={10} className={marked.key}>
      <Mark series={SERIES[event.kind]} cx={5} cy={5} />
    </svg>
    <span className={marked.marked}>{event.kind}</span>
    {event.reason !== null && event.reason !== "error" && (
      <>
        {" "}
        <span className={marked.reason}>{event.reason}</span>
      </>
    )}
  </span>
);

const Monitors: FC<{ event: RecentEvent }> = ({ event }) =>
  event.monitors.length === 0 ? (
    <Missing />
  ) : (
    <ul className={styles.monitors}>
      {event.monitors.map((monitor, i) => (
        <li key={i}>
          <Name>{monitor.path}</Name>{" "}
          <span className={styles.score}>
            {monitor.score === null ? <Missing /> : formatScore(monitor.score)}
          </span>
        </li>
      ))}
    </ul>
  );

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
    header: "What",
    kind: "text",
    value: whatText,
    cell: (event) => <What event={event} />,
    tip: whatText,
    width: 200,
    grow: 1,
  },
  {
    header: "Stage",
    kind: "text",
    value: (event) => event.stage,
    cell: (event) =>
      event.stage === null ? <Missing /> : <Name>{event.stage}</Name>,
    tip: (event) => event.stage ?? undefined,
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
    value: monitorsText,
    cell: (event) => <Monitors event={event} />,
    tip: (event) => monitorsText(event) ?? undefined,
    width: 220,
    grow: 3,
  },
  {
    header: "Judging",
    help: "How long the sentinel took to judge the step",
    kind: "duration",
    value: (event) => event.judging_time,
    cell: (event) =>
      event.judging_time === null ? (
        <Missing />
      ) : (
        <span>{formatDuration(event.judging_time)}</span>
      ),
    width: 110,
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
];

const rowId = (event: RecentEvent): string => String(event.number);

/**
 * The Decisions page: the latest steps the sentinel rejected or ended a run
 * at, and the latest calls it failed to judge, newest first.
 */
export const DecisionsPage: FC = () => {
  const { data, failing } = useRecentEvents();
  const [filter, setFilter] = useState<Filter>("all");
  return (
    <ListPage
      title="Recent decisions"
      hint={HINT}
      caption="Recent decisions, newest first"
      className={marks.marks}
      rows={data?.events}
      columns={COLUMNS}
      rowId={rowId}
      pick={(event) => filter === "all" || event.kind === filter}
      nonePicked={noneOf(filter)}
      failing={failing}
      unread="The recent decisions could not be read."
      none="No rejects, terminates or errors since the server started."
      what="events"
      note={data && heldNote(data.events.length, data.total)}
      control={
        data &&
        data.events.length > 0 && (
          <Choice
            label="Show"
            size="medium"
            options={FILTERS.map((id) => ({
              id,
              label: filterLabel(id, data.events),
            }))}
            selected={filter}
            onChange={(id) => {
              if (isFilter(id)) setFilter(id);
            }}
          />
        )
      }
    />
  );
};
