import clsx from "clsx";
import { FC } from "react";

import { CopyButton } from "@tsmono/react/components";

import type { UiProcess } from "../../types/api-types";
import { formatElapsed } from "../shell/elapsed";
import { useNow } from "../shell/useNow";

import { ConfigCard } from "./ConfigCard";
import { commandLineText, utcDateTime } from "./details";
import styles from "./Details.module.css";
import { orNone, Row, Rows, Value } from "./Rows";

export const ProcessCard: FC<{ process: UiProcess }> = ({ process }) => (
  <ConfigCard title="Process">
    <Rows>
      <Row label="Started">
        <Started started={process.started} />
      </Row>
      <Row label="Host">
        <span className={styles.mono}>{process.host}</span>
      </Row>
      <Row label="inspect_sentinel">
        <span className={styles.mono}>{process.versions.inspect_sentinel}</span>
      </Row>
      <Row label="inspect_ai">
        <span className={styles.mono}>{process.versions.inspect_ai}</span>
      </Row>
      <Row label="Python">
        <span className={styles.mono}>{process.versions.python}</span>
      </Row>
      <Row label="Record log id">
        <Value shown={orNone(process.record_log_id)} mono />
      </Row>
      <Row label="Command line" stacked>
        {process.command_line === null ? (
          <span className={styles.secondary}>Started from Python</span>
        ) : (
          <CommandLine text={commandLineText(process.command_line)} />
        )}
      </Row>
    </Rows>
  </ConfigCard>
);

const Started: FC<{ started: string }> = ({ started }) => {
  const now = useNow(1000);
  const age = formatElapsed(now - Date.parse(started));
  return (
    <>
      <span title={started}>{utcDateTime(started)}</span>
      {age && (
        <>
          {" "}
          <span className={styles.note}>{age} ago</span>
        </>
      )}
    </>
  );
};

const CommandLine: FC<{ text: string }> = ({ text }) => (
  <pre className={clsx(styles.command, styles.mono)}>
    {text}
    <CopyButton
      value={text}
      className={styles.copy}
      ariaLabel="Copy the command line"
      title="Copy the command line"
    />
  </pre>
);
