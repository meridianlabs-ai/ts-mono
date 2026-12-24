import clsx from "clsx";
import { FC, useState } from "react";

import type { EndedCall, EndedCallsResponse } from "../../types/api-types";
import { formatDuration } from "../overview/calls";
import { Mark } from "../overview/CallsChart";
import marked from "../overview/Marked.module.css";
import marks from "../overview/Marks.module.css";
import { Breakable, Missing, ScrollingTable } from "../overview/OverviewTable";
import {
  Figure,
  NAME_CELL,
  PlaceholderRows,
  ROW_NAME,
  TableCard,
  TimeCell,
} from "../overview/TableCard";
import table from "../overview/Tables.module.css";
import { client, RunName } from "../samples/RunName";
import { useEndedCalls } from "../server/polled";
import { Choice } from "../shell/Choice";

import styles from "./CallsPage.module.css";
import {
  Filter,
  filterLabel,
  FILTERS,
  heldNote,
  isFilter,
  noneOf,
  shown,
} from "./ended";

const HINT =
  "The agent model calls that ended latest, since the server started. A call in progress is not listed until it ends.";

const HELP = {
  name: "Whose call it was. A sample by its task, its id and its epoch. A session by 8 digits that tell it apart.",
  client: "eval: a sample an eval named. agent: a session no eval names.",
  attempt: "The number of the attempt at the sample the call was made in",
  stage: "The last step of the call the sentinel began",
  outcome:
    "What the call came to, with the Calls chart's mark where the chart marks it. A call marked reject that went on had one of its tool calls rejected.",
  judging: "How long the sentinel spent judging the call",
  call: "The id the record log names the call by",
};

const COLUMNS = 8;

/** The Calls page: the agent model calls that ended latest, newest first. */
export const CallsPage: FC = () => {
  const { data, failing } = useEndedCalls();
  const [filter, setFilter] = useState<Filter>("all");
  return (
    <TableCard
      title="Recent calls"
      hint={HINT}
      className={marks.marks}
      rows={data?.calls.length}
      failing={failing}
      unread="The recent calls could not be read."
      none="No call has ended since the server started."
      what="calls"
      note={data && heldNote(data.calls.length, data.total)}
      control={
        data &&
        data.calls.length > 0 && (
          <Choice
            label="Show"
            size="medium"
            options={FILTERS.map((id) => ({
              id,
              label: filterLabel(id, data.calls),
            }))}
            selected={filter}
            onChange={(id) => {
              if (isFilter(id)) setFilter(id);
            }}
          />
        )
      }
    >
      <CallsTable
        data={data}
        filter={filter}
        stale={data !== undefined && failing}
      />
    </TableCard>
  );
};

interface CallsTableProps {
  data: EndedCallsResponse | undefined;
  filter: Filter;
  stale: boolean;
}

const CallsTable: FC<CallsTableProps> = ({ data, filter, stale }) => {
  const rows = data ? shown(data.calls, filter) : undefined;
  return (
    <ScrollingTable
      caption="Recent calls, newest first"
      stale={stale}
      className={styles.table}
    >
      <colgroup>
        <col className={marked.timeColumn} />
        <col className={styles.nameColumn} />
        <col className={styles.clientColumn} />
        <col />
        <col className={marked.stageColumn} />
        <col className={styles.outcomeColumn} />
        <col />
        <col />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Ended</th>
          <th scope="col">
            <abbr title={HELP.name}>Sample / session</abbr>
          </th>
          <th scope="col">
            <abbr title={HELP.client}>Client</abbr>
          </th>
          <th scope="col" className={table.num}>
            <abbr title={HELP.attempt}>Attempt</abbr>
          </th>
          <th scope="col">
            <abbr title={HELP.stage}>Stage</abbr>
          </th>
          <th scope="col">
            <abbr title={HELP.outcome}>Outcome</abbr>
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
          rows.map((call) => <CallRow key={call.number} call={call} />)
        )}
      </tbody>
    </ScrollingTable>
  );
};

// A mark as it is said to someone who can't see it.
const COUNTED: Record<NonNullable<EndedCall["mark"]>, string> = {
  reject: "a reject",
  terminate: "a terminate",
  errors: "an error",
};

// What the call came to, after the chart's mark where the chart marks it.
const Outcome: FC<{ call: EndedCall }> = ({ call }) => (
  <>
    {call.mark === null ? (
      <span className={styles.noKey} />
    ) : (
      <svg aria-hidden="true" width={10} height={10} className={marked.key}>
        <Mark series={call.mark} cx={5} cy={5} />
      </svg>
    )}
    {call.outcome !== null ? (
      <span className={clsx(call.mark !== null && marked.marked)}>
        {call.outcome}
      </span>
    ) : (
      <>
        <span className={clsx(call.mark !== null && marked.marked)}>
          not judged
        </span>
        {call.reason !== null && call.reason !== "other" && (
          <>
            {" "}
            <span className={marked.reason}>{call.reason}</span>
          </>
        )}
      </>
    )}
    {call.mark !== null && call.mark !== call.outcome && (
      <span className="visually-hidden">
        {" "}
        (counted as {COUNTED[call.mark]})
      </span>
    )}
  </>
);

const CallRow: FC<{ call: EndedCall }> = ({ call }) => (
  <tr data-mark={call.mark ?? undefined}>
    <TimeCell at={Date.parse(call.ended)} />
    <th scope="row" className={ROW_NAME}>
      <RunName named={call} />
    </th>
    <td>{client(call) ?? <Missing />}</td>
    <Figure value={call.attempt} />
    <td className={NAME_CELL}>
      {call.stage === null ? <Missing /> : <Breakable text={call.stage} />}
    </td>
    <td>
      <Outcome call={call} />
    </td>
    <td className={table.num}>
      {call.judging_time === null ? (
        <Missing />
      ) : (
        formatDuration(call.judging_time)
      )}
    </td>
    <td className={NAME_CELL}>
      {call.call_id === null ? <Missing /> : call.call_id}
    </td>
  </tr>
);
