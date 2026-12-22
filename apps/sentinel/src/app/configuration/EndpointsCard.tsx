import { FC } from "react";

import type { EndpointInfo } from "../../types/api-types";

import { ConfigCard } from "./ConfigCard";
import { secondsShown } from "./details";
import styles from "./Details.module.css";
import { orNone, Row, Rows, Value } from "./Rows";

export const EndpointsCard: FC<{ endpoints: EndpointInfo[] }> = ({
  endpoints,
}) => (
  <ConfigCard title="Endpoints">
    <ul className={styles.entries}>
      {endpoints.map((endpoint) => (
        <li key={endpoint.name}>
          <h3 className={styles.entryName}>{endpoint.name}</h3>
          <Rows className={styles.entryRows}>
            <Row label="URL">
              <span className={styles.mono}>{endpoint.url}</span>
            </Row>
            <Row label="Methods">
              <Value shown={orNone(endpoint.methods.join(", "))} mono />
            </Row>
            <Row label="Timeout">
              <Value shown={secondsShown(endpoint.timeout)} mono />
            </Row>
            <Row label="Retries">
              <span className={styles.mono}>{endpoint.max_retries}</span>
            </Row>
            <Row label="Idempotent">{endpoint.idempotent ? "yes" : "no"}</Row>
            <Row label="Headers">
              <Value shown={orNone(endpoint.headers.join(", "))} mono />
            </Row>
          </Rows>
        </li>
      ))}
    </ul>
  </ConfigCard>
);
