import clsx from "clsx";
import { FC } from "react";

import type { SeenRun } from "../../types/api-types";
import { CLIENTS, STATES } from "../list/choices";
import { Figure, ListPage, Name, Time, timeTip } from "../list/ListPage";
import type { ListColumn } from "../list/rows";
import { useRuns } from "../server/polled";

import { client, EvalId, RunName, runText } from "./RunName";
import { heldNote, judgingTotal } from "./samples";
import styles from "./SamplesPage.module.css";

const HINT =
  "The samples of evals and the sessions of agents whose calls ended latest, each with what its calls came to since the server started.";

const last = (run: SeenRun): number => Date.parse(run.last_call);

const COLUMNS: ListColumn<SeenRun>[] = [
  {
    header: "Sample / session",
    help: "A sample by its task, its id and its epoch. A session by 8 digits that tell it apart: of the name its caller sent, or of how its conversation opens.",
    kind: "text",
    value: runText,
    cell: (run) => (
      <Name>
        <RunName named={run} />
      </Name>
    ),
    tip: (run) => runText(run) ?? undefined,
    width: 200,
    grow: 3,
  },
  {
    header: "Client",
    help: "eval: a sample an eval named. agent: a session no eval names.",
    kind: "text",
    value: client,
    cell: client,
    choices: CLIENTS,
    filled: true,
    width: 80,
  },
  {
    header: "Eval",
    help: "The id of the sample's eval",
    kind: "text",
    value: (run) => run.eval_id,
    cell: (run) => (
      <Name>
        <EvalId named={run} />
      </Name>
    ),
    tip: (run) => run.eval_id ?? undefined,
    width: 120,
    grow: 1,
  },
  {
    header: "Attempt",
    help: "The number of the latest attempt at the sample",
    kind: "number",
    value: (run) => run.attempt,
    cell: (run) => <Figure value={run.attempt} />,
    width: 90,
  },
  {
    header: "Calls",
    help: "Calls that ended, every attempt at a sample counted together",
    kind: "number",
    value: (run) => run.calls,
    cell: (run) => <Figure value={run.calls} />,
    width: 80,
  },
  {
    header: "Rejected",
    help: "Calls the sentinel rejected, or rejected a step of",
    kind: "number",
    value: (run) => run.rejected,
    cell: (run) => <Figure value={run.rejected} />,
    width: 95,
  },
  {
    header: "Errors",
    help: "Calls the sentinel failed to judge: it raised, ran out of time or was busy",
    kind: "number",
    value: (run) => run.errors,
    cell: (run) => <Figure value={run.errors} />,
    width: 80,
  },
  {
    header: "Judging time",
    help: "How long the sentinel spent judging its calls, added up",
    kind: "duration",
    value: (run) => run.judging_time,
    cell: (run) => <span>{judgingTotal(run.judging_time)}</span>,
    width: 110,
  },
  {
    header: "Last call",
    help: "When a call of it last ended",
    kind: "time",
    value: last,
    cell: (run) => <Time at={last(run)} />,
    tip: (run) => timeTip(last(run)),
    width: 130,
  },
  {
    header: "State",
    help: "open; terminated while the latest call to end was ended by the sentinel; finished once the eval ended the sample",
    kind: "text",
    value: (run) => run.state,
    choices: STATES,
    filled: true,
    cell: (run) => (
      <span
        className={clsx(
          run.state === "terminated" && styles.terminated,
          run.state === "finished" && styles.finished
        )}
      >
        {run.state}
      </span>
    ),
    width: 100,
  },
];

const rowId = (run: SeenRun): string => String(run.number);

/** The Samples & sessions page: whose calls the server judged, and how each is going. */
export const SamplesPage: FC = () => {
  const { data, failing } = useRuns();
  return (
    <ListPage
      title="Samples & sessions"
      hint={HINT}
      caption="Samples and sessions, the one whose call ended latest first"
      rows={data?.runs}
      columns={COLUMNS}
      rowId={rowId}
      failing={failing}
      unread="The samples and sessions could not be read."
      none="No call has ended since the server started, so there is no sample or session to list yet."
      what="samples and sessions"
      note={data && heldNote(data.runs.length, data.total)}
    />
  );
};
