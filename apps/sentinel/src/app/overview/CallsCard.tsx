import clsx from "clsx";
import { FC, useId, useState } from "react";

import { Card } from "@tsmono/react/components";

import type { CallsWindow } from "../../types/api-types";
import { useCalls } from "../server/polled";
import { Choice } from "../shell/Choice";

import {
  DEFAULT_WINDOW,
  formatCount,
  isCallsWindow,
  SERIES,
  Series,
  WINDOWS,
} from "./calls";
import styles from "./CallsCard.module.css";
import { CallsChart, Mark } from "./CallsChart";
import { NotJudged } from "./NotJudged";

/** A count, a placeholder while loading, or a dash when it could not be read. */
const Count: FC<{ value: number | undefined; loading: boolean }> = ({
  value,
  loading,
}) => {
  if (value !== undefined) return <>{formatCount(value)}</>;
  if (loading)
    return <span aria-hidden="true" className={styles.placeholder} />;
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="visually-hidden">unknown</span>
    </>
  );
};

const SEGMENTS = WINDOWS.map((window) => ({ id: window, label: window }));

/** The Overview's Calls card: calls per minute and their marks over a window. */
export const CallsCard: FC = () => {
  const titleId = useId();
  const [callsWindow, setCallsWindow] = useState<CallsWindow>(DEFAULT_WINDOW);
  const [isolated, setIsolated] = useState<Series | null>(null);
  const { data, failing, previous } = useCalls(callsWindow);
  const loading = data === undefined && !failing;
  const stale = data !== undefined && failing;
  // Another window's counts, or counts from before a failed update.
  const muted = stale || previous;
  const countsId = useId();
  const shown = (series: Series): boolean =>
    isolated === null || isolated === series;

  return (
    <section
      aria-labelledby={titleId}
      aria-busy={loading || previous}
      className={styles.card}
    >
      <Card>
        <div className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            Calls
          </h2>
          <span
            className={clsx(styles.total, muted && styles.muted)}
            data-muted={muted || undefined}
          >
            <Count value={data?.calls} loading={loading} />
          </span>
          <div className={styles.controls}>
            <div role="group" aria-label="Series" className={styles.legend}>
              {SERIES.map((series) => (
                <button
                  key={series}
                  type="button"
                  className={styles.series}
                  aria-label={`Show only ${series}`}
                  aria-describedby={`${countsId}-${series}`}
                  aria-pressed={isolated === series}
                  data-shown={shown(series)}
                  onClick={() =>
                    setIsolated(isolated === series ? null : series)
                  }
                >
                  <svg
                    aria-hidden="true"
                    width={12}
                    height={12}
                    className={styles.key}
                  >
                    <Mark series={series} cx={6} cy={6} />
                  </svg>
                  {series}{" "}
                  <span
                    id={`${countsId}-${series}`}
                    className={clsx(styles.seriesCount, muted && styles.muted)}
                    data-muted={muted || undefined}
                  >
                    <Count value={data?.[series]} loading={loading} />
                  </span>
                </button>
              ))}
            </div>
            <Choice
              label="Window"
              options={SEGMENTS}
              selected={callsWindow}
              onChange={(id) => {
                if (isCallsWindow(id)) setCallsWindow(id);
              }}
              size="large"
            />
          </div>
        </div>
        <div className={styles.body}>
          {stale && (
            <p className="visually-hidden">
              These counts may be out of date: the last update failed.
            </p>
          )}
          <CallsChart
            data={data}
            failed={data === undefined && failing}
            muted={muted}
            shown={shown}
          />
          {data !== undefined && (
            <NotJudged
              counts={data.not_judged}
              calls={data.calls}
              muted={muted}
            />
          )}
        </div>
      </Card>
    </section>
  );
};
