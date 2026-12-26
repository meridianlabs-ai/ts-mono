import clsx from "clsx";
import { FC, Fragment, useId, useState } from "react";

import { Icon } from "@tsmono/react/icons";

import type { EndpointInfo } from "../../types/api-types";
import { plural } from "../overview/calls";

import { ConfigCard } from "./ConfigCard";
import { secondsShown } from "./details";
import styles from "./Details.module.css";
import { orNone, Row, Rows, Value } from "./Rows";

/**
 * The endpoints monitors may call, one to a row. A row opens in place to
 * show the rest of its endpoint: the whole URL, its methods and the names
 * of its headers, never their values.
 */
export const EndpointsCard: FC<{ endpoints: EndpointInfo[] }> = ({
  endpoints,
}) => (
  <ConfigCard
    title="Endpoints"
    control={
      endpoints.length > 0 && (
        <span className={styles.count}>
          {plural(endpoints.length, "endpoint")}
        </span>
      )
    }
  >
    {endpoints.length === 0 ? (
      <p className={styles.message}>none</p>
    ) : (
      <table className={clsx(styles.table, styles.endpoints)}>
        <colgroup>
          <col className={styles.nameColumn} />
          <col />
          <col className={styles.figureColumn} />
          <col className={styles.figureColumn} />
          <col className={styles.figureColumn} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className={styles.afterChevron}>
              Endpoint
            </th>
            <th scope="col">URL</th>
            <th scope="col">Timeout</th>
            <th scope="col">Retries</th>
            <th scope="col">Headers</th>
          </tr>
        </thead>
        <tbody>
          {endpoints.map((endpoint) => (
            <Endpoint key={endpoint.name} endpoint={endpoint} />
          ))}
        </tbody>
      </table>
    )}
  </ConfigCard>
);

const Endpoint: FC<{ endpoint: EndpointInfo }> = ({ endpoint }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  const timeout = secondsShown(endpoint.timeout);
  return (
    <Fragment>
      <tr
        className={clsx(styles.opens, open && styles.open)}
        onClick={() => setOpen(!open)}
      >
        <th scope="row">
          <button
            type="button"
            className={styles.opener}
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            // The row's own click opens it; the button is for the keyboard.
            onClick={(event) => {
              event.stopPropagation();
              setOpen(!open);
            }}
          >
            <Icon
              name={open ? "chevronDown" : "chevronRight"}
              className={styles.chevron}
            />
            <span className={styles.mono}>{endpoint.name}</span>
          </button>
        </th>
        <td className={clsx(styles.mono, styles.cut)} title={endpoint.url}>
          {endpoint.url}
        </td>
        <td className={styles.mono} title={timeout.title}>
          {timeout.text}
        </td>
        <td className={styles.mono}>{endpoint.max_retries}</td>
        <td className={styles.mono}>{endpoint.headers.length}</td>
      </tr>
      {open && (
        <tr id={id} className={clsx(styles.rest, styles.open)}>
          <td colSpan={5}>
            <Rows className={styles.restRows}>
              <Row label="URL">
                <span className={styles.mono}>{endpoint.url}</span>
              </Row>
              <Row label="Methods">
                <Value shown={orNone(endpoint.methods.join(", "))} mono />
              </Row>
              <Row label="Idempotent">{endpoint.idempotent ? "yes" : "no"}</Row>
              <Row label="Header names">
                <Value shown={orNone(endpoint.headers.join(", "))} mono />
              </Row>
            </Rows>
          </td>
        </tr>
      )}
    </Fragment>
  );
};
