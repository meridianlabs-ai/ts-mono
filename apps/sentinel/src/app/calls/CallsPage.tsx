import clsx from "clsx";
import { FC, useState } from "react";

import type { EndedCall } from "../../types/api-types";
import { CALL_REASONS, CLIENTS, STAGES } from "../list/choices";
import { Figure, ListPage, Name, Time, timeTip } from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { formatDuration } from "../overview/calls";
import { Mark } from "../overview/CallsChart";
import marked from "../overview/Marked.module.css";
import marks from "../overview/Marks.module.css";
import { Missing } from "../overview/OverviewTable";
import { client, RunName, runText } from "../samples/RunName";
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
  OUTCOMES,
  outcomeText,
  reasonText,
} from "./ended";

const HINT =
  "The agent model calls that ended latest, since the server started. A call in progress is not listed until it ends.";

// A mark as it is said to someone who can't see it.
const COUNTED: Record<NonNullable<EndedCall["mark"]>, string> = {
  reject: "a reject",
  terminate: "a terminate",
  errors: "an error",
};

// What the call came to, after the chart's mark where the chart marks it.
const Outcome: FC<{ call: EndedCall }> = ({ call }) => (
  <span data-mark={call.mark ?? undefined}>
    {call.mark === null ? (
      <span className={styles.noKey} />
    ) : (
      <svg aria-hidden="true" width={10} height={10} className={marked.key}>
        <Mark series={call.mark} cx={5} cy={5} />
      </svg>
    )}
    <span className={clsx(call.mark !== null && marked.marked)}>
      {call.outcome ?? "not judged"}
    </span>
    {call.mark !== null && call.mark !== call.outcome && (
      <span className="visually-hidden">
        {" "}
        (counted as {COUNTED[call.mark]})
      </span>
    )}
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

const ended = (call: EndedCall): number => Date.parse(call.ended);

const COLUMNS: ListColumn<EndedCall>[] = [
  {
    header: "Ended",
    kind: "time",
    value: ended,
    cell: (call) => <Time at={ended(call)} />,
    tip: (call) => timeTip(ended(call)),
    width: 130,
  },
  {
    header: "Sample / session",
    help: "Whose call it was. A sample by its task, its id and its epoch. A session by 8 digits that tell it apart.",
    kind: "text",
    value: runText,
    cell: (call) => (
      <Name>
        <RunName named={call} />
      </Name>
    ),
    tip: (call) => runText(call) ?? undefined,
    width: 200,
    grow: 3,
  },
  {
    header: "Client",
    help: "eval: a sample an eval named. agent: a session no eval names.",
    kind: "text",
    value: client,
    cell: (call) => client(call) ?? <Missing />,
    choices: CLIENTS,
    width: 80,
  },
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
    help: "What the call came to, with the Calls chart's mark where the chart marks it. A call marked reject that went on had one of its tool calls rejected.",
    kind: "text",
    value: outcomeText,
    cell: (call) => <Outcome call={call} />,
    choices: OUTCOMES,
    filled: true,
    width: 140,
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

const rowId = (call: EndedCall): string => String(call.number);

/** The Calls page: the agent model calls that ended latest, newest first. */
export const CallsPage: FC = () => {
  const { data, failing } = useEndedCalls();
  const [filter, setFilter] = useState<Filter>("all");
  return (
    <ListPage
      title="Recent calls"
      hint={HINT}
      caption="Recent calls, newest first"
      className={marks.marks}
      rows={data?.calls}
      columns={COLUMNS}
      rowId={rowId}
      pick={(call) => filter === "all" || call.mark === filter}
      picking={filter}
      nonePicked={noneOf(filter)}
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
    />
  );
};
