import { FC } from "react";

import {
  Card,
  CardBody,
  CardHeader,
  ErrorPanel,
  LoadingBar,
} from "@tsmono/react/components";

import type { UiStatus } from "../../types/api-types";

import styles from "./StatusCard.module.css";

interface StatusCardProps {
  status: UiStatus | undefined;
  error: Error | null;
}

export const StatusCard: FC<StatusCardProps> = ({ status, error }) => (
  <Card>
    <CardHeader label="Status" />
    <CardBody>
      {status ? (
        <>
          <div className={styles.state}>
            {status.serving ? "Serving" : "Out of service"}
          </div>
          {error && (
            <div className={styles.stale}>
              The server could not be reached; showing the last status received.
            </div>
          )}
          <dl className={styles.details}>
            <dt>Host</dt>
            <dd className={styles.mono}>{status.host}</dd>
            <dt>Listening on</dt>
            <dd className={styles.mono}>{status.listen}</dd>
          </dl>
        </>
      ) : error ? (
        <ErrorPanel
          title="Could not load the status"
          error={{ message: error.message, displayStack: false }}
        />
      ) : (
        <LoadingBar loading={true} />
      )}
    </CardBody>
  </Card>
);
