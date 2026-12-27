import clsx from "clsx";
import { FC } from "react";

import type { DecisionsResponse, StageDecisions } from "../../types/api-types";
import { STAGE_NAME, STAGE_ORDER } from "../calls/steps";
import { ConfigCard } from "../configuration/ConfigCard";
import { useDecisions } from "../server/polled";

import { formatCount } from "./calls";
import { Mark } from "./CallsChart";
import styles from "./DecisionsCard.module.css";
import {
  Count,
  COUNTED_SINCE,
  ScrollingTable,
  Seconds,
  StaleNote,
} from "./OverviewTable";
import table from "./Tables.module.css";

const HELP = {
  steps:
    "Steps the sentinel judged at the stage: a request, a reply, one tool call or one tool result. A call has several, so these do not add up to the chart's calls",
  proceed: "Steps the sentinel let continue unchanged",
  modify: "Steps the sentinel modified, then let continue",
  reject: "Steps the sentinel rejected",
  terminate: "Steps where the sentinel ended the session or sample",
  p50: "Median time to judge a step",
  p95: "95th percentile time to judge a step",
};

// The stages in the order the sentinel checks them within a call, as the
// call's page lists them.
const inCallOrder = (stages: StageDecisions[]): StageDecisions[] =>
  stages.toSorted(
    (a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage)
  );

// Rows drawn while the first answer loads, so the card doesn't jump far.
const LOADING_ROWS = 2;
const COLUMNS = 8;

/**
 * The Overview's Decisions card: what the sentinel has decided at each stage
 * it checks since the start, whether it is made of monitors or of one rule.
 */
export const DecisionsCard: FC = () => {
  const { data, failing } = useDecisions();
  const loading = data === undefined && !failing;
  const stale = data !== undefined && failing;

  return (
    <div className={styles.card}>
      <ConfigCard title="Decisions" hint={COUNTED_SINCE} busy={loading}>
        {data === undefined && failing ? (
          <p className={table.message}>Couldn&apos;t load the decisions.</p>
        ) : data?.stages.length === 0 ? (
          <p className={table.message}>
            This sentinel checks no stage, so it judges nothing.
          </p>
        ) : (
          <>
            {stale && <StaleNote />}
            <DecisionsTable data={data} stale={stale} />
          </>
        )}
      </ConfigCard>
    </div>
  );
};

interface DecisionsTableProps {
  data: DecisionsResponse | undefined;
  stale: boolean;
}

const DecisionsTable: FC<DecisionsTableProps> = ({ data, stale }) => (
  <ScrollingTable
    caption="Decisions table, counted since the server started"
    stale={stale}
    className={styles.table}
  >
    <colgroup>
      <col className={styles.stageColumn} />
      <col className={styles.countColumn} />
      <col className={styles.countColumn} />
      <col className={styles.countColumn} />
      <col className={styles.countColumn} />
      <col className={styles.countColumn} />
      <col className={styles.timeColumn} />
      <col className={styles.timeColumn} />
    </colgroup>
    <thead>
      <tr>
        <th scope="col" className={table.sticky}>
          Stage
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.steps}>Steps</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.proceed}>Proceed</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.modify}>Modify</abbr>
        </th>
        <th scope="col" className={table.num}>
          <svg aria-hidden="true" width={10} height={10} className={styles.key}>
            <Mark series="reject" cx={5} cy={5} />
          </svg>
          <abbr title={HELP.reject}>Reject</abbr>
        </th>
        <th scope="col" className={table.num}>
          <svg aria-hidden="true" width={10} height={10} className={styles.key}>
            <Mark series="terminate" cx={5} cy={5} />
          </svg>
          <abbr title={HELP.terminate}>Terminate</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.p50}>p50</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.p95}>p95</abbr>
        </th>
      </tr>
    </thead>
    <tbody>
      {data
        ? inCallOrder(data.stages).map((row) => (
            <StageRow key={row.stage} row={row} />
          ))
        : Array.from({ length: LOADING_ROWS }, (_, i) => (
            <tr key={i} aria-hidden="true">
              {Array.from({ length: COLUMNS }, (_, j) => (
                <td key={j} className={clsx(j === 0 && table.sticky)}>
                  <span className={table.placeholder} />
                </td>
              ))}
            </tr>
          ))}
    </tbody>
  </ScrollingTable>
);

const Marked: FC<{ value: number }> = ({ value }) => (
  <td
    className={clsx(table.num, value === 0 ? table.zero : styles.marked)}
    data-state={value > 0 ? "marked" : "none"}
  >
    {formatCount(value)}
  </td>
);

const StageRow: FC<{ row: StageDecisions }> = ({ row }) => (
  <tr className={clsx(row.steps === 0 && styles.idle)}>
    <th scope="row" className={clsx(styles.stage, table.sticky)}>
      {STAGE_NAME[row.stage]}
    </th>
    <Count value={row.steps} />
    {/* A step no protocol decided goes on as one decided proceed does. */}
    <Count value={row.proceed + row.undecided} />
    <Count value={row.modify} />
    <Marked value={row.reject} />
    <Marked value={row.terminate} />
    <Seconds seconds={row.judging_p50} />
    <Seconds seconds={row.judging_p95} />
  </tr>
);
