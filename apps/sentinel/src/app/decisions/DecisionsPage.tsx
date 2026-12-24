import clsx from "clsx";
import { FC, useState } from "react";

import type { RecentEvent, RecentEventsResponse } from "../../types/api-types";
import { ConfigCard } from "../configuration/ConfigCard";
import { clock, dayOf, formatDuration, shortDay } from "../overview/calls";
import { Mark } from "../overview/CallsChart";
import marks from "../overview/Marks.module.css";
import {
  Breakable,
  Missing,
  ScrollingTable,
  StaleNote,
} from "../overview/OverviewTable";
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
  SERIES,
  shown,
} from "./recent";

const HINT =
  "The latest steps the sentinel rejected or ended a run at, and calls it failed to judge, since the server started.";

const HELP = {
  decidedBy: "The protocol that first returned the decision",
  monitors: "Each monitor that reported on the step, with its score",
  judging: "How long the sentinel took to judge the step",
  step: "The step_id of the step's entries in the record log, where its explanation is",
};

// Rows drawn while the first answer loads, so the card doesn't jump far.
const LOADING_ROWS = 3;
const COLUMNS = 7;

/**
 * The Decisions page: the latest steps the sentinel rejected or ended a run
 * at, and the latest calls it failed to judge, newest first.
 */
export const DecisionsPage: FC = () => {
  const { data, failing } = useRecentEvents();
  const [filter, setFilter] = useState<Filter>("all");
  const loading = data === undefined && !failing;
  const stale = data !== undefined && failing;
  const note = data && heldNote(data.events.length, data.total);

  return (
    <div className={clsx(marks.marks, styles.page)}>
      <div className={styles.card}>
        <ConfigCard
          title="Recent decisions"
          hint={HINT}
          busy={loading}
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
          {data === undefined && failing ? (
            <p className={table.message}>
              The recent decisions could not be read.
            </p>
          ) : data?.events.length === 0 ? (
            <p className={table.message}>
              No rejects, terminates or errors since the server started.
            </p>
          ) : (
            <>
              {stale && <StaleNote />}
              <EventsTable data={data} filter={filter} stale={stale} />
              {note && <p className={styles.held}>{note}</p>}
            </>
          )}
        </ConfigCard>
      </div>
    </div>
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
        <col className={styles.timeColumn} />
        <col className={styles.whatColumn} />
        <col className={styles.stageColumn} />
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
            <abbr title={HELP.step}>Step</abbr>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows === undefined ? (
          Array.from({ length: LOADING_ROWS }, (_, i) => (
            <tr key={i} aria-hidden="true">
              {Array.from({ length: COLUMNS }, (_, j) => (
                <td key={j}>
                  <span className={table.placeholder} />
                </td>
              ))}
            </tr>
          ))
        ) : rows.length === 0 ? (
          <tr>
            <td colSpan={COLUMNS} className={styles.none}>
              None of these among the events shown.
            </td>
          </tr>
        ) : (
          rows.map((event, i) => (
            // Newest first, so an event's place from the end never changes.
            <EventRow key={rows.length - i} event={event} />
          ))
        )}
      </tbody>
    </ScrollingTable>
  );
};

const EventRow: FC<{ event: RecentEvent }> = ({ event }) => {
  const at = Date.parse(event.at);
  return (
    <tr data-kind={event.kind}>
      <td className={styles.time} title={`${dayOf(at)} ${clock(at, true)}`}>
        <span className={styles.day}>{shortDay(at)}</span>
        {clock(at, true)}
      </td>
      <td>
        <svg aria-hidden="true" width={10} height={10} className={styles.key}>
          <Mark series={SERIES[event.kind]} cx={5} cy={5} />
        </svg>
        <span className={styles.kind}>{event.kind}</span>
        {event.reason !== null && event.reason !== "error" && (
          <span className={styles.reason}>{event.reason}</span>
        )}
      </td>
      <td className={styles.name}>{event.stage ?? <Missing />}</td>
      <td className={styles.name}>
        {event.decided_by === null ? (
          <Missing />
        ) : (
          <Breakable text={event.decided_by} />
        )}
      </td>
      <td className={styles.name}>
        {event.monitors.length === 0 ? (
          <Missing />
        ) : (
          <ul className={styles.monitors}>
            {event.monitors.map((monitor, i) => (
              <li key={i}>
                <Breakable text={monitor.path} />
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
      <td className={styles.name}>{event.step_id ?? <Missing />}</td>
    </tr>
  );
};
