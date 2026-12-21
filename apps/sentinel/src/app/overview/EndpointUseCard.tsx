import clsx from "clsx";
import { FC, ReactNode } from "react";

import type { UiEndpointUse } from "../../types/api-types";
import { ConfigCard } from "../configuration/ConfigCard";
import { useEndpoints } from "../server/polled";

import styles from "./EndpointUseCard.module.css";
import {
  Breakable,
  Count,
  ScrollingTable,
  Seconds,
  Since,
  StaleNote,
} from "./OverviewTable";
import table from "./Tables.module.css";

const HELP = {
  calls:
    "Calls monitors made to the endpoint with fetch, however they ended; each counts once, whatever its retries",
  errors:
    "Calls that raised an error: refused, not sent, timed out or too large. A response is not an error, whatever its status",
  p50: "Median time of a call, with its retries, from fetch until it was answered. Calls cancelled or refused before sending aren't timed, so a row can have calls and no time",
  p95: "95th percentile time of a call, with its retries, from fetch until it was answered. Calls cancelled or refused before sending aren't timed, so a row can have calls and no time",
};

/**
 * The Overview's Endpoints card: each endpoint's calls since the start. It is
 * left out where the server has no endpoints, and until the first answer says
 * whether it has any, so the Model roles card beside it takes the row.
 */
export const EndpointUseCard: FC<{ className?: string }> = ({ className }) => {
  const { data, failing } = useEndpoints();
  if (data === undefined) {
    return failing ? (
      <Frame className={className}>
        <p className={table.message}>The endpoints could not be read.</p>
      </Frame>
    ) : null;
  }
  if (data.endpoints === null) {
    return (
      <Frame className={className}>
        <p className={table.message}>Not available for this host</p>
      </Frame>
    );
  }
  if (data.endpoints.length === 0) {
    return null;
  }
  return (
    <Frame className={className} since={data.since}>
      {failing && <StaleNote />}
      <EndpointsTable endpoints={data.endpoints} stale={failing} />
    </Frame>
  );
};

interface FrameProps {
  className?: string;
  /** Where the rows are counted, when they are. */
  since?: string;
  children: ReactNode;
}

const Frame: FC<FrameProps> = ({ className, since, children }) => (
  <div className={clsx(styles.card, className)}>
    <ConfigCard
      title="Endpoints"
      control={since !== undefined && <Since since={since} />}
    >
      {children}
    </ConfigCard>
  </div>
);

interface EndpointsTableProps {
  endpoints: UiEndpointUse[];
  stale: boolean;
}

const EndpointsTable: FC<EndpointsTableProps> = ({ endpoints, stale }) => (
  <ScrollingTable
    caption="Endpoints table, counted since the server started"
    stale={stale}
    className={styles.table}
  >
    <colgroup>
      <col className={styles.endpointColumn} />
      <col className={styles.countColumn} />
      <col className={styles.countColumn} />
      <col className={styles.timeColumn} />
      <col className={styles.timeColumn} />
    </colgroup>
    <thead>
      <tr>
        <th scope="col" className={table.sticky}>
          Endpoint
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.calls}>Calls</abbr>
        </th>
        <th scope="col" className={table.num}>
          <abbr title={HELP.errors}>Errors</abbr>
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
      {endpoints.map((endpoint) => (
        <tr
          key={endpoint.name}
          className={clsx(endpoint.calls === 0 && styles.idle)}
        >
          <th scope="row" className={clsx(styles.endpoint, table.sticky)}>
            <Breakable text={endpoint.name} />
          </th>
          <Count value={endpoint.calls} />
          <Count value={endpoint.errors} failed />
          <Seconds seconds={endpoint.p50} />
          <Seconds seconds={endpoint.p95} />
        </tr>
      ))}
    </tbody>
  </ScrollingTable>
);
