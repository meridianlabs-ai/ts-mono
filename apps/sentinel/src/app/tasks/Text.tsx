import clsx from "clsx";
import { FC, ReactNode, useId } from "react";

import { MetaDataGrid } from "@tsmono/inspect-components/content";
import { ContentTrustProvider } from "@tsmono/react/components";

import type {
  CutText,
  MetadataInfo,
  TaskMessage,
  TaskToolInfo,
} from "../../types/api-types";
import { formatCount } from "../overview/calls";

import styles from "./Text.module.css";

/** A part of a task's page or a sample's: its heading over what it holds. */
export const Section: FC<{ title: string; children: ReactNode }> = ({
  title,
  children,
}) => {
  const id = useId();
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h3 id={id} className={styles.heading}>
        {title}
      </h3>
      {children}
    </section>
  );
};

const CutNote: FC = () => (
  <p className={styles.cut}>This is long, so only the first part is shown.</p>
);

/**
 * A text the tasks file gave, as plain text with its line breaks kept, or
 * "none" where it gave none.
 */
export const Block: FC<{ text: CutText | null }> = ({ text }) =>
  text === null ? (
    <p className={styles.none}>none</p>
  ) : (
    <>
      <pre className={styles.text}>{text.text}</pre>
      {text.cut && <CutNote />}
    </>
  );

/**
 * The metadata of a task or a sample, in the grid the other viewers show
 * metadata in, or "none" where there is none. The grid is told the content
 * is untrusted, so it shows every text as written: no markdown, no link and
 * no image is made of it.
 */
export const Metadata: FC<{ id: string; metadata: MetadataInfo | null }> = ({
  id,
  metadata,
}) => {
  if (metadata === null) return <p className={styles.none}>none</p>;
  const shown = metadata.entries.length;
  return (
    <>
      {shown > 0 && (
        <ContentTrustProvider value="untrusted">
          <MetaDataGrid
            id={id}
            entries={metadata.entries.map(([name, value]) => ({ name, value }))}
            options={{ striped: true }}
          />
        </ContentTrustProvider>
      )}
      {metadata.total > shown && (
        <p className={styles.cut}>
          The metadata is large, so only the first {formatCount(shown)} of{" "}
          {formatCount(metadata.total)} entries are shown.
        </p>
      )}
    </>
  );
};

/** A sample's input given as chat messages: each with who it is from. */
export const Messages: FC<{
  messages: TaskMessage[];
  total: number;
  cut: boolean;
}> = ({ messages, total, cut }) => (
  <>
    {messages.length === 0 && <p className={styles.none}>none</p>}
    {messages.map((message, index) => (
      <div key={index} className={styles.message}>
        <p className={styles.role}>{message.role}</p>
        <pre className={styles.text}>{message.text}</pre>
      </div>
    ))}
    {total > messages.length && (
      <p className={styles.cut}>
        The first {formatCount(messages.length)} of {formatCount(total)}{" "}
        messages are shown.
      </p>
    )}
    {cut && <CutNote />}
  </>
);

/** A task's own tools: the name the model sees, and the tool it stands for. */
export const Tools: FC<{ tools: TaskToolInfo[]; total: number }> = ({
  tools,
  total,
}) =>
  tools.length === 0 ? (
    <p className={styles.none}>none</p>
  ) : (
    <>
      <ul className={styles.tools}>
        {tools.map((tool) => (
          <li key={tool.name}>
            <span className={styles.code}>{tool.name}</span>{" "}
            <span className={clsx(styles.code, styles.registry)}>
              ({tool.registry_name})
            </span>
          </li>
        ))}
      </ul>
      {total > tools.length && (
        <p className={styles.cut}>
          The first {formatCount(tools.length)} of {formatCount(total)} tools
          are shown.
        </p>
      )}
    </>
  );
