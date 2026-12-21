import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { FC, useId, useState } from "react";

import { Card, PulsingDots, SegmentedControl } from "@tsmono/react/components";

import { useApi } from "../../state/api";
import type { UiConfiguration } from "../../types/api-types";
import { configurationOptions } from "../server/queries";
import { useNow } from "../shell/useNow";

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
  const [view, setView] = useState<View>("all");
  const titleId = useId();
  const all = query.data ? rowGroups(query.data) : [];
  const changed = changedOnly(all);
  const showControl = query.data !== undefined && sourcesKnown(all);
  const groups = showControl && view === "changed" ? changed : all;

  const retry = (): void => {
    // A failed retry lands in the query's error; the promise never rejects.
    query.refetch().catch(() => undefined);
  };

  return (
    <section aria-labelledby={titleId}>
      <Card>
        <div className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            Settings
          </h2>
          {showControl && (
            <div role="group" aria-label="Show" className={styles.control}>
              <SegmentedControl
                segments={[
                  { id: "all", label: `All ${countRows(all)}` },
                  { id: "changed", label: `Changed ${countRows(changed)}` },
                ]}
                selectedId={view}
                onSegmentChange={(id) =>
                  setView(id === "changed" ? "changed" : "all")
                }
              />
            </div>
          )}
        </div>
        {query.data ? (
          groups.length > 0 ? (
            <SettingsTable configuration={query.data} groups={groups} />
          ) : (
            <p className={styles.message}>Every setting is at its default.</p>
          )
        ) : query.error ? (
          <div role="alert" className={styles.message}>
            <span className={styles.error}>Could not load the settings</span>
            <span>{query.error.message}</span>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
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
      </Card>
    </section>
  );
};

interface SettingsTableProps {
  configuration: UiConfiguration;
  groups: { name: string; rows: SettingRow[] }[];
}

const SettingsTable: FC<SettingsTableProps> = ({ configuration, groups }) => (
  <div className={styles.scroll}>
    <table className={styles.table}>
      <colgroup>
        <col className={styles.keyColumn} />
        <col className={styles.valueColumn} />
        <col className={styles.sourceColumn} />
        <col className={styles.defaultColumn} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Setting</th>
          <th scope="col">Value</th>
          <th scope="col">Source</th>
          <th scope="col">Default</th>
        </tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group.name}>
          <tr>
            <th colSpan={4} scope="colgroup" className={styles.group}>
              {group.name}
            </th>
          </tr>
          {group.rows.map((row) => (
            <tr key={row.key}>
              <th scope="row" className={styles.mono}>
                {row.key}
              </th>
              <td
                className={clsx(
                  styles.mono,
                  row.value.none && styles.secondary
                )}
              >
                {row.changed ? (
                  <strong className={styles.changed}>{row.value.text}</strong>
                ) : (
                  row.value.text
                )}
                <RowNote row={row} configuration={configuration} />
              </td>
              <td
                className={clsx(row.source === "default" && styles.secondary)}
              >
                {row.source}
              </td>
              <td className={clsx(styles.mono, styles.secondary)}>
                {row.default?.text}
              </td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  </div>
);

const RowNote: FC<{ row: SettingRow; configuration: UiConfiguration }> = ({
  row,
  configuration,
}) => {
  if (row.key === "tasks" && configuration.tasks_loaded !== null) {
    return (
      <span className={styles.note}>
        {tasksCount(configuration.tasks_loaded)}
      </span>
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
    <span className={clsx(styles.note, TONE[expiry.tone])} title={expires}>
      {expiry.text}
    </span>
  );
};
