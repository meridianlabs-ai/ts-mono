import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { FC, useId } from "react";

import { PulsingDots } from "@tsmono/react/components";
import { useProperty } from "@tsmono/react/hooks";

import { UnexpectedResponseError } from "../../api/api-server";
import { useApi } from "../../state/api";
import type { ConfigurationResponse } from "../../types/api-types";
import { Breakable, SidewaysScroll } from "../overview/OverviewTable";
import { configurationOptions } from "../server/queries";
import { Choice } from "../shell/Choice";
import { useNow } from "../shell/useNow";

import { ConfigCard } from "./ConfigCard";
import {
  certificateExpiry,
  changedOnly,
  countRows,
  Expiry,
  rowGroups,
  SettingRow,
  sourcesKnown,
  tasksCount,
} from "./settings";
import styles from "./SettingsCard.module.css";

type View = "all" | "changed";

export const SettingsCard: FC = () => {
  const query = useQuery(configurationOptions(useApi()));
  const [view, setView] = useProperty<View>("configuration/settings", "view", {
    defaultValue: "all",
  });
  const all = query.data ? rowGroups(query.data) : [];
  const changed = changedOnly(all);
  const known = sourcesKnown(all);
  const changedView = known && view === "changed";
  const groups = changedView ? changed : all;

  const retry = (): void => {
    // A failed retry lands in the query's error; the promise never rejects.
    query.refetch().catch(() => undefined);
  };

  return (
    <ConfigCard
      title="Settings"
      control={
        known && (
          <Choice
            label="Show"
            options={[
              { id: "all", label: `All ${countRows(all)}` },
              { id: "changed", label: `Changed ${countRows(changed)}` },
            ]}
            selected={view}
            onChange={(id) => setView(id === "changed" ? "changed" : "all")}
            size="medium"
          />
        )
      }
    >
      {query.data ? (
        groups.length > 0 ? (
          <SettingsTable
            configuration={query.data}
            groups={groups}
            sources={known}
          />
        ) : (
          <p className={styles.message}>
            {changedView
              ? "Every setting is at its default."
              : "The server sent no settings."}
          </p>
        )
      ) : query.error ? (
        <div role="alert" className={styles.message}>
          <span className={styles.error}>Couldn&apos;t load the settings</span>
          <span>
            {query.error instanceof UnexpectedResponseError
              ? "The server returned settings the page couldn't read."
              : query.error.message}
          </span>
          <button
            type="button"
            className={clsx("btn", "btn-secondary", styles.retry)}
            onClick={retry}
          >
            Try again
          </button>
        </div>
      ) : (
        <div className={styles.message}>
          <PulsingDots text="Loading settings" />
        </div>
      )}
    </ConfigCard>
  );
};

interface SettingsTableProps {
  configuration: ConfigurationResponse;
  groups: { name: string; rows: SettingRow[] }[];
  /** Whether any source is known; without one, Source and Default are left out. */
  sources: boolean;
}

const SettingsTable: FC<SettingsTableProps> = ({
  configuration,
  groups,
  sources,
}) => {
  const captionId = useId();
  return (
    <SidewaysScroll labelledBy={captionId}>
      <table className={styles.table}>
        <caption id={captionId} className="visually-hidden">
          Settings table
        </caption>
        <colgroup>
          <col className={sources ? styles.keyColumn : styles.keyColumnWide} />
          <col />
          {sources && <col className={styles.sourceColumn} />}
          {sources && <col className={styles.defaultColumn} />}
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Setting</th>
            <th scope="col">Value</th>
            {sources && <th scope="col">Source</th>}
            {sources && <th scope="col">Default</th>}
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.name}>
            <tr>
              <th
                colSpan={sources ? 4 : 2}
                scope="rowgroup"
                className={styles.group}
              >
                {group.name}
              </th>
            </tr>
            {group.rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" className={styles.mono}>
                  <Breakable text={row.key} after="key" />
                </th>
                <td
                  className={clsx(
                    styles.mono,
                    row.value.none && styles.secondary
                  )}
                >
                  {row.changed ? (
                    <strong className={styles.changed} title={row.value.title}>
                      {row.value.text}
                    </strong>
                  ) : (
                    <span title={row.value.title}>{row.value.text}</span>
                  )}
                  <RowNote row={row} configuration={configuration} />
                </td>
                {sources && (
                  <td
                    className={clsx(
                      styles.source,
                      row.source === "default" && styles.secondary
                    )}
                  >
                    {row.source}
                  </td>
                )}
                {sources && (
                  <td
                    className={clsx(styles.mono, styles.secondary)}
                    title={row.default?.title}
                  >
                    {row.default?.text}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </SidewaysScroll>
  );
};

const RowNote: FC<{
  row: SettingRow;
  configuration: ConfigurationResponse;
}> = ({ row, configuration }) => {
  if (row.key === "tasks" && configuration.tasks_loaded !== null) {
    return (
      <>
        {" "}
        <span className={styles.note}>
          {tasksCount(configuration.tasks_loaded)}
        </span>
      </>
    );
  }
  if (row.key === "tls.cert" && configuration.certificate_expires !== null) {
    return <CertificateNote expires={configuration.certificate_expires} />;
  }
  return null;
};

const TONE: Record<Expiry["tone"], string | undefined> = {
  normal: undefined,
  soon: styles.soon,
  expired: styles.expired,
};

const CertificateNote: FC<{ expires: string }> = ({ expires }) => {
  const now = useNow(60_000);
  const expiry = certificateExpiry(expires, now);
  return (
    <>
      {" "}
      <span className={clsx(styles.note, TONE[expiry.tone])} title={expires}>
        {expiry.text}
      </span>
    </>
  );
};
