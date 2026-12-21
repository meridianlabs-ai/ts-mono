import clsx from "clsx";
import { FC } from "react";

import type {
  UiModelRoles,
  UiModelRoleUse,
  UiModelUse,
} from "../../types/api-types";
import { ConfigCard } from "../configuration/ConfigCard";
import { useModelRoles } from "../server/polled";

import { formatCount } from "./calls";
import {
  connectionsOf,
  connectionsText,
  formatTokens,
  poolMates,
  sharedText,
  sharedTitle,
  tokensTitle,
  type Connections,
} from "./modelRoleUse";
import styles from "./ModelRoleUseCard.module.css";
import { Breakable, ScrollingTable, Since, StaleNote } from "./OverviewTable";
import table from "./Tables.module.css";

// Rows drawn while the first answer loads, so the card doesn't jump far.
const LOADING_ROWS = 3;
const COLUMNS = 6;

const HELP = {
  calls:
    "Calls made through the role, however they ended; failed ones are among them",
  input: "Input tokens billed for the role's calls",
  output: "Output tokens billed for the role's calls",
  connections:
    "Calls in flight now in the role's connection pool, waiting for a connection or holding one, against the pool's limit",
  other:
    "Calls that named a model with model= rather than through a role, whatever the model",
};

/** The Overview's Model roles card: each judge model role's use since the start. */
export const ModelRoleUseCard: FC = () => {
  const { data, failing } = useModelRoles();
  const loading = data === undefined && !failing;
  const stale = data !== undefined && failing;
  const counted = data !== undefined && data.roles !== null;

  return (
    <div className={styles.card}>
      <ConfigCard
        title="Model roles"
        busy={loading}
        control={counted && <Since since={data.since} />}
      >
        <Body data={data} failing={failing} stale={stale} />
      </ConfigCard>
    </div>
  );
};

interface BodyProps {
  data: UiModelRoles | undefined;
  failing: boolean;
  stale: boolean;
}

const Body: FC<BodyProps> = ({ data, failing, stale }) => {
  if (data === undefined) {
    return failing ? (
      <p className={table.message}>The model roles could not be read.</p>
    ) : (
      <RolesTable roles={undefined} other={null} stale={false} />
    );
  }
  if (data.roles === null) {
    return <p className={table.message}>Not available for this host</p>;
  }
  const other = data.other !== null && data.other.calls > 0 ? data.other : null;
  if (data.roles.length === 0 && other === null) {
    return <p className={table.message}>none</p>;
  }
  return (
    <>
      {stale && <StaleNote />}
      <RolesTable roles={data.roles} other={other} stale={stale} />
    </>
  );
};

interface RolesTableProps {
  /** Undefined while the first answer loads. */
  roles: UiModelRoleUse[] | undefined;
  /** The calls not made through a role, when there are some. */
  other: UiModelUse | null;
  stale: boolean;
}

