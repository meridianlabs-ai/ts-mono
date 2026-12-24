import clsx from "clsx";
import { FC } from "react";

import type { RunsResponse, SeenRun } from "../../types/api-types";
import { formatCount } from "../overview/calls";
import { Breakable, Missing, ScrollingTable } from "../overview/OverviewTable";
import {
  Figure,
  NAME_CELL,
  NotShown,
  PlaceholderRows,
  ROW_NAME,
  TableCard,
  TimeCell,
} from "../overview/TableCard";
import table from "../overview/Tables.module.css";
import { useRuns } from "../server/polled";

import { client, heldNote, judgingTotal, sessionName } from "./samples";
import styles from "./SamplesPage.module.css";

const HINT =
  "The samples of evals and the sessions of agents whose calls ended latest, each with what its calls came to since the server started.";

const HELP = {
  name: "A sample by its task, its id and its epoch. A session by 8 digits that tell it apart: of the name its caller sent, or of how its conversation opens.",
  client: "eval: a sample an eval named. agent: a session no eval names.",
  eval: "The id of the sample's eval",
  attempt: "The number of the latest attempt at the sample",
  calls: "Calls that ended, every attempt at a sample counted together",
  rejected: "Calls the sentinel rejected, or rejected a step of",
  errors:
    "Calls the sentinel failed to judge: it raised, ran out of time or was busy",
  judging: "How long the sentinel spent judging its calls, added up",
  lastCall: "When a call of it last ended",
  state:
    "open; terminated while the latest call to end was ended by the sentinel; finished once the eval ended the sample",
  unnamed: "What the eval sent doesn't look like what it should be",
};

const COLUMNS = 10;

/** The Samples & sessions page: whose calls the server judged, and how each is going. */
export const SamplesPage: FC = () => {
  const { data, failing } = useRuns();
  return (
    <TableCard
      title="Samples & sessions"
      hint={HINT}
      rows={data?.runs.length}
      failing={failing}
      unread="The samples and sessions could not be read."
      none="No call has ended since the server started, so there is no sample or session to list yet."
      what="samples and sessions"
      note={data && heldNote(data.runs.length, data.total)}
    >
      <RunsTable data={data} stale={data !== undefined && failing} />
    </TableCard>
  );
};

interface RunsTableProps {
  data: RunsResponse | undefined;
  stale: boolean;
}

const RunsTable: FC<RunsTableProps> = ({ data, stale }) => (
  <ScrollingTable
    caption="Samples and sessions, the one whose call ended latest first"
    stale={stale}
    className={styles.table}
  >
    <colgroup>
      <col className={styles.nameColumn} />
      <col className={styles.clientColumn} />
      <col className={styles.evalColumn} />
      <col />
      <col />
      <col />
      <col />
      <col />
      <col className={styles.timeColumn} />
      <col className={styles.stateColumn} />
    </colgroup>
    <thead>
      <tr>
        <th scope="col">
          <abbr title={HELP.name}>Sample / session</abbr>
        </th>
        <th scope="col">
          <abbr title={HELP.client}>Client</abbr>
        </th>
        <th scope="col">
          <abbr title={HELP.eval}>Eval</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.attempt}>Attempt</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.calls}>Calls</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.rejected}>Rejected</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.errors}>Errors</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.judging}>Judging</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.lastCall}>Last call</abbr>
        </th>
        <th scope="col">
          <abbr title={HELP.state}>State</abbr>
        </th>
      </tr>
    </thead>
    <tbody>
      {data === undefined ? (
        <PlaceholderRows columns={COLUMNS} />
      ) : (
        data.runs.map((run) => <RunRow key={run.number} run={run} />)
      )}
    </tbody>
  </ScrollingTable>
);

const Unnamed: FC<{ what: string }> = ({ what }) => (
  <NotShown what={what} why={HELP.unnamed} />
);

const Dot: FC = () => <span className={styles.dot}> · </span>;

// A sample's name, "weather_report · 4 · epoch 1", each part said to be not
// shown where the server left it out.
const SampleName: FC<{ run: SeenRun }> = ({ run }) => (
  <>
    {run.task === null ? (
      <Unnamed what="task" />
    ) : (
      <Breakable text={run.task} />
    )}
    <Dot />
    {run.sample_id === null ? (
      <Unnamed what="id" />
    ) : (
      <Breakable text={run.sample_id} />
    )}
    {run.epoch !== null && (
      <>
        <Dot />
        epoch {formatCount(run.epoch)}
      </>
    )}
  </>
);

const RunRow: FC<{ run: SeenRun }> = ({ run }) => {
  const last = Date.parse(run.last_call);
  const sample = run.named_by === "eval";
  return (
    <tr>
      <th scope="row" className={ROW_NAME}>
        {sample ? <SampleName run={run} /> : sessionName(run)}
      </th>
      <td>{client(run)}</td>
      <td className={NAME_CELL}>
        {run.eval_id !== null ? (
          run.eval_id
        ) : sample ? (
          <Unnamed what="id" />
        ) : (
          <Missing />
        )}
      </td>
      <Figure value={run.attempt} />
      <Figure value={run.calls} />
      <Figure value={run.rejected} />
      <Figure value={run.errors} />
      <td className={table.num}>{judgingTotal(run.judging_time)}</td>
      <TimeCell at={last} end />
      <td
        className={clsx(
          run.state === "terminated" && styles.terminated,
          run.state === "finished" && styles.finished
        )}
      >
        {run.state}
      </td>
    </tr>
  );
};
