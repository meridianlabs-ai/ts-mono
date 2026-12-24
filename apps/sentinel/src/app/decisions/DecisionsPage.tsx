import { FC, useState } from "react";

import type { RecentEvent, RecentEventsResponse } from "../../types/api-types";
import { formatDuration } from "../overview/calls";
import { Mark } from "../overview/CallsChart";
import marked from "../overview/Marked.module.css";
import marks from "../overview/Marks.module.css";
import { Breakable, Missing, ScrollingTable } from "../overview/OverviewTable";
import {
  NAME_CELL,
  PlaceholderRows,
  TableCard,
  TimeCell,
} from "../overview/TableCard";
import table from "../overview/Tables.module.css";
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
  noneOf,
  SERIES,
  shown,
} from "./recent";

const HINT =
  "The latest steps the sentinel rejected or ended a run at, and calls it failed to judge, since the server started.";

const HELP = {
  decidedBy: "The protocol that first returned the decision",
  monitors: "Each monitor that reported on the step, with its score",
  judging: "How long the sentinel took to judge the step",
  call: "The id the record log names the call by. The explanation is there.",
};

const COLUMNS = 7;

/**
 * The Decisions page: the latest steps the sentinel rejected or ended a run
 * at, and the latest calls it failed to judge, newest first.
 */
export const DecisionsPage: FC = () => {
  const { data, failing } = useRecentEvents();
  const [filter, setFilter] = useState<Filter>("all");
  return (
    <TableCard
      title="Recent decisions"
      hint={HINT}
      className={marks.marks}
      rows={data?.events.length}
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
    >
      <EventsTable
        data={data}
        filter={filter}
        stale={data !== undefined && failing}
      />
    </TableCard>
  );
};

interface EventsTableProps {
  data: RecentEventsResponse | undefined;
  filter: Filter;
  stale: boolean;
}

const EventsTable: FC<EventsTableProps> = ({ data, filter, stale }) => {
  const rows = data ? shown(data.events, filter) : undefined;
  return (
    <ScrollingTable
      caption="Recent decisions, newest first"
      stale={stale}
      className={styles.table}
    >
      <colgroup>
        <col className={marked.timeColumn} />
        <col className={styles.whatColumn} />
        <col className={marked.stageColumn} />
        <col className={styles.decidedColumn} />
        <col className={styles.monitorsColumn} />
        <col className={styles.judgingColumn} />
        <col />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Time</th>
          <th scope="col">What</th>
          <th scope="col">Stage</th>
          <th scope="col">
            <abbr title={HELP.decidedBy}>Decided by</abbr>
          </th>
          <th scope="col">
            <abbr title={HELP.monitors}>Monitors</abbr>
          </th>
          <th scope="col" className={table.num}>
            <abbr title={HELP.judging}>Judging</abbr>
          </th>
          <th scope="col">
            <abbr title={HELP.call}>Call</abbr>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows === undefined ? (
          <PlaceholderRows columns={COLUMNS} />
        ) : rows.length === 0 ? (
          <tr>
            <td colSpan={COLUMNS} className={marked.none}>
              {noneOf(filter)}
            </td>
          </tr>
        ) : (
          rows.map((event) => <EventRow key={event.number} event={event} />)
        )}
      </tbody>
    </ScrollingTable>
  );
};

const EventRow: FC<{ event: RecentEvent }> = ({ event }) => {
  const at = Date.parse(event.at);
  return (
    <tr data-kind={event.kind}>
      <TimeCell at={at} />
      <td>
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
      </td>
      <td className={NAME_CELL}>
        {event.stage === null ? <Missing /> : <Breakable text={event.stage} />}
      </td>
      <td className={NAME_CELL}>
        {event.decided_by === null ? (
          <Missing />
        ) : (
          <Breakable text={event.decided_by} />
        )}
      </td>
      <td className={NAME_CELL}>
        {event.monitors.length === 0 ? (
          <Missing />
        ) : (
          <ul className={styles.monitors}>
            {event.monitors.map((monitor, i) => (
              <li key={i}>
                <Breakable text={monitor.path} />{" "}
                <span className={styles.score}>
                  {monitor.score === null ? (
                    <Missing />
                  ) : (
                    formatScore(monitor.score)
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </td>
      <td className={table.num}>
        {event.judging_time === null ? (
          <Missing />
        ) : (
          formatDuration(event.judging_time)
        )}
      </td>
      <td className={NAME_CELL}>{event.call_id ?? <Missing />}</td>
    </tr>
  );
};