const RolesTable: FC<RolesTableProps> = ({ roles, other, stale }) => {
  const mates = poolMates(roles ?? []);
  return (
    <ScrollingTable
      caption="Model roles table, counted since the server started"
      stale={stale}
      className={styles.table}
    >
      <colgroup>
        <col className={styles.roleColumn} />
        <col className={styles.modelColumn} />
        <col className={styles.callsColumn} />
        <col className={styles.tokensColumn} />
        <col className={styles.tokensColumn} />
        <col className={styles.connectionsColumn} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col" className={table.sticky}>
            Role
          </th>
          <th scope="col">Model</th>
          <th scope="col" className={table.num}>
            <abbr title={HELP.calls}>Calls</abbr>
          </th>
          <th scope="col" className={table.num}>
            <abbr title={HELP.input}>Input</abbr>
          </th>
          <th scope="col" className={table.num}>
            <abbr title={HELP.output}>Output</abbr>
          </th>
          <th scope="col" className={styles.connections}>
            <abbr title={HELP.connections}>Connections</abbr>
          </th>
        </tr>
      </thead>
      <tbody>
        {roles
          ? roles.map((role) => (
              <RoleRow
                key={role.role}
                role={role}
                mates={mates.get(role.role) ?? []}
              />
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
        {other && <OtherRow other={other} />}
      </tbody>
    </ScrollingTable>
  );
};

/** Calls, with how many failed under them where any did. */
const Calls: FC<{ use: UiModelUse }> = ({ use }) => (
  <td className={clsx(table.num, use.calls === 0 && table.zero)}>
    {formatCount(use.calls)}
    {use.failed > 0 && (
      <span className={clsx(styles.note, table.failed)} data-state="failed">
        {formatCount(use.failed)} failed
      </span>
    )}
  </td>
);

const Tokens: FC<{ count: number; kind: "input" | "output" }> = ({
  count,
  kind,
}) => (
  <td className={clsx(table.num, count === 0 && table.zero)}>
    <span title={tokensTitle(count, kind)}>{formatTokens(count)}</span>
  </td>
);

const RoleRow: FC<{ role: UiModelRoleUse; mates: string[] }> = ({
  role,
  mates,
}) => (
  <tr className={clsx(role.calls === 0 && styles.idle)}>
    <th scope="row" className={clsx(styles.role, table.sticky)}>
      <Breakable text={role.role} />
    </th>
    <td className={styles.model} title={role.model}>
      <Breakable text={role.model} />
    </td>
    <Calls use={role} />
    <Tokens count={role.input_tokens} kind="input" />
    <Tokens count={role.output_tokens} kind="output" />
    <td className={styles.connections}>
      <ConnectionsFigure connections={connectionsOf(role)} />
      {mates.length > 0 && (
        <span className={styles.note} title={sharedTitle(role.role, mates)}>
          {sharedText(mates)}
        </span>
      )}
    </td>
  </tr>
);

const OtherRow: FC<{ other: UiModelUse }> = ({ other }) => (
  <tr className={styles.other}>
    <th
      scope="row"
      className={clsx(styles.role, table.sticky)}
      title={HELP.other}
    >
      Other models
    </th>
    <td />
    <Calls use={other} />
    <Tokens count={other.input_tokens} kind="input" />
    <Tokens count={other.output_tokens} kind="output" />
    <td />
  </tr>
);

// A bar only against a fixed limit of at least 1: an adaptive pool's limit of
// the moment isn't known, so a bar against its ceiling would read emptier
// than it is, and a limit below 1 (mistyped) has no scale to draw against.
const ConnectionsFigure: FC<{ connections: Connections }> = ({
  connections,
}) => {
  const text = connectionsText(connections);
  // Zeros recede, as the table's other counts do.
  const inFlight = (
    <span className={clsx(connections.inFlight === 0 && table.zero)}>
      {formatCount(connections.inFlight)}
    </span>
  );
  const limit = connections.kind === "fixed" ? connections.limit : null;
  const figures = (
    <span className={styles.ratio} aria-hidden="true">
      {inFlight}
      {limit !== null && (
        <>
          {" "}
          <span className={styles.limit}>/ {formatCount(limit)}</span>
        </>
      )}
    </span>
  );
  const note =
    connections.kind === "adaptive"
      ? `adapts, up to ${formatCount(connections.upTo)}`
      : connections.kind === "unknown"
        ? "limit not known"
        : null;
  if (connections.kind !== "fixed" || connections.limit < 1) {
    return (
      <>
        <span className={styles.figure} title={text}>
          <span aria-hidden="true" className={styles.noBar} />
          {figures}
          <span className="visually-hidden">{text}</span>
        </span>
        {note && (
          <span aria-hidden="true" className={styles.note} title={text}>
            {note}
          </span>
        )}
      </>
    );
  }
  const { state } = connections;
  return (
    <span className={styles.figure} title={text} data-state={state}>
      <span
        role="meter"
        aria-label="Connections"
        aria-valuemin={0}
        aria-valuemax={connections.limit}
        // aria-valuenow must lie within the range; the text carries the truth.
        aria-valuenow={Math.min(connections.inFlight, connections.limit)}
        aria-valuetext={text}
        className={clsx(styles.bar, state !== "under" && styles.full)}
      >
        <span
          className={styles.fill}
          style={{
            width: `${Math.min(connections.inFlight / connections.limit, 1) * 100}%`,
          }}
        />
      </span>
      {figures}
    </span>
  );
};
